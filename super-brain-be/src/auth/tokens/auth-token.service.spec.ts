import { Types } from 'mongoose';
import { AuthTokenService, hashToken } from './auth-token.service';

function setup(found: unknown = null) {
  const model = {
    create: jest.fn().mockResolvedValue({}),
    findOneAndDelete: jest.fn().mockReturnValue({ lean: () => ({ exec: () => Promise.resolve(found) }) }),
  };
  return { service: new AuthTokenService(model as any), model };
}

describe('AuthTokenService', () => {
  it('emails a random 256-bit token but stores only its SHA-256 hash', async () => {
    const { service, model } = setup();
    const raw = await service.issue(new Types.ObjectId().toString(), 'ada@example.com', 'reset_password', 60_000);
    expect(raw).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = model.create.mock.calls[0][0];
    expect(stored.tokenHash).toBe(hashToken(raw));
    expect(JSON.stringify(stored)).not.toContain(raw);
    expect(stored.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('issues a different token every time', async () => {
    const { service } = setup();
    const id = new Types.ObjectId().toString();
    const a = await service.issue(id, 'a@example.com', 'verify_email', 1000);
    const b = await service.issue(id, 'a@example.com', 'verify_email', 1000);
    expect(a).not.toBe(b);
  });

  it('redeems atomically by hash, purpose and expiry', async () => {
    const userId = new Types.ObjectId();
    const { service, model } = setup({ userId, email: 'ada@example.com' });
    const raw = 'A'.repeat(43);
    await expect(service.consume(raw, 'verify_email')).resolves.toEqual({ userId: userId.toString(), email: 'ada@example.com' });
    const [filter] = model.findOneAndDelete.mock.calls[0];
    expect(filter).toMatchObject({ tokenHash: hashToken(raw), purpose: 'verify_email' });
    expect(filter.expiresAt.$gt).toBeInstanceOf(Date);
  });

  it('rejects malformed tokens without touching the database', async () => {
    const { service, model } = setup();
    for (const bad of [undefined, '', 'short', 'x'.repeat(200), { $ne: null }, 'A'.repeat(42) + '!']) {
      await expect(service.consume(bad, 'reset_password')).resolves.toBeNull();
    }
    expect(model.findOneAndDelete).not.toHaveBeenCalled();
  });
});
