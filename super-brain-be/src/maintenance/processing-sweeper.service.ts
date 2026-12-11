import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { Content } from '../content/schemas/content.schema';
import { QueueService } from '../queue/queue.service';
import { env } from '../config/env';
import { EventsService } from '../events/events.service';

/** An item untouched this long while "processing" is considered stalled. */
export const STALE_AFTER_MS = 15 * 60_000;
const SWEEP_EVERY_MS = 5 * 60_000;
const BATCH = 500;
export const STALLED_MESSAGE = 'Processing stopped unexpectedly. Try again.';

/**
 * Items can get stuck in "processing" forever if a worker crashes mid-job,
 * Redis loses a job, or the final status write fails. Clients poll such items
 * indefinitely. This sweeper marks them failed (so the UI offers Retry), but
 * only when the queue confirms nothing is still pending for them.
 */
@Injectable()
export class ProcessingSweeperService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ProcessingSweeperService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @InjectModel(Content.name) private readonly content: Model<Content>,
    private readonly queue: QueueService,
    private readonly events: EventsService,
  ) {}

  onApplicationBootstrap() {
    if (env().NODE_ENV === 'test') return;
    const tick = () => void this.sweep().catch((e: Error) => this.logger.warn(`Sweep skipped: ${e.message}`));
    setTimeout(tick, 30_000).unref();
    this.timer = setInterval(tick, SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Returns how many items were marked failed. */
  async sweep(now = Date.now()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const cutoff = new Date(now - STALE_AFTER_MS);
      const stale = await this.content
        .find({ status: 'processing', updatedAt: { $lt: cutoff } })
        .select('_id userId')
        .limit(BATCH)
        .lean()
        .exec();
      if (stale.length === 0) return 0;

      // Throws when Redis is down: better to skip a sweep than fail healthy items.
      const pending = await this.queue.pendingContentIds();
      const stuckDocs = stale.filter((d) => !pending.has(d._id.toString()));
      const stuck = stuckDocs.map((d) => d._id);
      if (stuck.length === 0) return 0;

      // Re-check status and age in the write so a concurrent reprocess wins.
      const res = await this.content
        .updateMany(
          { _id: { $in: stuck }, status: 'processing', updatedAt: { $lt: cutoff } },
          { $set: { status: 'failed', error: STALLED_MESSAGE } },
        )
        .exec();
      if (res.modifiedCount > 0) {
        this.logger.warn(`Marked ${res.modifiedCount} stalled item(s) as failed`);
        for (const d of stuckDocs) this.events.publish(String(d.userId), { id: d._id.toString(), status: 'failed' });
      }
      return res.modifiedCount;
    } finally {
      this.running = false;
    }
  }
}
