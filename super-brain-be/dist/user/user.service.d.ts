import { Model } from 'mongoose';
import { User, UserDocument, type Identity, type OAuthProvider } from './schemas/user.schema';
export interface PublicUser {
    id: string;
    username: string;
    email: string;
    displayName: string | null;
    createdAt: Date | undefined;
    emailVerified: boolean;
    hasPassword?: boolean;
    identities: {
        provider: OAuthProvider;
        email: string | null;
        linkedAt: Date;
    }[];
}
export declare class UserService {
    private userModel;
    constructor(userModel: Model<User>);
    create(data: {
        email: string;
        username: string;
        passwordHash: string;
    }): Promise<UserDocument>;
    createFromIdentity(data: {
        email: string;
        username: string;
        displayName?: string;
        identity: Omit<Identity, 'linkedAt'>;
    }): Promise<UserDocument>;
    findByIdentity(provider: OAuthProvider, providerId: string): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    addIdentity(userId: string, identity: Omit<Identity, 'linkedAt'>): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    removeIdentity(userId: string, provider: OAuthProvider): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    markEmailVerified(userId: string): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    usernameTaken(username: string): Promise<boolean>;
    findByUsername(username: string): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    findByEmail(email: string): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    findByIdentifierWithSecret(identifier: string): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    findByIdWithSecret(id: string): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    findById(id: string): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    update(id: string, updates: Partial<Pick<User, 'displayName' | 'passwordHash'>> & {
        $inc?: any;
    }): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    bumpTokenVersion(id: string): Promise<(import("mongoose").Document<unknown, {}, User, {}, import("mongoose").DefaultSchemaOptions> & User & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    deleteById(id: string): Promise<void>;
    toPublic(user: UserDocument): PublicUser;
}
