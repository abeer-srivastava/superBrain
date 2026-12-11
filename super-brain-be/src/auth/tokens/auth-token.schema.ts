import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

export const TOKEN_PURPOSES = ['verify_email', 'reset_password'] as const;
export type TokenPurpose = (typeof TOKEN_PURPOSES)[number];

/**
 * A one-time token sent by email. Only the SHA-256 hash is stored, so a
 * database leak doesn't expose usable links.
 */
@Schema({ collection: 'auth_tokens', timestamps: { createdAt: true, updatedAt: false } })
export class AuthToken {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true, enum: TOKEN_PURPOSES })
  purpose: TokenPurpose;

  @Prop({ required: true, unique: true })
  tokenHash: string;

  /** The address the link was sent to; the token is only valid while it's still the account's email. */
  @Prop({ required: true })
  email: string;

  @Prop({ required: true })
  expiresAt: Date;

  createdAt?: Date;
}

export const AuthTokenSchema = SchemaFactory.createForClass(AuthToken);
// MongoDB deletes expired tokens on its own.
AuthTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
