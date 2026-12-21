import { SecretManagerServiceClient } from '@google-cloud/secret-manager';
import { logger } from '../utils/logger';
import { env } from './env';

let client: SecretManagerServiceClient | null = null;

function getClient(): SecretManagerServiceClient {
  if (!client) {
    client = new SecretManagerServiceClient();
  }
  return client;
}

/**
 * Fetches a secret from Google Secret Manager when USE_SECRET_MANAGER=true,
 * otherwise falls back to process.env.
 */
export async function getSecretValue(secretName: string, envFallbackKey?: string): Promise<string> {
  if (!env.USE_SECRET_MANAGER || !env.GCP_PROJECT_ID) {
    return (envFallbackKey ? process.env[envFallbackKey] : process.env[secretName]) ?? '';
  }

  try {
    const sm = getClient();
    const name = `projects/${env.GCP_PROJECT_ID}/secrets/${secretName}/versions/latest`;
    const [version] = await sm.accessSecretVersion({ name });
    const payload = version.payload?.data?.toString();
    if (!payload) {
      throw new Error(`Empty secret payload for ${secretName}`);
    }
    return payload;
  } catch (err) {
    logger.warn({ err, secretName }, 'Failed to read secret from Secret Manager, using env fallback');
    return (envFallbackKey ? process.env[envFallbackKey] : process.env[secretName]) ?? '';
  }
}
