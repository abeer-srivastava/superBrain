import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { createHash, randomBytes } from 'node:crypto';
import { AuthToken, type TokenPurpose } from './auth-token.schema';

export const hashToken = (raw: string) => createHash('sha256').update(raw).digest('hex');

/** Raw tokens are 256 random bits, base64url: long enough that guessing is hopeless. */
const RAW_TOKEN = /^[A-Za-z0-9_-]{43}$/;

@Injectable()
export class AuthTokenService {
  constructor(@InjectModel(AuthToken.name) private readonly tokens: Model<AuthToken>) {}

  /** Create a token and return the raw value (to email). Only its hash is stored. */
  async issue(userId: string, email: string, purpose: TokenPurpose, ttlMs: number): Promise<string> {
    const raw = randomBytes(32).toString('base64url');
    await this.tokens.create({ userId: new Types.ObjectId(userId), email, purpose, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + ttlMs) });
    return raw;
  }

  /**
   * Redeem a token exactly once. The lookup and delete are one atomic
   * operation, so two concurrent requests can't both succeed.
   */
  async consume(raw: unknown, purpose: TokenPurpose): Promise<{ userId: string; email: string } | null> {
    if (typeof raw !== 'string' || !RAW_TOKEN.test(raw)) return null;
    const doc = await this.tokens.findOneAndDelete({ tokenHash: hashToken(raw), purpose, expiresAt: { $gt: new Date() } }).lean().exec();
    return doc ? { userId: doc.userId.toString(), email: doc.email } : null;
  }

  /** How many tokens of this kind were issued to the user recently (for per-account limits). */
  countSince(userId: string, purpose: TokenPurpose, sinceMs: number) {
    return this.tokens.countDocuments({ userId: new Types.ObjectId(userId), purpose, createdAt: { $gt: new Date(Date.now() - sinceMs) } }).exec();
  }

  /** Invalidate outstanding links (e.g. every reset link once the password changes). */
  async revokeAll(userId: string, purpose?: TokenPurpose) {
    await this.tokens.deleteMany({ userId: new Types.ObjectId(userId), ...(purpose ? { purpose } : {}) }).exec();
  }
}
