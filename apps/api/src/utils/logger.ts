import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      '*.accessToken',
      '*.refreshToken',
      '*.encryptedRefreshToken',
      '*.clientSecret',
      '*.client_secret',
      '*.password',
      'accessToken',
      'refreshToken',
      'encryptedRefreshToken',
    ],
    censor: '[REDACTED]',
  },
  formatters: {
    level(label) {
      return { level: label };
    },
  },
});
