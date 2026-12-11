import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { INGEST_QUEUE, IngestJob } from './queue.constants';

@Injectable()
export class QueueService {
  constructor(@InjectQueue(INGEST_QUEUE) private readonly queue: Queue<IngestJob>) {}

  async enqueueIngest(contentId: string, opts: { reembedOnly?: boolean } = {}) {
    await this.queue.add(
      opts.reembedOnly ? 'reembed' : 'ingest',
      { contentId, reembedOnly: opts.reembedOnly },
      {
        // Unique id per enqueue; the worker is idempotent so retries are safe.
        jobId: `${opts.reembedOnly ? 'reembed' : 'ingest'}-${contentId}-${Date.now()}`,
        attempts: 3,
        // ~10s then ~20s. Jitter spreads retries so a burst of failures (a site
        // or model hiccup) doesn't come back as a synchronized burst.
        backoff: { type: 'exponential', delay: 10_000, jitter: 0.5 },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    );
  }

  async ping(): Promise<boolean> {
    try {
      const client = await this.queue.client;
      return (await client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  /**
   * Content ids that still have a job queued, running or scheduled for retry.
   * Throws if Redis is unreachable, so callers never mistake "can't tell" for "none".
   */
  async pendingContentIds(): Promise<Set<string>> {
    const jobs = await this.queue.getJobs(['waiting', 'active', 'delayed', 'prioritized', 'paused', 'waiting-children'], 0, -1);
    return new Set(jobs.filter(Boolean).map((j) => j.data.contentId));
  }

  async counts() {
    return this.queue.getJobCounts('waiting', 'active', 'failed', 'delayed');
  }
}
