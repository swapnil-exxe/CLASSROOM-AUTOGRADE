import { Router, Request, Response } from 'express';
import { requireWorkerAuth } from '../middleware/auth';
import { pubsubService } from '../services/pubsubService';
import { workerService } from '../services/workerService';

const router = Router();

router.post('/reconcile', requireWorkerAuth, async (_req: Request, res: Response) => {
  const results = await workerService.runReconciliationForAllUsers();
  res.json({ success: true, processedUsers: results.length, results });
});

router.post('/renew-registrations', requireWorkerAuth, async (_req: Request, res: Response) => {
  const renewed = await pubsubService.renewExpiringRegistrations();
  res.json({ success: true, renewed });
});

export default router;
