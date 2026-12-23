import { google, drive_v3 } from 'googleapis';
import mongoose from 'mongoose';
import { GoogleAccountRole, GoogleServiceRole } from '@autograde/shared';
import {
  AutomationSettingsModel,
  GoogleConnectionModel,
  SubmissionModel,
  SyncStateModel,
  SystemLogModel,
} from '../models';
import { assignmentGradingService } from './assignmentGradingService';
import { classroomSyncService } from './classroomSyncService';
import { gmailService } from './gmailService';
import { getAuthorizedOAuthClient } from './googleAuthService';
import { queueService, SyncJobPayload } from './queueService';
import { quizAutomationService } from './quizAutomationService';
import { syncEventBus } from './syncEventBus';
import { logger } from '../utils/logger';

const LOCK_TTL_MS = 3 * 60 * 1000; // 3-minute distributed lock per account

export class SyncOrchestrator {
  /**
   * Non-blocking trigger called on login or /auth/me when data is stale.
   */
  async triggerLoginSync(userId: string) {
    return queueService.enqueue(
      'account-sync',
      { userId, trigger: 'LOGIN' },
      () => this.syncAllConnectedAccounts(userId, 'LOGIN')
    );
  }

  /**
   * Triggered immediately when a Google account is connected or reconnected.
   */
  async triggerAccountSync(userId: string, accountRole: GoogleAccountRole) {
    return queueService.enqueue(
      'account-sync',
      { userId, accountRole, trigger: 'CONNECT' },
      () => this.syncSingleAccount(userId, accountRole, 'CONNECT')
    );
  }

  /**
   * Called on server startup to recover any syncs that were interrupted mid-flight.
   */
  async recoverInterruptedSyncs() {
    const stuck = await SyncStateModel.find({ status: 'SYNCING' }).lean();
    for (const s of stuck) {
      await SyncStateModel.updateOne(
        { _id: s._id },
        { $set: { status: 'DELAYED' }, $unset: { lockUntil: 1, currentResource: 1 } }
      );
      await queueService.enqueue(
        'account-sync',
        { userId: String(s.userId), accountRole: s.accountRole, trigger: 'RECOVERY' },
        () => this.syncSingleAccount(String(s.userId), s.accountRole, 'RECOVERY')
      );
    }
    if (stuck.length > 0) {
      logger.info({ count: stuck.length }, 'Recovered interrupted sync states on startup');
    }
  }

  /**
   * Synchronizes all connected Classroom accounts independently.
   * Failure or expiration in one account never blocks other accounts.
   */
  async syncAllConnectedAccounts(
    userId: string,
    trigger: SyncJobPayload['trigger'] = 'SCHEDULED'
  ) {
    const connections = await GoogleConnectionModel.find({
      userId,
      serviceRole: GoogleServiceRole.CLASSROOM,
      isRevoked: false,
    }).lean();

    const roles = [...new Set(connections.map((c) => c.accountRole))];
    const results = [];

    for (const role of roles) {
      const res = await this.syncSingleAccount(userId, role, trigger);
      results.push({ accountRole: role, ...res });
    }

    return results;
  }

