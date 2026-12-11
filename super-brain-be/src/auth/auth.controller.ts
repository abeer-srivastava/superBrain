import { BadRequestException, Body, Controller, Get, HttpCode, Logger, Post, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthService } from './auth.service';
import { ForgotPasswordSchema, ResetPasswordSchema, SigninSchema, SignupSchema, VerifyEmailSchema } from './dto/auth.dto';
import { RecoveryService } from './recovery.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { UserService } from '../user/user.service';
import { CurrentUser, parse, type AuthUser } from '../common/http/validation';

/** Strict limits on credential endpoints to slow down brute forcing. */
const AUTH_LIMIT = { default: { limit: 10, ttl: 60_000 } };

const INVALID_LINK = 'This link is invalid or has expired. Please request a new one.';

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly userService: UserService,
    private readonly recovery: RecoveryService,
  ) {}

  @Post('signup')
  @Throttle(AUTH_LIMIT)
  async signup(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const user = await this.authService.signup(parse(SignupSchema, body));
    this.authService.setSessionCookie(res, user);
    // Confirmation email in the background: sign-up never waits on (or fails because of) email.
    void this.recovery.sendVerification(user).catch((e) => this.logger.warn(`Verification email failed for ${user._id}: ${e.message}`));
    return { user: this.userService.toPublic(user) };
  }

  @Post('signin')
  @HttpCode(200)
  @Throttle(AUTH_LIMIT)
  async signin(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const user = await this.authService.validateCredentials(parse(SigninSchema, body));
    this.authService.setSessionCookie(res, user);
    return { user: this.userService.toPublic(user) };
  }

  @Post('signout')
  @HttpCode(200)
  signout(@Res({ passthrough: true }) res: Response) {
    this.authService.clearSessionCookie(res);
    return { ok: true };
  }

  /** Revokes every session on every device, including this one. */
  @Post('signout-all')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async signoutAll(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.userService.bumpTokenVersion(user.userId);
    this.authService.clearSessionCookie(res);
    return { ok: true };
  }

  // ── Email verification & password reset ───────────────────────────────

  /** Always the same answer, whether or not the email has an account. */
  @Post('password/forgot')
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  forgotPassword(@Body() body: unknown) {
    const { email } = parse(ForgotPasswordSchema, body);
    // Not awaited: lookup and sending happen after the response, so timing can't reveal whether the account exists.
    void this.recovery.requestPasswordReset(email).catch((e) => this.logger.warn(`Password reset email failed: ${e.message}`));
    return { ok: true };
  }

  /** Set a new password from an emailed link; signs out every other device and signs this one in. */
  @Post('password/reset')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async resetPassword(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { token, newPassword } = parse(ResetPasswordSchema, body);
    const user = await this.recovery.resetPassword(token, newPassword);
    if (!user) throw new BadRequestException({ message: INVALID_LINK, errors: [{ path: 'token', message: INVALID_LINK }] });
    this.authService.setSessionCookie(res, user);
    return { user: this.userService.toPublic(user) };
  }

  /** Confirm an email address from an emailed link (works signed in or not, on any device). */
  @Post('email/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verifyEmail(@Body() body: unknown) {
    const { token } = parse(VerifyEmailSchema, body);
    const user = await this.recovery.verifyEmail(token);
    if (!user) throw new BadRequestException({ message: INVALID_LINK, errors: [{ path: 'token', message: INVALID_LINK }] });
    return { ok: true };
  }

  @Post('email/resend')
  @HttpCode(202)
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async resendVerification(@CurrentUser() user: AuthUser) {
    const doc = await this.userService.findById(user.userId);
    if (doc?.emailVerified) return { ok: true, alreadyVerified: true };
    await this.recovery.sendVerification(doc!, { explicit: true });
    return { ok: true };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: AuthUser) {
    // Loaded with the hash only so `hasPassword` can be reported; the hash never leaves the server.
    const doc = await this.userService.findByIdWithSecret(user.userId);
    return { user: this.userService.toPublic(doc!) };
  }
}
