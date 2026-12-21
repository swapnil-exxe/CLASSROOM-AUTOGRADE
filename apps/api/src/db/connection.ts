import mongoose from 'mongoose';
import { env } from '../config/env';
import { logger } from '../utils/logger';

export async function connectDatabase(uri: string = env.MONGODB_URI): Promise<void> {
  mongoose.set('strictQuery', true);
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await mongoose.connect(uri, {
        maxPoolSize: 20,
        serverSelectionTimeoutMS: 30000,
      });
      logger.info('Connected to MongoDB');
      return;
    } catch (err) {
      logger.warn({ err, attempt, maxAttempts }, 'MongoDB connection attempt failed, retrying...');
      if (attempt === maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
