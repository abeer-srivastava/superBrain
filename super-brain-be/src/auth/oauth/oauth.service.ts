import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { timingSafeEqual } from 'node:crypto';
import { UserService } from '../../user/user.service';
import type { OAuthProvider, UserDocument } from '../../user/schemas/user.schema';
import { publicAppUrl } from '../../config/env';
import { authorizeUrl, fetchProfile, OAuthError, providerConfig, randomToken, safeNext, usernameBase, type OAuthProfile } from './oauth.providers';

export const OAUTH_STATE_COOKIE = 'sb_oauth';
export const OAUTH_COOKIE_PATH = '/api/v1/auth/oauth';
export const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const STATE_AUDIENCE = 'sb-oauth-state';

/** Everything the callback needs, carried in a signed, httpOnly, 10-minute cookie bound to this browser. */
interface StatePayload {
  p: OAuthProvider;
  /** CSRF state, echoed back by the provider. */
  s: string;
  /** PKCE code verifier. */
  v: string;
  /** OIDC nonce (Google). */
  n: string;
  next: string;
  /** Set when an already signed-in user is connecting this provider. */
  link?: string;
}

/** Hooks for the resolution policy, so it can be unit tested without a database. */
export type ResolveResult = { user: UserDocument; created: boolean; linked: boolean };

const equal = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

@Injectable()
export class OAuthService {
  private readonly logger = new Logger(OAuthService.name);

  constructor(
    private readonly users: UserService,
    private readonly jwt: JwtService,
  ) {}

  redirectUri(provider: OAuthProvider) {
    return `${publicAppUrl()}${OAUTH_COOKIE_PATH}/${provider}/callback`;
  }

  /** Begin sign-in: returns the provider URL and the signed state to set as a cookie. */
  start(provider: OAuthProvider, opts: { next?: unknown; linkUserId?: string }) {
    const config = providerConfig(provider);
    if (!config) throw new OAuthError('not_configured', `${provider} sign-in isn’t set up on this server`);
    const payload: StatePayload = { p: provider, s: randomToken(), v: randomToken(48), n: randomToken(), next: safeNext(opts.next), link: opts.linkUserId };
    const cookie = this.jwt.sign(payload, { audience: STATE_AUDIENCE, expiresIn: OAUTH_STATE_TTL_SECONDS });
    const url = authorizeUrl(provider, { clientId: config.clientId, redirectUri: this.redirectUri(provider), state: payload.s, verifier: payload.v, nonce: payload.n });
    return { url, cookie };
  }

  /** Verify the callback against the cookie this browser was given at start. */
  verifyState(provider: OAuthProvider, cookie: string | undefined, state: unknown): StatePayload {
    if (!cookie || typeof state !== 'string') throw new OAuthError('invalid_state', 'Sign-in session missing or expired');
    let payload: StatePayload;
    try {
      payload = this.jwt.verify<StatePayload>(cookie, { audience: STATE_AUDIENCE });
    } catch {
      throw new OAuthError('invalid_state', 'Sign-in session missing or expired');
    }
    if (payload.p !== provider || !equal(payload.s, state)) throw new OAuthError('invalid_state', 'Sign-in state mismatch');
    return payload;
  }

  /** Exchange the code and resolve the SuperBrain account. */
  async complete(provider: OAuthProvider, state: StatePayload, code: unknown, currentUserId: string | undefined): Promise<ResolveResult & { next: string }> {
    const config = providerConfig(provider);
    if (!config) throw new OAuthError('not_configured', `${provider} sign-in isn’t set up on this server`);
    if (typeof code !== 'string' || !code) throw new OAuthError('denied', 'No authorization code returned');
    const profile = await fetchProfile(provider, { config, code, redirectUri: this.redirectUri(provider), verifier: state.v, nonce: state.n });

    if (state.link) {
      // Linking must finish in the same signed-in session that started it.
      if (state.link !== currentUserId) throw new OAuthError('link_session_mismatch', 'Your session changed while connecting. Please try again.');
      return { ...(await this.link(state.link, profile)), next: state.next };
    }
    return { ...(await this.resolve(profile)), next: state.next };
  }

  /**
   * Account resolution for sign-in. The order matters for security:
   *  1. A known identity signs in its own account.
   *  2. An existing account with the same email is linked automatically ONLY
   *     if that email was itself verified by a provider. Password sign-ups
   *     never verify email ownership, so auto-linking them would let anyone
   *     who pre-registered someone's email take over that person's Google or
   *     GitHub sign-in ("pre-account hijacking"). Those users must sign in
   *     with their password and connect the provider in Settings.
   *  3. Otherwise a new account is created.
   */
  async resolve(profile: OAuthProfile): Promise<ResolveResult> {
    const identity = { provider: profile.provider, providerId: profile.providerId, email: profile.email };
    const known = await this.users.findByIdentity(profile.provider, profile.providerId);
    if (known) return { user: known, created: false, linked: false };

    const existing = await this.users.findByEmail(profile.email);
    if (existing) {
      if (!existing.emailVerified) {
        throw new OAuthError('email_in_use', 'An account with this email already exists. Sign in with your password (or reset it), then connect it in Settings.');
      }
      const linked = await this.users.addIdentity(existing._id.toString(), identity);
      if (!linked) throw new OAuthError('provider_already_linked', 'That SuperBrain account is already connected to a different account with this provider.');
      this.logger.log(`Linked ${profile.provider} to verified account ${existing._id}`);
      return { user: linked, created: false, linked: true };
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      const base = usernameBase(profile.usernameHint);
      const username = attempt === 0 ? base : `${base.slice(0, 19)}${Math.floor(1000 + Math.random() * 9000)}`;
      if (await this.users.usernameTaken(username)) continue;
      try {
        const user = await this.users.createFromIdentity({ email: profile.email, username, displayName: profile.name, identity });
        this.logger.log(`Created account ${user._id} via ${profile.provider}`);
        return { user, created: true, linked: false };
      } catch (e: any) {
        if (e?.code !== 11000) throw e;
        // A concurrent callback may have created this identity first.
        const raced = await this.users.findByIdentity(profile.provider, profile.providerId);
        if (raced) return { user: raced, created: false, linked: false };
      }
    }
    throw new Error('Could not allocate a username');
  }

  /** Connect a provider to the signed-in account. */
  async link(userId: string, profile: OAuthProfile): Promise<ResolveResult> {
    const known = await this.users.findByIdentity(profile.provider, profile.providerId);
    if (known) {
      if (known._id.toString() !== userId) throw new OAuthError('identity_in_use', 'That account is already connected to a different SuperBrain account.');
      return { user: known, created: false, linked: false };
    }
    const linked = await this.users.addIdentity(userId, { provider: profile.provider, providerId: profile.providerId, email: profile.email });
    if (!linked) throw new OAuthError('provider_already_linked', 'Disconnect the current account for this provider first.');
    this.logger.log(`Linked ${profile.provider} to account ${userId}`);
    return { user: linked, created: false, linked: true };
  }
}
