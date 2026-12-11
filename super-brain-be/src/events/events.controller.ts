import { Controller, Get, HttpException, HttpStatus, Req, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser, type AuthUser } from '../common/http/validation';
import { EventsService } from './events.service';

const HEARTBEAT_MS = 25_000;
/** Reconnecting periodically re-checks the session (e.g. after "sign out everywhere"). */
const MAX_LIFETIME_MS = 30 * 60_000;
const MAX_STREAMS_PER_USER = 10;

@Controller('events')
@UseGuards(JwtAuthGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  /** Server-sent events: tells the browser which items changed so it can refetch them. */
  @Get()
  @SkipThrottle()
  stream(@CurrentUser() user: AuthUser, @Req() req: Request, @Res() res: Response) {
    if (this.events.connections(user.userId) >= MAX_STREAMS_PER_USER) {
      throw new HttpException('Too many open tabs are listening for updates', HttpStatus.TOO_MANY_REQUESTS);
    }

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    // Tell EventSource how long to wait before reconnecting.
    res.write('retry: 5000\n\n');

    const unsubscribe = this.events.subscribe(user.userId, (event) => {
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    });
    // Comments keep proxies and load balancers from closing an idle stream.
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
    const lifetime = setTimeout(() => res.end(), MAX_LIFETIME_MS);
    // Lets shutdown end this stream instead of waiting on it.
    const untrack = this.events.trackStream(() => res.end());

    req.on('close', () => {
      clearInterval(heartbeat);
      clearTimeout(lifetime);
      unsubscribe();
      untrack();
    });
  }
}
