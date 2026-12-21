import mongoose from 'mongoose';
import { GoogleServiceRole } from '@autograde/shared';
import { AutomationSettingsModel, GoogleConnectionModel, SystemLogModel } from '../models';
import { classroomSyncService } from './classroomSyncService';
import { assignmentGradingService } from './assignmentGradingService';
import { quizAutomationService } from './quizAutomationService';
import { gmailService } from './gmailService';
import { logger } from '../utils/logger';

export class WorkerService {
  private runningUsers = new Set<string>();

  async runReconciliationForUser(userId: mongoose.Types.ObjectId | string) {
    const uid = String(userId);
    if (this.runningUsers.has(uid)) {
      return { skipped: true, reason: 'Sync already in progress for this user' };
    }

    this.runningUsers.add(uid);
    const settings = await AutomationSettingsModel.findOneAndUpdate(
      { userId },
      { $setOnInsert: { userId } },
      { upsert: true, new: true }
    );

    try {
      const syncResult = await classroomSyncService.syncAllForUser(userId);

      let gradingResult = { processed: 0, gradedAndReturned: 0, skipped: 0, unsupported: 0, failed: 0 };
      let quizResult = { processed: 0, scoresFetched: 0, skippedUngraded: 0, skippedAmbiguous: 0, failed: 0 };
      let emailResult = { sent: 0, failed: 0, skipped: 0 };
      let retriedEmails = 0;

      if (!settings.isPaused) {
        if (settings.assignmentsEnabled) {
          gradingResult = await assignmentGradingService.processPendingAssignments(userId);
        }
        if (settings.quizzesEnabled) {
          quizResult = await quizAutomationService.processQuizzes(userId);
        }
        if (settings.emailsEnabled) {
          const gmailConn = await GoogleConnectionModel.findOne({
            userId,
            serviceRole: GoogleServiceRole.GMAIL,
            isRevoked: false,
          });
          if (gmailConn) {
            emailResult = await gmailService.dispatchPendingEmails(userId);
            retriedEmails = await gmailService.retryFailedEmails(userId);
          }
        }
      }

      settings.lastWorkerRunAt = new Date();
      settings.lastWorkerStatus = 'OK';
      settings.lastWorkerError = undefined;
      await settings.save();

      return {
        skipped: false,
        syncResult,
        gradingResult,
        quizResult,
        emailResult,
        retriedEmails,
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Worker reconciliation failed';
      settings.lastWorkerRunAt = new Date();
      settings.lastWorkerStatus = 'ERROR';
      settings.lastWorkerError = message;
      await settings.save();

      await SystemLogModel.create({
        userId,
        level: 'ERROR',
        category: 'WORKER',
        message: `Background worker failed: ${message}`,
      });

      logger.error({ err, userId: uid }, 'Worker reconciliation failed');
      throw err;
    } finally {
      this.runningUsers.delete(uid);
    }
  }

  async runReconciliationForAllUsers() {
    const connections = await GoogleConnectionModel.find({
      serviceRole: GoogleServiceRole.CLASSROOM,
      isRevoked: false,
    }).lean();

    const results = [];
    for (const conn of connections) {
      try {
        const res = await this.runReconciliationForUser(conn.userId);
        results.push({ userId: String(conn.userId), ok: true, res });
      } catch (err: unknown) {
        results.push({
          userId: String(conn.userId),
          ok: false,
          error: err instanceof Error ? err.message : 'Error',
        });
      }
    }
    return results;
  }
}

export const workerService = new WorkerService();
