import { env } from './config/env';
import { connectDatabase } from './db/connection';
import { createApp } from './app';
import { queueService } from './services/queueService';
import { syncOrchestrator } from './services/syncOrchestrator';
import { workerService } from './services/workerService';
import { logger } from './utils/logger';

async function bootstrap() {
  await connectDatabase();

  queueService.init({
    'account-sync': async (payload) => {
      if (payload.accountRole) {
        await syncOrchestrator.syncSingleAccount(payload.userId, payload.accountRole, payload.trigger);
      } else {
        await syncOrchestrator.syncAllConnectedAccounts(payload.userId, payload.trigger);
      }
    },
    'course-sync': async (payload) => {
      await syncOrchestrator.syncAllConnectedAccounts(payload.userId, payload.trigger);
    },
    'quiz-sync': async (payload) => {
      await syncOrchestrator.syncAllConnectedAccounts(payload.userId, payload.trigger);
    },
    'grade-sync': async (payload) => {
      await workerService.runReconciliationForUser(payload.userId);
    },
  });

  await syncOrchestrator.recoverInterruptedSyncs();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Classroom AutoGrade API listening');
  });

  // Fallback periodic reconciliation loop (in addition to Cloud Scheduler & Pub/Sub)
  const intervalMs = env.DEFAULT_POLLING_INTERVAL_MINUTES * 60 * 1000;
  const timer = setInterval(() => {
    workerService.runReconciliationForAllUsers().catch((err) => {
      logger.error({ err }, 'Scheduled reconciliation tick failed');
    });
  }, intervalMs);

  const shutdown = async () => {
    clearInterval(timer);
    await queueService.close();
    server.close(() => process.exit(0));
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Fatal startup error');
  process.exit(1);
});
