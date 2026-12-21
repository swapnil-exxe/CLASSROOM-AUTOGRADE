import { Queue, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env';
import { logger } from '../utils/logger';

export interface SyncJobPayload {
  userId: string;
  trigger: 'SCHEDULED' | 'PUBSUB' | 'MANUAL';
}

export class QueueService {
  private connection: IORedis | null = null;
  private syncQueue: Queue<SyncJobPayload> | null = null;
  private syncWorker: Worker<SyncJobPayload> | null = null;

  isRedisEnabled(): boolean {
    return Boolean(env.REDIS_URL && env.REDIS_URL.trim().length > 0);
  }

  init(onSyncJob: (payload: SyncJobPayload) => Promise<void>) {
    if (!this.isRedisEnabled()) {
      logger.info('REDIS_URL not configured — using in-process background worker fallback');
      return;
    }

    try {
      this.connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
      this.syncQueue = new Queue<SyncJobPayload>('classroom-sync', {
        connection: this.connection as never,
        defaultJobOptions: {
          attempts: 5,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: 100,
          removeOnFail: 200,
        },
      });

      this.syncWorker = new Worker<SyncJobPayload>(
        'classroom-sync',
        async (job: Job<SyncJobPayload>) => {
          await onSyncJob(job.data);
        },
        { connection: this.connection as never, concurrency: 3 }
      );

      this.syncWorker.on('failed', (job, err) => {
        logger.error({ jobId: job?.id, err }, 'BullMQ sync job failed');
      });

      logger.info('BullMQ + Redis queues initialized');
    } catch (err) {
      logger.error({ err }, 'Failed to initialize BullMQ/Redis; falling back to in-process execution');
      this.connection = null;
      this.syncQueue = null;
    }
  }

  async enqueueSync(payload: SyncJobPayload, directFallback: () => Promise<unknown>) {
    if (this.syncQueue) {
      await this.syncQueue.add(`sync-${payload.userId}`, payload, {
        jobId: `sync-${payload.userId}-${Math.floor(Date.now() / 10000)}`,
      });
      return { queued: true, driver: 'bullmq' };
    }
    const result = await directFallback();
    return { queued: false, driver: 'in-process', result };
  }

  async close() {
    await this.syncWorker?.close();
    await this.syncQueue?.close();
    await this.connection?.quit();
  }
}

export const queueService = new QueueService();
