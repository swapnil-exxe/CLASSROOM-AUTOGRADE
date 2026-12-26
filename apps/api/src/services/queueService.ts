import { Queue, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { GoogleAccountRole } from '@autograde/shared';
import { env } from '../config/env';
import { SystemLogModel } from '../models';
import { logger } from '../utils/logger';

export const SYNC_QUEUE_NAMES = [
  'account-sync',
  'course-sync',
  'student-sync',
  'assignment-sync',
  'submission-sync',
  'quiz-sync',
  'drive-sync',
  'grade-sync',
  'email-dispatch',
  'monthly-report',
  'monthly-email',
] as const;

export type SyncQueueName = (typeof SYNC_QUEUE_NAMES)[number];

export interface SyncJobPayload {
  userId: string;
  accountRole?: GoogleAccountRole;
  trigger: 'LOGIN' | 'CONNECT' | 'SCHEDULED' | 'PUBSUB' | 'MANUAL' | 'RECOVERY';
  resourceId?: string;
}

export class QueueService {
  private connection: IORedis | null = null;
  private queues = new Map<SyncQueueName, Queue<SyncJobPayload>>();
  private workers: Worker<SyncJobPayload>[] = [];
  private inProcessPending = 0;

  isRedisEnabled(): boolean {
    return Boolean(env.REDIS_URL && env.REDIS_URL.trim().length > 0);
  }

  init(handlers: Partial<Record<SyncQueueName, (payload: SyncJobPayload) => Promise<void>>>) {
    if (!this.isRedisEnabled()) {
      logger.info('REDIS_URL not configured — using in-process background queue fallback');
      return;
    }

    try {
      this.connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });

      for (const name of SYNC_QUEUE_NAMES) {
        const q = new Queue<SyncJobPayload>(name, {
          connection: this.connection as never,
          defaultJobOptions: {
            attempts: 5,
            backoff: { type: 'exponential', delay: 4000 },
            removeOnComplete: 100,
            removeOnFail: 200,
          },
        });
        this.queues.set(name, q);

        const handler = handlers[name];
        if (handler) {
          const worker = new Worker<SyncJobPayload>(
            name,
            async (job: Job<SyncJobPayload>) => {
              await handler(job.data);
            },
            { connection: this.connection as never, concurrency: name === 'account-sync' ? 2 : 3 }
          );

          worker.on('failed', async (job, err) => {
            logger.error({ queue: name, jobId: job?.id, err }, 'BullMQ job failed');
            if (job && job.attemptsMade >= (job.opts.attempts ?? 5)) {
              await SystemLogModel.create({
                userId: job.data.userId,
                level: 'ERROR',
                category: 'WORKER',
                message: `Dead-lettered job in ${name}: ${err.message}`,
                details: { queue: name, jobId: job.id, trigger: job.data.trigger },
              }).catch(() => {});
            }
          });

          this.workers.push(worker);
        }
      }

      logger.info({ queues: SYNC_QUEUE_NAMES.length }, 'BullMQ + Redis queues initialized');
      void this.ensureMonthlyReportScheduler();
    } catch (err) {
      logger.error({ err }, 'Failed to initialize BullMQ/Redis; falling back to in-process execution');
      this.connection = null;
      this.queues.clear();
    }
  }

  async enqueue(
    queueName: SyncQueueName,
    payload: SyncJobPayload,
    directFallback: () => Promise<unknown>
  ) {
    const queue = this.queues.get(queueName);
    if (queue) {
      try {
        const bucket = Math.floor(Date.now() / 10000);
        await queue.add(`${queueName}-${payload.userId}`, payload, {
          jobId: `${queueName}-${payload.userId}-${payload.accountRole ?? 'ALL'}-${bucket}`,
        });
        return { queued: true, driver: 'bullmq' as const };
      } catch (err) {
        logger.warn({ err, queueName }, 'Redis enqueue failed, executing via in-process fallback');
      }
    }

    // Non-blocking in-process background execution when Redis is unavailable
    this.inProcessPending++;
    setImmediate(() => {
      directFallback()
        .catch((err) => logger.error({ err, queueName }, 'In-process job failed'))
        .finally(() => {
          this.inProcessPending = Math.max(0, this.inProcessPending - 1);
        });
    });

    return { queued: false, driver: 'in-process' as const };
  }

  async ensureMonthlyReportScheduler() {
    const queue = this.queues.get('monthly-report');
    if (!queue) return;
    try {
      await queue.upsertJobScheduler(
        'monthly-report-ist',
        {
          pattern: '5 0 1 * *',
          tz: 'Asia/Kolkata',
        },
        {
          name: 'monthly-report-tick',
          data: {
            userId: 'ALL',
            trigger: 'SCHEDULED',
          },
        }
      );
      logger.info('BullMQ persistent monthly report scheduler registered (1st of month, Asia/Kolkata)');
    } catch (err) {
      logger.warn({ err }, 'Failed to register BullMQ monthly report scheduler');
    }
  }

  async enqueueSync(payload: SyncJobPayload, directFallback: () => Promise<unknown>) {
    return this.enqueue('account-sync', payload, directFallback);
  }

  async getQueueStats() {
    let pending = this.inProcessPending;
    const perQueue: Record<string, number> = {};

    for (const [name, q] of this.queues.entries()) {
      try {
        const counts = await q.getJobCounts('waiting', 'active', 'delayed');
        const total = (counts.waiting ?? 0) + (counts.active ?? 0) + (counts.delayed ?? 0);
        perQueue[name] = total;
        pending += total;
      } catch {
        perQueue[name] = 0;
      }
    }

    return {
      driver: this.queues.size > 0 ? 'bullmq' : 'in-process',
      pendingJobs: pending,
      perQueue,
    };
  }

  async close() {
    await Promise.all(this.workers.map((w) => w.close()));
    await Promise.all(Array.from(this.queues.values()).map((q) => q.close()));
    await this.connection?.quit();
  }
}

export const queueService = new QueueService();
