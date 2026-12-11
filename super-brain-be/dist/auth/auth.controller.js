"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var AuthController_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthController = void 0;
const common_1 = require("@nestjs/common");
const throttler_1 = require("@nestjs/throttler");
const auth_service_1 = require("./auth.service");
const auth_dto_1 = require("./dto/auth.dto");
const recovery_service_1 = require("./recovery.service");
const jwt_auth_guard_1 = require("./guards/jwt-auth.guard");
const user_service_1 = require("../user/user.service");
const validation_1 = require("../common/http/validation");
const AUTH_LIMIT = { default: { limit: 10, ttl: 60_000 } };
const INVALID_LINK = 'This link is invalid or has expired. Please request a new one.';
let AuthController = AuthController_1 = class AuthController {
    authService;
    userService;
    recovery;
    logger = new common_1.Logger(AuthController_1.name);
    constructor(authService, userService, recovery) {
        this.authService = authService;
        this.userService = userService;
        this.recovery = recovery;
    }
    async signup(body, res) {
        const user = await this.authService.signup((0, validation_1.parse)(auth_dto_1.SignupSchema, body));
        this.authService.setSessionCookie(res, user);
        void this.recovery.sendVerification(user).catch((e) => this.logger.warn(`Verification email failed for ${user._id}: ${e.message}`));
        return { user: this.userService.toPublic(user) };
    }
    async signin(body, res) {
        const user = await this.authService.validateCredentials((0, validation_1.parse)(auth_dto_1.SigninSchema, body));
        this.authService.setSessionCookie(res, user);
        return { user: this.userService.toPublic(user) };
    }
    signout(res) {
        this.authService.clearSessionCookie(res);
        return { ok: true };
    }
    async signoutAll(user, res) {
        await this.userService.bumpTokenVersion(user.userId);
        this.authService.clearSessionCookie(res);
        return { ok: true };
    }
    forgotPassword(body) {
        const { email } = (0, validation_1.parse)(auth_dto_1.ForgotPasswordSchema, body);
        void this.recovery.requestPasswordReset(email).catch((e) => this.logger.warn(`Password reset email failed: ${e.message}`));
        return { ok: true };
    }
    async resetPassword(body, res) {
        const { token, newPassword } = (0, validation_1.parse)(auth_dto_1.ResetPasswordSchema, body);
        const user = await this.recovery.resetPassword(token, newPassword);
        if (!user)
            throw new common_1.BadRequestException({ message: INVALID_LINK, errors: [{ path: 'token', message: INVALID_LINK }] });
        this.authService.setSessionCookie(res, user);
        return { user: this.userService.toPublic(user) };
    }
    async verifyEmail(body) {
        const { token } = (0, validation_1.parse)(auth_dto_1.VerifyEmailSchema, body);
        const user = await this.recovery.verifyEmail(token);
        if (!user)
            throw new common_1.BadRequestException({ message: INVALID_LINK, errors: [{ path: 'token', message: INVALID_LINK }] });
        return { ok: true };
    }
    async resendVerification(user) {
        const doc = await this.userService.findById(user.userId);
        if (doc?.emailVerified)
            return { ok: true, alreadyVerified: true };
        await this.recovery.sendVerification(doc, { explicit: true });
        return { ok: true };
    }
    async me(user) {
        const doc = await this.userService.findByIdWithSecret(user.userId);
        return { user: this.userService.toPublic(doc) };
    }
};
exports.AuthController = AuthController;
__decorate([
    (0, common_1.Post)('signup'),
    (0, throttler_1.Throttle)(AUTH_LIMIT),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "signup", null);
__decorate([
    (0, common_1.Post)('signin'),
    (0, common_1.HttpCode)(200),
    (0, throttler_1.Throttle)(AUTH_LIMIT),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "signin", null);
__decorate([
    (0, common_1.Post)('signout'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AuthController.prototype, "signout", null);
__decorate([
    (0, common_1.Post)('signout-all'),
    (0, common_1.HttpCode)(200),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __param(0, (0, validation_1.CurrentUser)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "signoutAll", null);
__decorate([
    (0, common_1.Post)('password/forgot'),
    (0, common_1.HttpCode)(202),
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60_000 } }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AuthController.prototype, "forgotPassword", null);
__decorate([
    (0, common_1.Post)('password/reset'),
    (0, common_1.HttpCode)(200),
    (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 60_000 } }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "resetPassword", null);
__decorate([
    (0, common_1.Post)('email/verify'),
    (0, common_1.HttpCode)(200),
    (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 60_000 } }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "verifyEmail", null);
__decorate([
    (0, common_1.Post)('email/resend'),
    (0, common_1.HttpCode)(202),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60_000 } }),
    __param(0, (0, validation_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "resendVerification", null);
__decorate([
    (0, common_1.Get)('me'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __param(0, (0, validation_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "me", null);
exports.AuthController = AuthController = AuthController_1 = __decorate([
    (0, common_1.Controller)('auth'),
    __metadata("design:paramtypes", [auth_service_1.AuthService,
        user_service_1.UserService,
        recovery_service_1.RecoveryService])
], AuthController);
//# sourceMappingURL=auth.controller.js.map