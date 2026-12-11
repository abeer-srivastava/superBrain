import { BadRequestException, Controller, Delete, Get, HttpCode, Logger, NotFoundException, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtService } from '@nestjs/jwt';
import type { CookieOptions, Request, Response } from 'express';
import { AuthService, SESSION_COOKIE, type JwtPayload } from '../auth.service';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { UserService } from '../../user/user.service';
import { OAUTH_PROVIDERS, type OAuthProvider } from '../../user/schemas/user.schema';
import { CurrentUser, type AuthUser } from '../../common/http/validation';
import { env } from '../../config/env';
import { OAuthError } from './oauth.providers';
import { OAUTH_COOKIE_PATH, OAUTH_STATE_COOKIE, OAUTH_STATE_TTL_SECONDS, OAuthService } from './oauth.service';

const OAUTH_LIMIT = { default: { limit: 30, ttl: 60_000 } };

function asProvider(p: string): OAuthProvider {
  if (!(OAUTH_PROVIDERS as readonly string[]).includes(p)) throw new NotFoundException('Unknown sign-in provider');
  return p as OAuthProvider;
}

/**
 * Sign in with Google / GitHub (authorization code flow + PKCE + state, and
 * an OIDC nonce for Google). Both legs are top-level browser navigations
 * through the web app's same-origin proxy, so cookies are first-party.
 */
@Controller('auth/oauth')
export class OAuthController {
  private readonly logger = new Logger(OAuthController.name);

  constructor(
    private readonly oauth: OAuthService,
    private readonly auth: AuthService,
    private readonly users: UserService,
    private readonly jwt: JwtService,
  ) {}

  private stateCookieOptions(): CookieOptions {
    return { httpOnly: true, secure: env().NODE_ENV === 'production', sameSite: 'lax', path: OAUTH_COOKIE_PATH };
  }

  /** The signed-in user, if any (for "connect account" flows). Same checks as the session guard. */
  private async currentUserId(req: Request): Promise<string | undefined> {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) return undefined;
    try {
      const payload = this.jwt.verify<JwtPayload>(token);
      if (payload.aud !== undefined || !payload.sub) return undefined;
      const user = await this.users.findById(payload.sub);
      return user && (user.tokenVersion ?? 0) === (payload.tv ?? 0) ? user._id.toString() : undefined;
    } catch {
      return undefined;
    }
  }

  @Get(':provider/start')
  @Throttle(OAUTH_LIMIT)
  async start(@Param('provider') p: string, @Query('next') next: unknown, @Query('link') link: unknown, @Req() req: Request, @Res() res: Response) {
    const provider = asProvider(p);
    const linking = link === '1';
    try {
      const linkUserId = linking ? await this.currentUserId(req) : undefined;
      if (linking && !linkUserId) return res.redirect(302, `/signin?next=${encodeURIComponent('/settings#connected')}`);
      const { url, cookie } = this.oauth.start(provider, { next: linking ? '/settings#connected' : next, linkUserId });
      res.cookie(OAUTH_STATE_COOKIE, cookie, { ...this.stateCookieOptions(), maxAge: OAUTH_STATE_TTL_SECONDS * 1000 });
      return res.redirect(302, url);
    } catch (e) {
      return this.fail(res, e, provider, linking);
    }
  }

  @Get(':provider/callback')
  @Throttle(OAUTH_LIMIT)
  async callback(@Param('provider') p: string, @Query() q: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    const provider = asProvider(p);
    const cookie = req.cookies?.[OAUTH_STATE_COOKIE] as string | undefined;
    // One-time use: the state cookie is cleared whatever happens next.
    res.clearCookie(OAUTH_STATE_COOKIE, this.stateCookieOptions());
    let linking = false;
    try {
      const state = this.oauth.verifyState(provider, cookie, q.state);
      linking = !!state.link;
      if (q.error) throw new OAuthError('denied', `Provider returned ${String(q.error).slice(0, 60)}`);
      const result = await this.oauth.complete(provider, state, q.code, linking ? await this.currentUserId(req) : undefined);
      if (linking) return res.redirect(302, `/settings?linked=${provider}#connected`);
      this.auth.setSessionCookie(res, result.user);
      return res.redirect(302, result.next);
    } catch (e) {
      return this.fail(res, e, provider, linking);
    }
  }

  /** Disconnect a provider, as long as the account keeps another way to sign in. */
  @Delete(':provider')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async unlink(@Param('provider') p: string, @CurrentUser() user: AuthUser) {
    const provider = asProvider(p);
    const doc = await this.users.findByIdWithSecret(user.userId);
    if (!doc?.identities?.some((i) => i.provider === provider)) throw new NotFoundException('That account isn’t connected');
    const others = doc.identities.filter((i) => i.provider !== provider).length;
    if (!doc.passwordHash && others === 0) {
      throw new BadRequestException('Set a password or connect another account first, so you can still sign in.');
    }
    const updated = await this.users.removeIdentity(user.userId, provider);
    this.logger.log(`Unlinked ${provider} from account ${user.userId}`);
    return { user: this.users.toPublic(updated!) };
  }

  private fail(res: Response, e: unknown, provider: OAuthProvider, linking: boolean) {
    const code = e instanceof OAuthError ? e.code : 'exchange_failed';
    if (e instanceof OAuthError) this.logger.warn(`OAuth ${provider} failed: ${code} (${e.message})`);
    else this.logger.error(`OAuth ${provider} failed unexpectedly`, (e as Error)?.stack ?? String(e));
    const target = linking ? `/settings?oauth_error=${code}#connected` : `/signin?error=${code}&provider=${provider}`;
    return res.redirect(302, target);
  }
}
