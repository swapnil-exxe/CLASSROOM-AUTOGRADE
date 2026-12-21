import { env } from './config/env';
import { connectDatabase } from './db/connection';
import { createApp } from './app';
import { workerService } from './services/workerService';
import { logger } from './utils/logger';

async function bootstrap() {
  await connectDatabase();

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

  const shutdown = () => {
    clearInterval(timer);
    server.close(() => process.exit(0));
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Fatal startup error');
  process.exit(1);
});
