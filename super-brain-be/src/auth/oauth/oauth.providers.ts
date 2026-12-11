import { createHash, randomBytes } from 'node:crypto';
import type { OAuthProvider } from '../../user/schemas/user.schema';
import { env } from '../../config/env';

/** A sign-in failure with a stable code the web app turns into a friendly message. */
export class OAuthError extends Error {
  constructor(
    public readonly code:
      | 'not_configured'
      | 'denied'
      | 'invalid_state'
      | 'exchange_failed'
      | 'invalid_token'
      | 'unverified_email'
      | 'email_in_use'
      | 'identity_in_use'
      | 'provider_already_linked'
      | 'link_session_mismatch',
    message: string,
  ) {
    super(message);
    this.name = 'OAuthError';
  }
}

/** What we keep from a provider: a stable id and a verified email. */
export interface OAuthProfile {
  provider: OAuthProvider;
  providerId: string;
  email: string;
  name?: string;
  /** Preferred username hint (GitHub login, or the email's local part). */
  usernameHint: string;
}

const TIMEOUT_MS = 10_000;

// ── Small, pure helpers (unit tested) ───────────────────────────────────────

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** RFC 7636 S256 code challenge. */
export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

/** Only same-site relative paths; anything else (absolute, protocol-relative, backslash tricks) goes to the library. */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string' || next.length > 512) return '/library';
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\') || /[\r\n]/.test(next)) return '/library';
  return next;
}

/** A valid SuperBrain username (3–24 of [a-zA-Z0-9_-]) derived from a hint. */
export function usernameBase(hint: string): string {
  let base = hint.normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g, '').slice(0, 20);
  if (base.length < 3) base = `${base}user`.slice(0, 20);
  return base;
}

/** Decode (not verify) a JWT payload. Only for tokens received directly from the provider over TLS. */
export function decodeJwtPayload(token: string): Record<string, unknown> {
  const part = token.split('.')[1];
  if (!part) throw new OAuthError('invalid_token', 'Malformed ID token');
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    throw new OAuthError('invalid_token', 'Malformed ID token');
  }
}

/**
 * Validate Google ID-token claims. The token comes straight from Google's
 * token endpoint over TLS, which OIDC Core §3.1.3.7 allows in place of a
 * signature check; issuer, audience, expiry and nonce are still verified.
 */
export function validateGoogleClaims(claims: Record<string, unknown>, expected: { clientId: string; nonce: string; now?: number }): OAuthProfile {
  const now = Math.floor((expected.now ?? Date.now()) / 1000);
  const aud = claims.aud;
  if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') throw new OAuthError('invalid_token', 'Unexpected token issuer');
  if (aud !== expected.clientId && !(Array.isArray(aud) && aud.includes(expected.clientId))) throw new OAuthError('invalid_token', 'Token was issued to another app');
  if (typeof claims.exp !== 'number' || claims.exp < now - 60) throw new OAuthError('invalid_token', 'Token has expired');
  if (claims.nonce !== expected.nonce) throw new OAuthError('invalid_token', 'Token nonce mismatch');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new OAuthError('invalid_token', 'Token has no subject');
  if (claims.email_verified !== true || typeof claims.email !== 'string') {
    throw new OAuthError('unverified_email', 'Your Google account’s email address isn’t verified');
  }
  const email = claims.email.toLowerCase();
  return {
    provider: 'google',
    providerId: claims.sub,
    email,
    name: typeof claims.name === 'string' ? claims.name.slice(0, 60) : undefined,
    usernameHint: email.split('@')[0],
  };
}

/** GitHub: the primary email if verified, else any verified email. Unverified addresses are never trusted. */
export function pickGithubEmail(emails: unknown): string | null {
  if (!Array.isArray(emails)) return null;
  const verified = emails.filter((e) => e && e.verified === true && typeof e.email === 'string' && !e.email.endsWith('@users.noreply.github.com'));
  const chosen = verified.find((e) => e.primary) ?? verified[0];
  return chosen ? String(chosen.email).toLowerCase() : null;
}

// ── Provider protocol ──────────────────────────────────────────────────────

interface ProviderConfig {
  clientId: string;
  clientSecret: string;
}

export function providerConfig(provider: OAuthProvider): ProviderConfig | null {
  const e = env();
  const [clientId, clientSecret] = provider === 'google' ? [e.GOOGLE_CLIENT_ID, e.GOOGLE_CLIENT_SECRET] : [e.GITHUB_CLIENT_ID, e.GITHUB_CLIENT_SECRET];
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function enabledProviders(): OAuthProvider[] {
  return (['google', 'github'] as const).filter((p) => providerConfig(p));
}

export function authorizeUrl(provider: OAuthProvider, p: { clientId: string; redirectUri: string; state: string; verifier: string; nonce: string }): string {
  const common = {
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    state: p.state,
    code_challenge: pkceChallenge(p.verifier),
    code_challenge_method: 'S256',
  };
  if (provider === 'google') {
    const q = new URLSearchParams({ ...common, response_type: 'code', scope: 'openid email profile', nonce: p.nonce, prompt: 'select_account' });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  }
  const q = new URLSearchParams({ ...common, scope: 'read:user user:email', allow_signup: 'true' });
  return `https://github.com/login/oauth/authorize?${q}`;
}

async function postForm(url: string, body: Record<string, string>) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || data.error) throw new OAuthError('exchange_failed', `Token exchange failed (${res.status}${data.error ? `: ${String(data.error)}` : ''})`);
  return data;
}

async function githubGet(path: string, token: string) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'SuperBrain', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new OAuthError('exchange_failed', `GitHub API ${path} failed (${res.status})`);
  return res.json();
}

/** Exchange the authorization code (with the PKCE verifier) and return the verified profile. Access tokens are used once and discarded. */
export async function fetchProfile(
  provider: OAuthProvider,
  p: { config: ProviderConfig; code: string; redirectUri: string; verifier: string; nonce: string },
): Promise<OAuthProfile> {
  const base = { client_id: p.config.clientId, client_secret: p.config.clientSecret, code: p.code, redirect_uri: p.redirectUri, code_verifier: p.verifier };
  if (provider === 'google') {
    const tokens = await postForm('https://oauth2.googleapis.com/token', { ...base, grant_type: 'authorization_code' });
    if (typeof tokens.id_token !== 'string') throw new OAuthError('invalid_token', 'Google returned no ID token');
    return validateGoogleClaims(decodeJwtPayload(tokens.id_token), { clientId: p.config.clientId, nonce: p.nonce });
  }
  const tokens = await postForm('https://github.com/login/oauth/access_token', base);
  if (typeof tokens.access_token !== 'string') throw new OAuthError('exchange_failed', 'GitHub returned no access token');
  const [user, emails] = await Promise.all([githubGet('/user', tokens.access_token), githubGet('/user/emails', tokens.access_token)]);
  const email = pickGithubEmail(emails);
  if (!email) throw new OAuthError('unverified_email', 'Your GitHub account has no verified email address');
  if (typeof user?.id !== 'number') throw new OAuthError('exchange_failed', 'GitHub returned no user id');
  return {
    provider: 'github',
    providerId: String(user.id), // the numeric id is permanent; the login can be renamed
    email,
    name: typeof user.name === 'string' ? user.name.slice(0, 60) : undefined,
    usernameHint: typeof user.login === 'string' ? user.login : email.split('@')[0],
  };
}
