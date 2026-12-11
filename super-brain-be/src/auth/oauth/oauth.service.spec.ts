import { JwtService } from '@nestjs/jwt';
import { Types } from 'mongoose';
import { OAuthError, type OAuthProfile } from './oauth.providers';
import { OAuthService } from './oauth.service';

const profile: OAuthProfile = { provider: 'google', providerId: 'g-1', email: 'ada@example.com', name: 'Ada', usernameHint: 'ada' };
const doc = (extra: Record<string, unknown> = {}) => ({ _id: new Types.ObjectId(), ...extra }) as any;

function setup(users: Record<string, jest.Mock> = {}) {
  const repo = {
    findByIdentity: jest.fn().mockResolvedValue(null),
    findByEmail: jest.fn().mockResolvedValue(null),
    addIdentity: jest.fn(),
    usernameTaken: jest.fn().mockResolvedValue(false),
    createFromIdentity: jest.fn().mockImplementation(async (d) => doc(d)),
    ...users,
  };
  const jwt = new JwtService({ secret: 'test-secret-test-secret-test-secret!' });
  return { service: new OAuthService(repo as any, jwt), repo, jwt };
}

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof OAuthError ? e.code : 'other';
  }
  return 'resolved';
};

describe('OAuthService.resolve (sign-in account policy)', () => {
  it('signs in the account that owns the identity', async () => {
    const owner = doc();
    const { service, repo } = setup({ findByIdentity: jest.fn().mockResolvedValue(owner) });
    await expect(service.resolve(profile)).resolves.toMatchObject({ user: owner, created: false });
    expect(repo.findByEmail).not.toHaveBeenCalled();
  });

  it('refuses to auto-link a password account with the same email (pre-account hijacking)', async () => {
    const { service, repo } = setup({ findByEmail: jest.fn().mockResolvedValue(doc({ emailVerified: false })) });
    expect(await codeOf(service.resolve(profile))).toBe('email_in_use');
    expect(repo.addIdentity).not.toHaveBeenCalled();
    expect(repo.createFromIdentity).not.toHaveBeenCalled();
  });

  it('auto-links only when the existing email was verified by a provider', async () => {
    const existing = doc({ emailVerified: true });
    const { service, repo } = setup({ findByEmail: jest.fn().mockResolvedValue(existing), addIdentity: jest.fn().mockResolvedValue(existing) });
    await expect(service.resolve(profile)).resolves.toMatchObject({ linked: true });
    expect(repo.addIdentity).toHaveBeenCalledWith(existing._id.toString(), { provider: 'google', providerId: 'g-1', email: 'ada@example.com' });
  });

  it('creates a new verified account, picking a free username', async () => {
    const { service, repo } = setup({ usernameTaken: jest.fn().mockResolvedValueOnce(true).mockResolvedValue(false) });
    const r = await service.resolve(profile);
    expect(r.created).toBe(true);
    const arg = repo.createFromIdentity.mock.calls[0][0];
    expect(arg.username).toMatch(/^ada\d{4}$/);
    expect(arg.email).toBe('ada@example.com');
  });

  it('survives a concurrent callback creating the same identity', async () => {
    const winner = doc();
    const { service } = setup({
      findByIdentity: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(winner),
      createFromIdentity: jest.fn().mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 })),
    });
    await expect(service.resolve(profile)).resolves.toMatchObject({ user: winner, created: false });
  });
});

describe('OAuthService.link (connect from Settings)', () => {
  it('refuses an identity that belongs to another account', async () => {
    const { service } = setup({ findByIdentity: jest.fn().mockResolvedValue(doc()) });
    expect(await codeOf(service.link(new Types.ObjectId().toString(), profile))).toBe('identity_in_use');
  });

  it('refuses a second account for the same provider', async () => {
    const { service } = setup({ addIdentity: jest.fn().mockResolvedValue(null) });
    expect(await codeOf(service.link(new Types.ObjectId().toString(), profile))).toBe('provider_already_linked');
  });
});

describe('OAuthService state', () => {
  const OLD_ENV = process.env;
  beforeAll(() => {
    process.env = { ...OLD_ENV, GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'secret' };
    jest.resetModules();
  });
  afterAll(() => {
    process.env = OLD_ENV;
  });

  it('round-trips state and rejects tampering, wrong provider, or a missing cookie', () => {
    // Reload with the provider configured.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { OAuthService: Fresh } = require('./oauth.service');
    const jwt = new JwtService({ secret: 'test-secret-test-secret-test-secret!' });
    const service = new Fresh({} as any, jwt);
    const { url, cookie } = service.start('google', { next: 'https://evil.example' });
    const state = new URL(url).searchParams.get('state')!;
    const u = new URL(url);
    expect(u.origin).toBe('https://accounts.google.com');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('nonce')).toBeTruthy();

    // (Modules were reloaded, so compare error codes rather than classes.)
    const codeFrom = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return (e as OAuthError).code;
      }
      return 'ok';
    };
    const payload = service.verifyState('google', cookie, state);
    expect(payload.next).toBe('/library'); // open redirect neutralised
    expect(codeFrom(() => service.verifyState('google', cookie, `${state}x`))).toBe('invalid_state');
    expect(codeFrom(() => service.verifyState('github', cookie, state))).toBe('invalid_state');
    expect(codeFrom(() => service.verifyState('google', undefined, state))).toBe('invalid_state');
    // A session-style token (no audience) is not a valid state cookie.
    expect(codeFrom(() => service.verifyState('google', jwt.sign({ p: 'google', s: state }), state))).toBe('invalid_state');
  });
});
