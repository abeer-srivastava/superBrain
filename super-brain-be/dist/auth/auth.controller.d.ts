import type { Response } from 'express';
import { AuthService } from './auth.service';
import { RecoveryService } from './recovery.service';
import { UserService } from '../user/user.service';
import { type AuthUser } from '../common/http/validation';
export declare class AuthController {
    private readonly authService;
    private readonly userService;
    private readonly recovery;
    private readonly logger;
    constructor(authService: AuthService, userService: UserService, recovery: RecoveryService);
    signup(body: unknown, res: Response): Promise<{
        user: import("../user/user.service").PublicUser;
    }>;
    signin(body: unknown, res: Response): Promise<{
        user: import("../user/user.service").PublicUser;
    }>;
    signout(res: Response): {
        ok: boolean;
    };
    signoutAll(user: AuthUser, res: Response): Promise<{
        ok: boolean;
    }>;
    forgotPassword(body: unknown): {
        ok: boolean;
    };
    resetPassword(body: unknown, res: Response): Promise<{
        user: import("../user/user.service").PublicUser;
    }>;
    verifyEmail(body: unknown): Promise<{
        ok: boolean;
    }>;
    resendVerification(user: AuthUser): Promise<{
        ok: boolean;
        alreadyVerified: boolean;
    } | {
        ok: boolean;
        alreadyVerified?: undefined;
    }>;
    me(user: AuthUser): Promise<{
        user: import("../user/user.service").PublicUser;
    }>;
}
