import { createHash } from 'node:crypto';
import { decodeJwtPayload, OAuthError, pickGithubEmail, pkceChallenge, safeNext, usernameBase, validateGoogleClaims } from './oauth.providers';

describe('safeNext', () => {
  it('keeps same-site relative paths', () => {
    expect(safeNext('/library?type=pdf')).toBe('/library?type=pdf');
    expect(safeNext('/settings#connected')).toBe('/settings#connected');
  });
  it.each(['https://evil.example', '//evil.example', '/\\evil.example', 'library', '/a\r\nSet-Cookie: x', undefined, 42, `/${'a'.repeat(600)}`])(
    'rejects %p',
    (bad) => expect(safeNext(bad)).toBe('/library'),
  );
});

describe('pkceChallenge', () => {
  it('is the base64url SHA-256 of the verifier (RFC 7636 S256)', () => {
    // RFC 7636 Appendix B test vector
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(pkceChallenge('x')).toBe(createHash('sha256').update('x').digest('base64url'));
  });
});

describe('usernameBase', () => {
  it('produces a valid username from any hint', () => {
    expect(usernameBase('ada.lovelace')).toBe('adalovelace');
    expect(usernameBase('Zoë')).toBe('Zoe');
    expect(usernameBase('a')).toBe('auser');
    expect(usernameBase('日本')).toBe('user');
    expect(usernameBase('x'.repeat(40))).toHaveLength(20);
    for (const h of ['ada.lovelace', 'Zoë', 'a', '日本', '<script>']) expect(usernameBase(h)).toMatch(/^[a-zA-Z0-9_-]{3,24}$/);
  });
});

describe('validateGoogleClaims', () => {
  const now = Date.UTC(2026, 0, 1);
  const good = {
    iss: 'https://accounts.google.com',
    aud: 'client-123',
    exp: now / 1000 + 300,
    nonce: 'n-1',
    sub: '1098765',
    email: 'Ada@Example.com',
    email_verified: true,
    name: 'Ada Lovelace',
  };
  const check = (claims: Record<string, unknown>) => validateGoogleClaims(claims, { clientId: 'client-123', nonce: 'n-1', now });

  it('accepts valid claims and normalises the email', () => {
    expect(check(good)).toEqual({ provider: 'google', providerId: '1098765', email: 'ada@example.com', name: 'Ada Lovelace', usernameHint: 'ada' });
  });

  it.each([
    [{ iss: 'https://evil.example' }, 'invalid_token'],
    [{ aud: 'someone-else' }, 'invalid_token'],
    [{ exp: now / 1000 - 3600 }, 'invalid_token'],
    [{ nonce: 'replayed' }, 'invalid_token'],
    [{ sub: '' }, 'invalid_token'],
    [{ email_verified: false }, 'unverified_email'],
    [{ email_verified: 'true' }, 'unverified_email'],
  ])('rejects %j', (override, code) => {
    try {
      check({ ...good, ...override });
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(OAuthError);
      expect((e as OAuthError).code).toBe(code);
    }
  });
});

describe('decodeJwtPayload', () => {
  it('reads the payload segment and rejects garbage', () => {
    const token = ['h', Buffer.from(JSON.stringify({ sub: 'x' })).toString('base64url'), 's'].join('.');
    expect(decodeJwtPayload(token)).toEqual({ sub: 'x' });
    expect(() => decodeJwtPayload('nope')).toThrow(OAuthError);
    expect(() => decodeJwtPayload('a.###.c')).toThrow(OAuthError);
  });
});

describe('pickGithubEmail', () => {
  it('prefers the verified primary email', () => {
    expect(
      pickGithubEmail([
        { email: 'second@example.com', verified: true, primary: false },
        { email: 'Primary@Example.com', verified: true, primary: true },
      ]),
    ).toBe('primary@example.com');
  });
  it('never trusts unverified or noreply addresses', () => {
    expect(pickGithubEmail([{ email: 'victim@example.com', verified: false, primary: true }])).toBeNull();
    expect(pickGithubEmail([{ email: '1+me@users.noreply.github.com', verified: true, primary: true }])).toBeNull();
    expect(pickGithubEmail([{ email: 'x@example.com', verified: false, primary: true }, { email: 'ok@example.com', verified: true }])).toBe('ok@example.com');
    expect(pickGithubEmail(null)).toBeNull();
  });
});
