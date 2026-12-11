import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { UserService } from '../user/user.service';
import type { UserDocument } from '../user/schemas/user.schema';
import { MailService } from '../mail/mail.service';
import { passwordChangedMail, resetPasswordMail, verifyEmailMail } from '../mail/templates';
import { publicAppUrl } from '../config/env';
import { AuthService } from './auth.service';
import { AuthTokenService } from './tokens/auth-token.service';

export const VERIFY_TTL_MS = 24 * 60 * 60_000;
export const RESET_TTL_MS = 30 * 60_000;
/** Per account: at most this many emails of a kind per hour, and one per minute. */
const MAX_PER_HOUR = 3;
const COOLDOWN_MS = 60_000;

/** The link-carrying flows: confirm an email address, and reset a forgotten password. */
@Injectable()
export class RecoveryService {
  private readonly logger = new Logger(RecoveryService.name);

  constructor(
    private readonly users: UserService,
    private readonly tokens: AuthTokenService,
    private readonly mail: MailService,
    private readonly auth: AuthService,
  ) {}

  // Tokens go in the URL fragment: browsers never send it to any server, so
  // links can't leak through server logs, proxies or Referer headers.
  private link(path: string, token: string) {
    return `${publicAppUrl()}${path}#token=${token}`;
  }

  private async withinLimits(userId: string, purpose: 'verify_email' | 'reset_password') {
    const [lastMinute, lastHour] = await Promise.all([
      this.tokens.countSince(userId, purpose, COOLDOWN_MS),
      this.tokens.countSince(userId, purpose, 60 * 60_000),
    ]);
    return lastMinute === 0 && lastHour < MAX_PER_HOUR;
  }

  /** Send a confirmation link. `explicit` (user clicked "Resend") reports rate limits; automatic sends are silent. */
  async sendVerification(user: UserDocument, opts: { explicit?: boolean } = {}) {
    if (user.emailVerified || !this.mail.available) return;
    const userId = user._id.toString();
    if (!(await this.withinLimits(userId, 'verify_email'))) {
      if (opts.explicit) throw new HttpException('We just sent a link. Please check your inbox (and spam), or try again in a minute.', HttpStatus.TOO_MANY_REQUESTS);
      return;
    }
    const token = await this.tokens.issue(userId, user.email, 'verify_email', VERIFY_TTL_MS);
    await this.mail.send({ to: user.email, ...verifyEmailMail({ username: user.username, url: this.link('/verify-email', token), hours: VERIFY_TTL_MS / 3_600_000 }) });
  }

  async verifyEmail(raw: unknown): Promise<UserDocument | null> {
    const t = await this.tokens.consume(raw, 'verify_email');
    if (!t) return null;
    const user = await this.users.findById(t.userId);
    // Only valid for the address the link was sent to.
    if (!user || user.email !== t.email) return null;
    const updated = await this.users.markEmailVerified(t.userId);
    await this.tokens.revokeAll(t.userId, 'verify_email');
    this.logger.log(`Email verified for account ${t.userId}`);
    return updated;
  }

  /**
   * Start a reset. Always resolves the same way whether or not the email is
   * registered, and is meant to be run in the background so response timing
   * reveals nothing either.
   */
  async requestPasswordReset(email: string) {
    if (!this.mail.available) return;
    const user = await this.users.findByEmail(email);
    if (!user) return;
    const userId = user._id.toString();
    if (!(await this.withinLimits(userId, 'reset_password'))) return;
    const token = await this.tokens.issue(userId, user.email, 'reset_password', RESET_TTL_MS);
    await this.mail.send({ to: user.email, ...resetPasswordMail({ username: user.username, url: this.link('/reset-password', token), minutes: RESET_TTL_MS / 60_000 }) });
    this.logger.log(`Password reset requested for account ${userId}`);
  }

  /**
   * Finish a reset: set the password, sign out every device, kill other reset
   * links, and (since the link proved control of the inbox) mark the email verified.
   */
  async resetPassword(raw: unknown, newPassword: string): Promise<UserDocument | null> {
    const t = await this.tokens.consume(raw, 'reset_password');
    if (!t) return null;
    const user = await this.users.findById(t.userId);
    if (!user || user.email !== t.email) return null;
    const passwordHash = await this.auth.hashPassword(newPassword);
    const updated = await this.users.update(t.userId, { passwordHash, $inc: { tokenVersion: 1 } });
    await this.users.markEmailVerified(t.userId);
    await this.tokens.revokeAll(t.userId, 'reset_password');
    this.logger.log(`Password reset completed for account ${t.userId}`);
    void this.notifyPasswordChanged(updated!);
    return updated;
  }

  /** Security notice after any password change. Best effort: never blocks or fails the change. */
  async notifyPasswordChanged(user: UserDocument) {
    if (!this.mail.available) return;
    try {
      await this.mail.send({ to: user.email, ...passwordChangedMail({ username: user.username, when: new Date(), resetUrl: `${publicAppUrl()}/forgot-password` }) });
    } catch (e: any) {
      this.logger.warn(`Password-changed notice failed for ${user._id}: ${e.message}`);
    }
  }
}
