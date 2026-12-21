import { Router, Request, Response } from 'express';
import { env } from '../config/env';
import { pubsubService, PubSubPushEnvelope } from '../services/pubsubService';
import { workerService } from '../services/workerService';
import { logger } from '../utils/logger';

const router = Router();

/**
 * Google Cloud Pub/Sub Push Endpoint for Classroom notifications.
 */
router.post('/pubsub/classroom', async (req: Request, res: Response) => {
  if (env.PUBSUB_VERIFICATION_TOKEN) {
    const token = req.query.token;
    if (token !== env.PUBSUB_VERIFICATION_TOKEN) {
      res.status(403).json({ error: 'Invalid Pub/Sub verification token' });
      return;
    }
  }

  const envelope = req.body as PubSubPushEnvelope;
  if (!envelope?.message) {
    res.status(400).json({ error: 'Missing Pub/Sub message envelope' });
    return;
  }

  try {
    const result = await pubsubService.ingestPushNotification(envelope, async (userIds) => {
      for (const uid of userIds) {
        await workerService.runReconciliationForUser(uid);
      }
    });

    res.status(200).json(result);
  } catch (err) {
    logger.error({ err }, 'Pub/Sub webhook handling error');
    res.status(500).json({ error: 'Internal notification processing error' });
  }
});

export default router;
