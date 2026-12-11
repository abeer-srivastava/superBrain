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
Object.defineProperty(exports, "__esModule", { value: true });
exports.JwtStrategy = void 0;
const passport_jwt_1 = require("passport-jwt");
const passport_1 = require("@nestjs/passport");
const common_1 = require("@nestjs/common");
const user_service_1 = require("../../user/user.service");
const env_1 = require("../../config/env");
const auth_service_1 = require("../auth.service");
const fromCookie = (req) => req?.cookies?.[auth_service_1.SESSION_COOKIE] ?? null;
let JwtStrategy = class JwtStrategy extends (0, passport_1.PassportStrategy)(passport_jwt_1.Strategy) {
    userService;
    constructor(userService) {
        super({
            jwtFromRequest: passport_jwt_1.ExtractJwt.fromExtractors([fromCookie, passport_jwt_1.ExtractJwt.fromAuthHeaderAsBearerToken()]),
            ignoreExpiration: false,
            secretOrKey: (0, env_1.env)().JWT_SECRET,
        });
        this.userService = userService;
    }
    async validate(payload) {
        if (payload.aud !== undefined || !payload.sub)
            throw new common_1.UnauthorizedException('Your session has expired. Please sign in again.');
        const user = await this.userService.findById(payload.sub);
        if (!user || (user.tokenVersion ?? 0) !== (payload.tv ?? 0)) {
            throw new common_1.UnauthorizedException('Your session has expired. Please sign in again.');
        }
        return { userId: user._id.toString(), username: user.username, issuedAt: payload.iat };
    }
};
exports.JwtStrategy = JwtStrategy;
exports.JwtStrategy = JwtStrategy = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [user_service_1.UserService])
], JwtStrategy);
//# sourceMappingURL=jwt.strategy.js.map