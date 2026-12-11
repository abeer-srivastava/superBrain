import { Types } from 'mongoose';
import { RecoveryService } from './recovery.service';

const user = (extra: Record<string, unknown> = {}) => ({ _id: new Types.ObjectId(), username: 'ada', email: 'ada@example.com', emailVerified: false, ...extra }) as any;

function setup(over: { users?: Record<string, jest.Mock>; tokens?: Record<string, jest.Mock>; mailAvailable?: boolean } = {}) {
  const users = {
    findByEmail: jest.fn().mockResolvedValue(null),
    findById: jest.fn().mockResolvedValue(null),
    markEmailVerified: jest.fn().mockImplementation(async () => user({ emailVerified: true })),
    update: jest.fn().mockImplementation(async () => user()),
    ...over.users,
  };
  const tokens = {
    issue: jest.fn().mockResolvedValue('T'.repeat(43)),
    consume: jest.fn().mockResolvedValue(null),
    countSince: jest.fn().mockResolvedValue(0),
    revokeAll: jest.fn().mockResolvedValue(undefined),
    ...over.tokens,
  };
  const mail = { available: over.mailAvailable ?? true, send: jest.fn().mockResolvedValue(undefined) };
  const auth = { hashPassword: jest.fn().mockResolvedValue('hashed') };
  return { service: new RecoveryService(users as any, tokens as any, mail as any, auth as any), users, tokens, mail, auth };
}

describe('RecoveryService', () => {
  describe('requestPasswordReset', () => {
    it('does nothing for unknown emails (same outcome, no enumeration)', async () => {
      const { service, mail, tokens } = setup();
      await expect(service.requestPasswordReset('nobody@example.com')).resolves.toBeUndefined();
      expect(tokens.issue).not.toHaveBeenCalled();
      expect(mail.send).not.toHaveBeenCalled();
    });

    it('emails a link with the token in the URL fragment, never the query', async () => {
      const { service, mail } = setup({ users: { findByEmail: jest.fn().mockResolvedValue(user()) } });
      await service.requestPasswordReset('ada@example.com');
      const sent = mail.send.mock.calls[0][0];
      expect(sent.to).toBe('ada@example.com');
      expect(sent.text).toContain(`/reset-password#token=${'T'.repeat(43)}`);
      expect(sent.text).not.toContain('?token=');
    });

    it('stays quiet when the per-account limit is reached', async () => {
      const { service, mail } = setup({ users: { findByEmail: jest.fn().mockResolvedValue(user()) }, tokens: { countSince: jest.fn().mockResolvedValue(1) } });
      await service.requestPasswordReset('ada@example.com');
      expect(mail.send).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    it('rejects invalid or used links', async () => {
      const { service, users } = setup();
      await expect(service.resetPassword('bad', 'New-pass-123')).resolves.toBeNull();
      expect(users.update).not.toHaveBeenCalled();
    });

    it('rejects a link sent to an address the account no longer uses', async () => {
      const u = user({ email: 'new@example.com' });
      const { service, users } = setup({ users: { findById: jest.fn().mockResolvedValue(u) }, tokens: { consume: jest.fn().mockResolvedValue({ userId: u._id.toString(), email: 'old@example.com' }) } });
      await expect(service.resetPassword('T'.repeat(43), 'New-pass-123')).resolves.toBeNull();
      expect(users.update).not.toHaveBeenCalled();
    });

    it('sets the password, signs out every device, kills other links and verifies the email', async () => {
      const u = user();
      const { service, users, tokens, mail } = setup({ users: { findById: jest.fn().mockResolvedValue(u) }, tokens: { consume: jest.fn().mockResolvedValue({ userId: u._id.toString(), email: u.email }) } });
      await expect(service.resetPassword('T'.repeat(43), 'New-pass-123')).resolves.toBeTruthy();
      expect(users.update).toHaveBeenCalledWith(u._id.toString(), { passwordHash: 'hashed', $inc: { tokenVersion: 1 } });
      expect(users.markEmailVerified).toHaveBeenCalledWith(u._id.toString());
      expect(tokens.revokeAll).toHaveBeenCalledWith(u._id.toString(), 'reset_password');
      await new Promise((r) => setImmediate(r));
      expect(mail.send.mock.calls[0][0].subject).toMatch(/password was changed/i);
    });
  });

  describe('verification', () => {
    it('is not sent to already-verified accounts or when email is off', async () => {
      const a = setup();
      await a.service.sendVerification(user({ emailVerified: true }));
      expect(a.mail.send).not.toHaveBeenCalled();
      const b = setup({ mailAvailable: false });
      await b.service.sendVerification(user());
      expect(b.mail.send).not.toHaveBeenCalled();
    });

    it('tells someone who clicked Resend too often to wait', async () => {
      const { service } = setup({ tokens: { countSince: jest.fn().mockResolvedValue(1) } });
      await expect(service.sendVerification(user(), { explicit: true })).rejects.toThrow(/just sent/);
    });

    it('marks the email verified once, for the address it was sent to', async () => {
      const u = user();
      const { service, users } = setup({ users: { findById: jest.fn().mockResolvedValue(u) }, tokens: { consume: jest.fn().mockResolvedValue({ userId: u._id.toString(), email: u.email }) } });
      await expect(service.verifyEmail('T'.repeat(43))).resolves.toBeTruthy();
      expect(users.markEmailVerified).toHaveBeenCalledWith(u._id.toString());
    });
  });
});
