import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Patch, Post, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthService, isRecentAuth } from '../auth/auth.service';
import { ChangePasswordSchema, DeleteAccountSchema, UpdateProfileSchema } from '../auth/dto/auth.dto';
import { CurrentUser, parse, type AuthUser } from '../common/http/validation';
import { UserService } from '../user/user.service';
import { AccountService } from './account.service';
import { RecoveryService } from '../auth/recovery.service';

@Controller('account')
@UseGuards(JwtAuthGuard)
export class AccountController {
  constructor(
    private readonly users: UserService,
    private readonly auth: AuthService,
    private readonly account: AccountService,
    private readonly recovery: RecoveryService,
  ) {}

  @Patch()
  async updateProfile(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const dto = parse(UpdateProfileSchema, body);
    const updated = await this.users.update(user.userId, { displayName: dto.displayName ?? undefined });
    return { user: this.users.toPublic(updated!) };
  }

  /** Changing the password signs out every other device. */
  @Post('password')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async changePassword(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const dto = parse(ChangePasswordSchema, body);
    const doc = await this.users.findByIdWithSecret(user.userId);
    if (doc?.passwordHash) {
      if (!dto.currentPassword) throw new BadRequestException({ message: 'Current password is required', errors: [{ path: 'currentPassword', message: 'Current password is required' }] });
      await this.auth.verifyPassword(user.userId, dto.currentPassword);
    } else {
      // First password for a Google/GitHub account: prove it's really you, recently.
      this.requireRecentAuth(user);
    }
    const passwordHash = await this.auth.hashPassword(dto.newPassword);
    const updated = await this.users.update(user.userId, { passwordHash, $inc: { tokenVersion: 1 } });
    this.auth.setSessionCookie(res, updated!);
    void this.recovery.notifyPasswordChanged(updated!);
    return { ok: true };
  }

  /** Everything we store about you, as portable JSON. */
  @Get('export')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async export(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    const data = await this.account.export(user.userId);
    const date = new Date().toISOString().slice(0, 10);
    res.set('Content-Disposition', `attachment; filename="superbrain-export-${user.username}-${date}.json"`);
    return data;
  }

  /** Accounts without a password prove identity by having signed in within the last few minutes. */
  private requireRecentAuth(user: AuthUser) {
    if (!isRecentAuth(user.issuedAt)) {
      throw new ForbiddenException({
        message: 'For your security, please sign in again to confirm it’s you.',
        errors: [{ path: 'reauth', message: 'Recent sign-in required' }],
      });
    }
  }

  @Delete()
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  async deleteAccount(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { password, confirm } = parse(DeleteAccountSchema, body);
    const doc = await this.users.findByIdWithSecret(user.userId);
    if (doc?.passwordHash) {
      if (!password) throw new BadRequestException({ message: 'Confirm with your password', errors: [{ path: 'password', message: 'Confirm with your password' }] });
      await this.auth.verifyPassword(user.userId, password);
    } else {
      if (confirm?.trim() !== user.username) {
        throw new BadRequestException({ message: 'Type your username to confirm', errors: [{ path: 'confirm', message: 'Type your username to confirm' }] });
      }
      this.requireRecentAuth(user);
    }
    await this.account.deleteEverything(user.userId);
    this.auth.clearSessionCookie(res);
    return { ok: true };
  }
}
