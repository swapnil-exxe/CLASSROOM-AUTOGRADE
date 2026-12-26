import { env } from './config/env';
import { connectDatabase } from './db/connection';
import { createApp } from './app';
import { queueService } from './services/queueService';
import { syncOrchestrator } from './services/syncOrchestrator';
import { workerService } from './services/workerService';
import { monthlyEmailService } from './services/monthlyEmailService';
import {
  recoverMissedMonthlyReports,
  runMonthlyReportsForAllUsers,
} from './services/monthlyReportScheduler';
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
    'monthly-report': async (payload) => {
      if (payload.userId === 'ALL') {
        await runMonthlyReportsForAllUsers();
      } else {
        await monthlyEmailService.runAutomatedMonthlyWorkflowForUser(payload.userId);
      }
    },
    'monthly-email': async (payload) => {
      if (payload.resourceId) {
        await monthlyEmailService.dispatchMonthlyEmailsForPeriod(payload.userId, payload.resourceId);
      }
    },
  });

  await syncOrchestrator.recoverInterruptedSyncs();
  await recoverMissedMonthlyReports();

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

  // Hourly check in Asia/Kolkata for the 1st-of-month fallback when Redis is unavailable
  const monthlyTimer = setInterval(() => {
    recoverMissedMonthlyReports().catch((err) => {
      logger.error({ err }, 'Monthly report fallback check failed');
    });
  }, 60 * 60 * 1000);

  const shutdown = async () => {
    clearInterval(timer);
    clearInterval(monthlyTimer);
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
