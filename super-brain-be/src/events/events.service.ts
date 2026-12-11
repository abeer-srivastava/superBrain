import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { env } from '../config/env';
import { redisConnection } from '../config/redis';

/** What changed. Deliberately carries ids only: clients refetch through the authenticated API. */
export interface ContentEvent {
  type: 'content';
  id: string;
  status?: string;
  deleted?: boolean;
}

type Listener = (event: ContentEvent) => void;

/**
 * Per-user change notifications, fanned out through Redis pub/sub so an event
 * raised in any process (API or a separate worker) reaches the browser
 * connected to any API instance.
 *
 * Strictly best-effort: publishing never throws, and if Redis is unavailable
 * clients simply fall back to polling.
 */
@Injectable()
export class EventsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventsService.name);
  private readonly listeners = new Map<string, Set<Listener>>();
  /** Closers for open SSE responses, ended on shutdown (see onModuleDestroy). */
  private readonly streams = new Set<() => void>();
  private readonly channel = `${env().QUEUE_PREFIX}:events`;
  private pub?: Redis;
  private sub?: Redis;

  onModuleInit() {
    if (env().NODE_ENV === 'test') return;
    const opts = { ...redisConnection(), lazyConnect: false, maxRetriesPerRequest: 1, enableOfflineQueue: false };
    this.pub = new Redis(opts);
    this.sub = new Redis({ ...opts, maxRetriesPerRequest: null });
    for (const c of [this.pub, this.sub]) c.on('error', (e) => this.logger.debug(`Redis: ${e.message}`));
    this.sub.on('ready', () => void this.sub!.subscribe(this.channel).catch((e) => this.logger.warn(`Subscribe failed: ${e.message}`)));
    this.sub.on('message', (_channel, raw: string) => this.dispatch(raw));
  }

  /**
   * End every open stream first. An HTTP server can't finish closing while
   * long-lived SSE connections are open, so without this a restart (deploys,
   * `nest start --watch`) hangs until each stream's lifetime runs out. Clients
   * reconnect to the new instance on their own.
   */
  async onModuleDestroy() {
    for (const close of Array.from(this.streams)) {
      try {
        close();
      } catch {
        /* already closed */
      }
    }
    this.streams.clear();
    await Promise.allSettled([this.pub?.quit(), this.sub?.quit()]);
  }

  /** Track an open SSE response so shutdown can end it. Returns the untrack function. */
  trackStream(close: () => void): () => void {
    this.streams.add(close);
    return () => {
      this.streams.delete(close);
    };
  }

  /** Exposed for tests. */
  openStreams() {
    return this.streams.size;
  }

  /** Notify every connected client of `userId`. Never throws. */
  publish(userId: string, event: Omit<ContentEvent, 'type'>) {
    if (!this.pub) return;
    const payload = JSON.stringify({ u: userId, e: { type: 'content', ...event } });
    this.pub.publish(this.channel, payload).catch((e) => this.logger.debug(`Publish skipped: ${e.message}`));
  }

  /** Listen for `userId`'s events in this process. Returns the unsubscribe function. */
  subscribe(userId: string, listener: Listener): () => void {
    let set = this.listeners.get(userId);
    if (!set) this.listeners.set(userId, (set = new Set()));
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(userId);
    };
  }

  connections(userId: string) {
    return this.listeners.get(userId)?.size ?? 0;
  }

  /** Exposed for tests. */
  dispatch(raw: string) {
    let msg: { u?: string; e?: ContentEvent };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg.u || !msg.e) return;
    for (const listener of this.listeners.get(msg.u) ?? []) {
      try {
        listener(msg.e);
      } catch (e: any) {
        this.logger.warn(`Event listener failed: ${e.message}`);
      }
    }
  }
}
