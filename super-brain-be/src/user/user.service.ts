import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User, UserDocument, type Identity, type OAuthProvider } from './schemas/user.schema';

export interface PublicUser {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  createdAt: Date | undefined;
  emailVerified: boolean;
  /** Only present when the document was loaded with its password hash selected. */
  hasPassword?: boolean;
  identities: { provider: OAuthProvider; email: string | null; linkedAt: Date }[];
}

@Injectable()
export class UserService {
  constructor(@InjectModel(User.name) private userModel: Model<User>) {}

  create(data: { email: string; username: string; passwordHash: string }): Promise<UserDocument> {
    return this.userModel.create(data);
  }

  /** A new account owned by a provider identity, with a provider-verified email and no password. */
  createFromIdentity(data: { email: string; username: string; displayName?: string; identity: Omit<Identity, 'linkedAt'> }): Promise<UserDocument> {
    return this.userModel.create({
      email: data.email,
      username: data.username,
      displayName: data.displayName,
      emailVerified: true,
      identities: [{ ...data.identity, linkedAt: new Date() }],
    });
  }

  findByIdentity(provider: OAuthProvider, providerId: string) {
    return this.userModel.findOne({ identities: { $elemMatch: { provider, providerId } } }).select('+passwordHash').exec();
  }

  /** Link an identity, unless the user already has one for this provider. Returns null if not linked. */
  addIdentity(userId: string, identity: Omit<Identity, 'linkedAt'>) {
    return this.userModel
      .findOneAndUpdate(
        { _id: userId, 'identities.provider': { $ne: identity.provider } },
        { $push: { identities: { ...identity, linkedAt: new Date() } } },
        { returnDocument: 'after' },
      )
      .select('+passwordHash')
      .exec();
  }

  removeIdentity(userId: string, provider: OAuthProvider) {
    return this.userModel
      .findByIdAndUpdate(userId, { $pull: { identities: { provider } } }, { returnDocument: 'after' })
      .select('+passwordHash')
      .exec();
  }

  markEmailVerified(userId: string) {
    return this.userModel.findByIdAndUpdate(userId, { $set: { emailVerified: true } }, { returnDocument: 'after' }).select('+passwordHash').exec();
  }

  async usernameTaken(username: string) {
    return !!(await this.userModel.exists({ username }));
  }

  findByUsername(username: string) {
    return this.userModel.findOne({ username }).exec();
  }

  findByEmail(email: string) {
    return this.userModel.findOne({ email: email.toLowerCase() }).exec();
  }

  /** Includes the password hash — only for credential checks. */
  findByIdentifierWithSecret(identifier: string) {
    const query = identifier.includes('@')
      ? { email: identifier.toLowerCase() }
      : { username: identifier };
    return this.userModel.findOne(query).select('+passwordHash').exec();
  }

  findByIdWithSecret(id: string) {
    return this.userModel.findById(id).select('+passwordHash').exec();
  }

  findById(id: string) {
    return this.userModel.findById(id).exec();
  }

  async update(id: string, updates: Partial<Pick<User, 'displayName' | 'passwordHash'>> & { $inc?: any }) {
    const { $inc, ...set } = updates;
    return this.userModel
      .findByIdAndUpdate(id, { $set: set, ...($inc ? { $inc } : {}) }, { returnDocument: 'after' })
      .select('+passwordHash')
      .exec();
  }

  async bumpTokenVersion(id: string) {
    return this.userModel.findByIdAndUpdate(id, { $inc: { tokenVersion: 1 } }, { returnDocument: 'after' }).exec();
  }

  async deleteById(id: string) {
    await this.userModel.deleteOne({ _id: id }).exec();
  }

  toPublic(user: UserDocument): PublicUser {
    return {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      displayName: user.displayName ?? null,
      createdAt: user.createdAt,
      emailVerified: !!user.emailVerified,
      // Never the hash itself: only whether one exists, and only when it was loaded.
      ...(user.isSelected('passwordHash') ? { hasPassword: !!user.passwordHash } : {}),
      identities: (user.identities ?? []).map((i) => ({ provider: i.provider, email: i.email ?? null, linkedAt: i.linkedAt })),
    };
  }
}
