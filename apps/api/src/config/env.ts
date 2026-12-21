import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  APP_URL: z.string().url().default('http://localhost:8080'),
  BACKEND_URL: z.string().url().optional(),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/classroom_autograde'),
  REDIS_URL: z.string().optional().default(''),
  SESSION_SECRET: z
    .string()
    .min(16)
    .default('dev-session-secret-change-in-production-0000000000'),
  JWT_SECRET: z
    .string()
    .min(16)
    .default('dev-jwt-secret-change-in-production-000000000000'),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'TOKEN_ENCRYPTION_KEY must be 64 hex chars (32 bytes)')
    .default(
      process.env.ENCRYPTION_KEY && /^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY)
        ? process.env.ENCRYPTION_KEY
        : '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    ),
  WORKER_AUTH_SECRET: z.string().min(8).default('dev-worker-auth-secret'),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_CLASSROOM_REDIRECT_URI: z
    .string()
    .default('http://localhost:8080/api/auth/google/classroom/callback'),
  GOOGLE_GMAIL_REDIRECT_URI: z
    .string()
    .default('http://localhost:8080/api/auth/google/gmail/callback'),
  GOOGLE_LOGIN_REDIRECT_URI: z
    .string()
    .default('http://localhost:8080/api/auth/google/login/callback'),
  GCP_PROJECT_ID: z.string().default(''),
  GCP_REGION: z.string().default('us-central1'),
  PUBSUB_TOPIC_CLASSROOM: z.string().default(''),
  PUBSUB_SUBSCRIPTION_CLASSROOM: z.string().default(''),
  PUBSUB_VERIFICATION_TOKEN: z.string().default(''),
  PUBSUB_AUDIENCE: z.string().default(''),
  USE_SECRET_MANAGER: z
    .string()
    .transform((v) => v === 'true')
    .default('false'),
  DEFAULT_POLLING_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(5),
  LOG_LEVEL: z.string().default('info'),
});

export type EnvConfig = z.infer<typeof EnvSchema>;

export const env: EnvConfig = EnvSchema.parse(process.env);
