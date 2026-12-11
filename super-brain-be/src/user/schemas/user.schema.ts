import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type UserDocument = HydratedDocument<User>;

export const OAUTH_PROVIDERS = ['google', 'github'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

/** A linked sign-in provider. `providerId` is the provider's stable user id (never the email or login, which can change). */
@Schema({ _id: false })
export class Identity {
  @Prop({ type: String, required: true, enum: OAUTH_PROVIDERS })
  provider: OAuthProvider;

  @Prop({ required: true })
  providerId: string;

  /** The verified email the provider reported when linked (informational). */
  @Prop()
  email?: string;

  @Prop({ default: () => new Date() })
  linkedAt: Date;
}
const IdentitySchema = SchemaFactory.createForClass(Identity);

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  @Prop({ required: true, unique: true, trim: true })
  username: string;

  /** Optional display name shown on the public page. */
  @Prop({ trim: true, maxlength: 60 })
  displayName?: string;

  /** Absent for accounts created with Google/GitHub until the user sets a password. */
  @Prop({ select: false })
  passwordHash?: string;

  /**
   * True only when a trusted provider has confirmed the user owns `email`.
   * Password sign-ups don't verify email ownership, so they stay false; this
   * gates automatic account linking (see OAuthService).
   */
  @Prop({ default: false })
  emailVerified: boolean;

  @Prop({ type: [IdentitySchema], default: [] })
  identities: Identity[];

  /**
   * Incremented to revoke every outstanding session (password change,
   * "sign out everywhere"). Embedded in each JWT as `tv`.
   */
  @Prop({ default: 0 })
  tokenVersion: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);

// One SuperBrain account per provider identity. Partial, so accounts without
// identities don't all collide on a missing value.
UserSchema.index(
  { 'identities.provider': 1, 'identities.providerId': 1 },
  { unique: true, name: 'identity_unique', partialFilterExpression: { 'identities.providerId': { $exists: true } } },
);
