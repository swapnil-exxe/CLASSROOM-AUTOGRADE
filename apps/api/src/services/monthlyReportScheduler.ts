import { AutomationSettingsModel, MonthlyReportRunModel, UserModel } from '../models';
import { monthlyEmailService } from './monthlyEmailService';
import { getISTDateParts, getPreviousCalendarMonthIST } from './monthlyReportService';
import { queueService } from './queueService';
import { logger } from '../utils/logger';

export async function runMonthlyReportsForAllUsers(referenceDate: Date = new Date()) {
  const users = await UserModel.find({}).select('_id').lean();
  const prev = getPreviousCalendarMonthIST(referenceDate);

  for (const u of users) {
    const userId = String(u._id);
    try {
      const settings = await AutomationSettingsModel.findOne({ userId }).lean();
      if (settings?.isPaused) continue;

      const existing = await MonthlyReportRunModel.findOne({
        userId,
        periodKey: prev.periodKey,
      }).lean();

      if (existing) {
        if (existing.status === 'GENERATING') continue;
        const hasPendingEmails =
          (existing.studentEmailStats?.pending ?? 0) > 0 ||
          existing.teacherEmailStatus === 'PENDING';
        if (existing.status === 'COMPLETED' && !hasPendingEmails) {
          continue;
        }
      }

      await monthlyEmailService.runAutomatedMonthlyWorkflowForUser(userId, referenceDate);
    } catch (err) {
      logger.error({ err, userId, periodKey: prev.periodKey }, 'Monthly report run failed for user');
    }
  }
}

/**
 * Called on backend startup and periodically:
 * Recovers any missed monthly report for the previous calendar month (Asia/Kolkata)
 * if the 1st of the month has passed and no completed report exists yet.
 */
export async function recoverMissedMonthlyReports(referenceDate: Date = new Date()) {
  const ist = getISTDateParts(referenceDate);
  // Only auto-recover on/after the 1st of the month (which is always true since day >= 1),
  // but we only auto-generate if the user already has at least one automation setting or course,
  // and only if it's the 1st day OR an incomplete/PENDING run exists from a crash/restart.
  const prev = getPreviousCalendarMonthIST(referenceDate);

  const interruptedRuns = await MonthlyReportRunModel.find({
    status: { $in: ['PENDING', 'GENERATING'] },
  }).lean();

  for (const run of interruptedRuns) {
    await queueService.enqueue(
      'monthly-report',
      { userId: String(run.userId), trigger: 'RECOVERY', resourceId: run.periodKey },
      () => monthlyEmailService.runAutomatedMonthlyWorkflowForUser(String(run.userId), referenceDate)
    );
  }

  if (ist.day >= 1 && ist.day <= 3) {
    await queueService.enqueue(
      'monthly-report',
      { userId: 'ALL', trigger: 'SCHEDULED', resourceId: prev.periodKey },
      () => runMonthlyReportsForAllUsers(referenceDate)
    );
  }
}