  async syncSingleAccount(
    userId: string,
    accountRole: GoogleAccountRole,
    trigger: SyncJobPayload['trigger']
  ) {
    const now = new Date();
    const lockExpiry = new Date(now.getTime() + LOCK_TTL_MS);

    // Atomic distributed lock acquisition to prevent overlapping syncs for the same account
    let locked = null;
    try {
      locked = await SyncStateModel.findOneAndUpdate(
        {
          userId,
          accountRole,
          $or: [
            { lockUntil: { $exists: false } },
            { lockUntil: null },
            { lockUntil: { $lte: now } },
          ],
        },
        {
          $set: {
            status: 'SYNCING',
            currentResource: 'oauth',
            lastSyncStartedAt: now,
            lockUntil: lockExpiry,
          },
          $unset: { lastError: 1 },
        },
        { upsert: true, new: true }
      );
    } catch (err: unknown) {
      const code = (err as { code?: number })?.code;
      if (code === 11000) {
        return { skipped: true, reason: 'Sync already in progress for this account' };
      }
      throw err;
    }

    if (!locked) {
      return { skipped: true, reason: 'Sync already in progress for this account' };
    }

    syncEventBus.emitForUser({
      userId,
      type: 'sync:started',
      accountRole,
      resource: 'oauth',
      status: 'SYNCING',
    });

    try {
      const { client } = await getAuthorizedOAuthClient(
        userId,
        GoogleServiceRole.CLASSROOM,
        accountRole
      );
      const classroom = google.classroom({ version: 'v1', auth: client });

      // 1. Courses, Students, Coursework, Submissions (incremental + full pagination)
      await this.updateProgress(userId, accountRole, 'courses & submissions');
      const syncResult = await classroomSyncService.syncAllForUser(userId, classroom);

      syncEventBus.emitForUser({
        userId,
        type: 'data:updated',
        accountRole,
        resource: 'classroom',
        affectedKeys: ['overview', 'courses', 'assignments', 'students'],
      });

      // 2. Drive incremental changes (if drive.readonly scope is granted)
      await this.updateProgress(userId, accountRole, 'drive files');
      await this.syncDriveIncrementalChanges(userId, accountRole, client);

      const settings = await AutomationSettingsModel.findOne({ userId });

      // 3. Quizzes (Forms + Classroom)
      if (!settings?.isPaused && settings?.quizzesEnabled !== false) {
        await this.updateProgress(userId, accountRole, 'quizzes');
        const forms = google.forms({ version: 'v1', auth: client });
        await quizAutomationService.processQuizzes(userId, forms);
        syncEventBus.emitForUser({
          userId,
          type: 'data:updated',
          accountRole,
          resource: 'quizzes',
          affectedKeys: ['quizzes', 'students', 'overview'],
        });
      }

      // 4. Assignment Auto-Grading & Teacher Gmail Dispatch
      if (settings && !settings.isPaused) {
        if (settings.assignmentsEnabled) {
          await this.updateProgress(userId, accountRole, 'grading');
          await assignmentGradingService.processPendingAssignments(userId, classroom);
          syncEventBus.emitForUser({
            userId,
            type: 'data:updated',
            accountRole,
            resource: 'grading',
            affectedKeys: ['assignments', 'grading-logs', 'students', 'overview'],
          });
        }
        if (settings.emailsEnabled) {
          const gmailConn = await GoogleConnectionModel.findOne({
            userId,
            serviceRole: GoogleServiceRole.GMAIL,
            isRevoked: false,
          });
          if (gmailConn) {
            await this.updateProgress(userId, accountRole, 'emails');
            await gmailService.dispatchPendingEmails(userId);
            await gmailService.retryFailedEmails(userId);
            syncEventBus.emitForUser({
              userId,
              type: 'data:updated',
              accountRole,
              resource: 'emails',
              affectedKeys: ['emails', 'overview'],
            });
          }
        }
      }

      await SyncStateModel.updateOne(
        { userId, accountRole },
        {
          $set: {
            status: 'UP_TO_DATE',
            lastSuccessfulSyncAt: new Date(),
            'stats.processed':
              syncResult.coursesSynced +
              syncResult.courseworkSynced +
              syncResult.submissionsSynced,
          },
          $unset: { currentResource: 1, lastError: 1, lockUntil: 1 },
        }
      );

      if (settings) {
        settings.lastWorkerRunAt = new Date();
        settings.lastWorkerStatus = 'OK';
        settings.lastWorkerError = undefined;
        await settings.save();
      }

      syncEventBus.emitForUser({
        userId,
        type: 'sync:completed',
        accountRole,
        status: 'UP_TO_DATE',
        affectedKeys: ['overview', 'courses', 'assignments', 'quizzes', 'students', 'emails', 'grading-logs', 'sync-status'],
      });

      return { ok: true, trigger, syncResult };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Synchronization failed';
      const isAuthError =
        message.includes('invalid_grant') ||
        message.includes('revoked') ||
        message.includes('No active') ||
        message.includes('insufficient');

      await SyncStateModel.updateOne(
        { userId, accountRole },
        {
          $set: {
            status: isAuthError ? 'CONNECTION_EXPIRED' : 'FAILED',
            lastFailedAt: new Date(),
            lastError: message,
          },
          $unset: { currentResource: 1, lockUntil: 1 },
          $inc: { 'stats.failed': 1 },
        }
      );

      await SystemLogModel.create({
        userId,
        level: 'ERROR',
        category: 'WORKER',
        message: `${accountRole} sync (${trigger}) failed: ${message}`,
      });

      syncEventBus.emitForUser({
        userId,
        type: 'sync:error',
        accountRole,
        status: isAuthError ? 'CONNECTION_EXPIRED' : 'FAILED',
        error: message,
        affectedKeys: ['sync-status', 'overview'],
      });

      return { ok: false, error: message };
    }
  }

