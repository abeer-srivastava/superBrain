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
exports.UserSchema = exports.User = exports.Identity = exports.OAUTH_PROVIDERS = void 0;
const mongoose_1 = require("@nestjs/mongoose");
exports.OAUTH_PROVIDERS = ['google', 'github'];
let Identity = class Identity {
    provider;
    providerId;
    email;
    linkedAt;
};
exports.Identity = Identity;
__decorate([
    (0, mongoose_1.Prop)({ type: String, required: true, enum: exports.OAUTH_PROVIDERS }),
    __metadata("design:type", String)
], Identity.prototype, "provider", void 0);
__decorate([
    (0, mongoose_1.Prop)({ required: true }),
    __metadata("design:type", String)
], Identity.prototype, "providerId", void 0);
__decorate([
    (0, mongoose_1.Prop)(),
    __metadata("design:type", String)
], Identity.prototype, "email", void 0);
__decorate([
    (0, mongoose_1.Prop)({ default: () => new Date() }),
    __metadata("design:type", Date)
], Identity.prototype, "linkedAt", void 0);
exports.Identity = Identity = __decorate([
    (0, mongoose_1.Schema)({ _id: false })
], Identity);
const IdentitySchema = mongoose_1.SchemaFactory.createForClass(Identity);
let User = class User {
    email;
    username;
    displayName;
    passwordHash;
    emailVerified;
    identities;
    tokenVersion;
    createdAt;
    updatedAt;
};
exports.User = User;
__decorate([
    (0, mongoose_1.Prop)({ required: true, unique: true, lowercase: true, trim: true }),
    __metadata("design:type", String)
], User.prototype, "email", void 0);
__decorate([
    (0, mongoose_1.Prop)({ required: true, unique: true, trim: true }),
    __metadata("design:type", String)
], User.prototype, "username", void 0);
__decorate([
    (0, mongoose_1.Prop)({ trim: true, maxlength: 60 }),
    __metadata("design:type", String)
], User.prototype, "displayName", void 0);
__decorate([
    (0, mongoose_1.Prop)({ select: false }),
    __metadata("design:type", String)
], User.prototype, "passwordHash", void 0);
__decorate([
    (0, mongoose_1.Prop)({ default: false }),
    __metadata("design:type", Boolean)
], User.prototype, "emailVerified", void 0);
__decorate([
    (0, mongoose_1.Prop)({ type: [IdentitySchema], default: [] }),
    __metadata("design:type", Array)
], User.prototype, "identities", void 0);
__decorate([
    (0, mongoose_1.Prop)({ default: 0 }),
    __metadata("design:type", Number)
], User.prototype, "tokenVersion", void 0);
exports.User = User = __decorate([
    (0, mongoose_1.Schema)({ timestamps: true })
], User);
exports.UserSchema = mongoose_1.SchemaFactory.createForClass(User);
exports.UserSchema.index({ 'identities.provider': 1, 'identities.providerId': 1 }, { unique: true, name: 'identity_unique', partialFilterExpression: { 'identities.providerId': { $exists: true } } });
//# sourceMappingURL=user.schema.js.map