  private async updateProgress(
    userId: string,
    accountRole: GoogleAccountRole,
    resource: string
  ) {
    await SyncStateModel.updateOne(
      { userId, accountRole },
      { $set: { currentResource: resource } }
    );
    syncEventBus.emitForUser({
      userId,
      type: 'sync:progress',
      accountRole,
      resource,
      status: 'SYNCING',
    });
  }

  /**
   * Uses Google Drive Changes API (startPageToken) to incrementally refresh metadata
   * for student-submitted Drive files without re-downloading unchanged files.
   */
  private async syncDriveIncrementalChanges(
    userId: string,
    accountRole: GoogleAccountRole,
    authClient: Parameters<typeof google.drive>[0]['auth']
  ) {
    try {
      const drive = google.drive({ version: 'v3', auth: authClient });
      const state = await SyncStateModel.findOne({ userId, accountRole });

      if (!state?.driveStartPageToken) {
        const startRes = await drive.changes.getStartPageToken({ supportsAllDrives: true });
        if (startRes.data.startPageToken) {
          await SyncStateModel.updateOne(
            { userId, accountRole },
            { $set: { driveStartPageToken: startRes.data.startPageToken } }
          );
        }
        return;
      }

      let pageToken: string | undefined = state.driveStartPageToken;
      let newStartToken: string | undefined;

      do {
        const changesRes: { data: drive_v3.Schema$ChangeList } = await drive.changes.list({
          pageToken,
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
          fields: 'nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,webViewLink))',
        });

        for (const ch of changesRes.data.changes ?? []) {
          if (!ch.fileId || ch.removed || !ch.file) continue;
          await SubmissionModel.updateMany(
            { userId, 'attachments.driveFileId': ch.fileId },
            {
              $set: {
                'attachments.$.title': ch.file.name ?? undefined,
                'attachments.$.mimeType': ch.file.mimeType ?? undefined,
                'attachments.$.url': ch.file.webViewLink ?? undefined,
              },
            }
          );
        }

        pageToken = changesRes.data.nextPageToken ?? undefined;
        newStartToken = changesRes.data.newStartPageToken ?? newStartToken;
      } while (pageToken);

      if (newStartToken) {
        await SyncStateModel.updateOne(
          { userId, accountRole },
          { $set: { driveStartPageToken: newStartToken } }
        );
      }
    } catch {
      // Drive scope may not be granted yet on older connections; non-fatal
    }
  }

  async getSyncStatusForUser(userId: mongoose.Types.ObjectId | string) {
    const [states, connections, queueStats] = await Promise.all([
      SyncStateModel.find({ userId }).lean(),
      GoogleConnectionModel.find({ userId })
        .select('accountRole serviceRole googleAccountEmail health lastError')
        .lean(),
      queueService.getQueueStats(),
    ]);

    return {
      accounts: states,
      connections,
      queue: queueStats,
    };
  }
}

export const syncOrchestrator = new SyncOrchestrator();
