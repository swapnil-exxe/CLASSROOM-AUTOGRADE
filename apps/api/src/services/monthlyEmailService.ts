import { google, gmail_v1 } from 'googleapis';
import mongoose from 'mongoose';
import { GoogleServiceRole } from '@autograde/shared';
import {
  AutomationSettingsModel,
  IMonthlyReportRun,
  IStudentMonthlyReport,
  MonthlyReportRunModel,
  StudentMonthlyReportModel,
  SystemLogModel,
  UserModel,
} from '../models';
import { getAuthorizedOAuthClient } from './googleAuthService';
import { buildResponsiveHtmlEmail, encodeMimeEmail } from './gmailService';
import { getPreviousCalendarMonthIST, monthlyReportService } from './monthlyReportService';
import { logger } from '../utils/logger';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email: string | undefined | null): email is string {
  return Boolean(email && EMAIL_REGEX.test(email.trim()));
}

export function buildStudentMonthlyEmailContent(
  report: IStudentMonthlyReport,
  teacherName: string
): { subject: string; textBody: string } {
  const subject = `Your Monthly Academic Performance Report — ${report.periodLabel}`;

  const lines: string[] = [
    `Hello ${report.studentName},`,
    '',
    `Here is your academic performance summary for ${report.periodLabel}.`,
    `Course(s): ${report.courseNames.join(', ') || 'Enrolled Course'}`,
    '',
    'Assignment Performance:',
    `- Assigned: ${report.assignments.totalAssigned}`,
    `- Submitted / Completed: ${report.assignments.submitted}`,
    `- Graded: ${report.assignments.graded}`,
    `- Missing: ${report.assignments.missing}`,
    `- Completion rate: ${report.assignments.completionPercentage}%`,
  ];

  if (report.assignments.totalPossibleMarks > 0) {
    lines.push(
      `- Assignment marks (graded): ${report.assignments.totalObtainedMarks}/${report.assignments.totalPossibleMarks}`
    );
  }

  if (report.assignments.items.length > 0) {
    lines.push('');
    lines.push('Assignment Details:');
    for (const a of report.assignments.items.slice(0, 15)) {
      const score =
        a.obtainedMarks !== undefined ? ` (${a.obtainedMarks}/${a.maxMarks})` : '';
      lines.push(`• ${a.title}: ${a.status.replace(/_/g, ' ')}${score}`);
    }
    if (report.assignments.items.length > 15) {
      lines.push(`• ...and ${report.assignments.items.length - 15} more assignment(s)`);
    }
  }

  lines.push('');
  lines.push('Quiz Performance:');
  lines.push(`- Quizzes conducted: ${report.quizzes.totalConducted}`);
  lines.push(`- Attempted: ${report.quizzes.attempted}`);
  lines.push(
    `- Average score: ${
      report.quizzes.averagePercentage !== null ? `${report.quizzes.averagePercentage}%` : 'Not yet graded'
    }`
  );
  if (report.quizzes.totalPossibleMarks > 0) {
    lines.push(
      `- Total quiz marks: ${report.quizzes.totalObtainedMarks}/${report.quizzes.totalPossibleMarks}`
    );
  }

  const gradedQuizzes = report.quizzes.items.filter((q) => q.obtainedMarks !== undefined);
  if (gradedQuizzes.length > 0) {
    for (const q of gradedQuizzes.slice(0, 15)) {
      lines.push(`• ${q.title}: ${q.obtainedMarks}/${q.maxMarks} (${q.percentage}%)`);
    }
  }

  lines.push('');
  lines.push('Progress & Comparison:');
  if (report.previousMonthComparison.available) {
    const compDelta = report.previousMonthComparison.assignmentCompletionDelta;
    const quizDelta = report.previousMonthComparison.quizAverageDelta;
    lines.push(
      `- vs ${report.previousMonthComparison.previousPeriodKey}: Assignment completion ${
        (compDelta ?? 0) >= 0 ? '+' : ''
      }${compDelta ?? 0}%${
        quizDelta !== undefined ? `, Quiz avg ${quizDelta >= 0 ? '+' : ''}${quizDelta}%` : ''
      }`
    );
  } else {
    lines.push('- Previous month comparison: Not available yet');
  }
  lines.push(
    `- Year-to-date: ${report.yearToDate.assignmentsCompleted}/${report.yearToDate.assignmentsAssigned} assignments (${report.yearToDate.assignmentCompletionPercentage}%)${
      report.yearToDate.quizAveragePercentage !== null
        ? `, Quiz average ${report.yearToDate.quizAveragePercentage}%`
        : ''
    }`
  );

  lines.push('');
  lines.push('Your Progress:');
  lines.push(report.summaryText);
  lines.push('');
  lines.push('Regards,');
  lines.push(teacherName || 'Academic Team');

  return { subject, textBody: lines.join('\n') };
}

export function buildTeacherMonthlyEmailContent(
  run: IMonthlyReportRun,
  teacherName: string
): { subject: string; textBody: string } {
  const snap = run.overallSnapshot;
  const subject = `Monthly Teacher Academic Summary — ${run.periodLabel}`;

  if (!snap) {
    return {
      subject,
      textBody: `Hello ${teacherName},\n\nThe monthly report for ${run.periodLabel} has been generated, but no academic records were found for this period.\n\nRegards,\nClassroom AutoGrade`,
    };
  }

  const lines: string[] = [
    `Hello ${teacherName},`,
    '',
    `Here is the overall class performance summary for ${run.periodLabel} (${run.timezone}).`,
    '',
    'Class Overview:',
    `- Total Enrolled Students: ${snap.totalStudents}`,
    `- Assignments Assigned: ${snap.totalAssignments}`,
    `- Total Submissions: ${snap.totalSubmissions}`,
    `- Completed / Graded: ${snap.completedAssignments}`,
    `- Missing Assignments: ${snap.missingAssignments}`,
    `- Submitted (Awaiting Grade): ${snap.ungradedAssignments}`,
    `- Overall Assignment Completion: ${snap.assignmentCompletionPercentage}%`,
    `- Quizzes Conducted: ${snap.totalQuizzes} | Quiz Attempts: ${snap.quizAttempts}`,
    `- Average Quiz Score: ${
      snap.averageQuizPercentage !== null ? `${snap.averageQuizPercentage}%` : 'N/A'
    }`,
    '',
    'Progress & Trends:',
    snap.previousMonthComparison.available
      ? `- Previous Month (${snap.previousMonthComparison.previousPeriodKey}): Completion ${
          (snap.previousMonthComparison.assignmentCompletionDelta ?? 0) >= 0 ? '+' : ''
        }${snap.previousMonthComparison.assignmentCompletionDelta ?? 0}%`
      : '- Previous Month Comparison: Unavailable',
    `- Year-to-Date (${snap.yearToDate.monthsIncluded} mo): Completion ${
      snap.yearToDate.assignmentCompletionPercentage
    }% | Avg Quiz ${
      snap.yearToDate.averageQuizPercentage !== null
        ? `${snap.yearToDate.averageQuizPercentage}%`
        : 'N/A'
    }`,
    '',
    `Students Improved (${snap.studentsImproved.length}): ${
      snap.studentsImproved.slice(0, 10).map((s) => s.studentName).join(', ') || 'None'
    }`,
    `Students Declined (${snap.studentsDeclined.length}): ${
      snap.studentsDeclined.slice(0, 10).map((s) => s.studentName).join(', ') || 'None'
    }`,
    `Students Requiring Attention (${snap.studentsNeedingAttention.length}):`,
  ];

  for (const st of snap.studentsNeedingAttention.slice(0, 15)) {
    lines.push(`• ${st.studentName} (${st.studentEmail ?? 'No email'}) — ${st.reason}`);
  }
  if (snap.studentsNeedingAttention.length === 0) {
    lines.push('• None — all students are on track.');
  }

  lines.push('');
  lines.push('Log in to the Classroom AutoGrade Monthly Reports dashboard to download PDFs or export CSVs.');
  lines.push('');
  lines.push('Regards,');
  lines.push('Classroom AutoGrade');

  return { subject, textBody: lines.join('\n') };
}

export class MonthlyEmailService {
  private async getGmailClient(
    userId: mongoose.Types.ObjectId | string,
    gmailOverride?: gmail_v1.Gmail,
    senderOverride?: string
  ): Promise<{ gmail: gmail_v1.Gmail; senderEmail: string }> {
    if (gmailOverride && senderOverride) {
      return { gmail: gmailOverride, senderEmail: senderOverride };
    }
    const { client, connection } = await getAuthorizedOAuthClient(userId, GoogleServiceRole.GMAIL);
    return {
      gmail: google.gmail({ version: 'v1', auth: client }),
      senderEmail: connection.googleAccountEmail,
    };
  }

  async sendStudentMonthlyEmail(
    report: IStudentMonthlyReport,
    options: {
      gmail?: gmail_v1.Gmail;
      senderEmail?: string;
      teacherName?: string;
      forceResend?: boolean;
    } = {}
  ): Promise<'SENT' | 'SKIPPED' | 'FAILED'> {
    if (report.emailStatus === 'SENT' && !options.forceResend) {
      return 'SKIPPED';
    }

    if (!isValidEmail(report.studentEmail)) {
      report.emailStatus = 'SKIPPED';
      report.emailError = 'Invalid or missing student email address';
      await report.save();
      return 'SKIPPED';
    }

    const user = await UserModel.findById(report.userId).lean();
    const teacherName = options.teacherName ?? user?.name ?? 'Academic Team';
    const { gmail, senderEmail } = await this.getGmailClient(
      report.userId,
      options.gmail,
      options.senderEmail
    );

    const { subject, textBody } = buildStudentMonthlyEmailContent(report, teacherName);
    const htmlBody = buildResponsiveHtmlEmail(subject, textBody);
    const raw = encodeMimeEmail({
      from: senderEmail,
      to: report.studentEmail.trim(),
      subject,
      textBody,
      htmlBody,
    });

    report.emailAttempts = (report.emailAttempts ?? 0) + 1;
    report.emailLastAttemptAt = new Date();

    try {
      const res = await gmail.users.messages.send({
        userId: 'me',
        requestBody: { raw },
      });

      if (!res.data.id) {
        throw new Error('Gmail API did not return a message ID');
      }

      report.emailStatus = 'SENT';
      report.gmailMessageId = res.data.id;
      report.emailSentAt = new Date();
      report.emailError = undefined;
      await report.save();
      return 'SENT';
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gmail send failed';
      report.emailStatus = 'FAILED';
      report.emailError = msg;
      await report.save();
      logger.error(
        { err, studentKey: report.studentKey, periodKey: report.periodKey },
        'Failed to send monthly student email'
      );
      return 'FAILED';
    }
  }

  async sendTeacherSummaryEmail(
    run: IMonthlyReportRun,
    options: {
      gmail?: gmail_v1.Gmail;
      senderEmail?: string;
      teacherName?: string;
      forceResend?: boolean;
    } = {}
  ): Promise<'SENT' | 'SKIPPED' | 'FAILED'> {
    if (run.teacherEmailStatus === 'SENT' && !options.forceResend) {
      return 'SKIPPED';
    }

    const [settings, user] = await Promise.all([
      AutomationSettingsModel.findOne({ userId: run.userId }).lean(),
      UserModel.findById(run.userId).lean(),
    ]);

    const { gmail, senderEmail } = await this.getGmailClient(
      run.userId,
      options.gmail,
      options.senderEmail
    );

    const configuredRecipients = (settings?.monthlyTeacherRecipients ?? []).filter(isValidEmail);
    const recipients =
      configuredRecipients.length > 0
        ? configuredRecipients
        : isValidEmail(user?.email)
        ? [user!.email]
        : [senderEmail];

    const teacherName = options.teacherName ?? user?.name ?? 'Teacher';
    const { subject, textBody } = buildTeacherMonthlyEmailContent(run, teacherName);
    const htmlBody = buildResponsiveHtmlEmail(subject, textBody);

    run.teacherEmailRecipients = recipients;

    try {
      let lastMessageId: string | undefined;
      for (const to of recipients) {
        const raw = encodeMimeEmail({
          from: senderEmail,
          to: to.trim(),
          subject,
          textBody,
          htmlBody,
        });
        const res = await gmail.users.messages.send({
          userId: 'me',
          requestBody: { raw },
        });
        lastMessageId = res.data.id ?? undefined;
      }

      run.teacherEmailStatus = 'SENT';
      run.teacherEmailMessageId = lastMessageId;
      run.teacherEmailSentAt = new Date();
      run.teacherEmailError = undefined;
      await run.save();
      return 'SENT';
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Teacher summary email failed';
      run.teacherEmailStatus = 'FAILED';
      run.teacherEmailError = msg;
      await run.save();
      logger.error({ err, periodKey: run.periodKey }, 'Failed to send teacher monthly summary');
      return 'FAILED';
    }
  }

  async refreshRunEmailStats(userId: mongoose.Types.ObjectId | string, periodKey: string) {
    const reports = await StudentMonthlyReportModel.find({ userId, periodKey }).lean();
    const stats = {
      total: reports.length,
      sent: reports.filter((r) => r.emailStatus === 'SENT').length,
      failed: reports.filter((r) => r.emailStatus === 'FAILED').length,
      pending: reports.filter((r) => r.emailStatus === 'PENDING').length,
      skipped: reports.filter((r) => r.emailStatus === 'SKIPPED').length,
    };

    const run = await MonthlyReportRunModel.findOne({ userId, periodKey });
    if (run) {
      run.studentEmailStats = stats;
      if (run.overallSnapshot?.studentSummaries) {
        const statusMap = new Map(reports.map((r) => [r.studentKey, r.emailStatus]));
        run.overallSnapshot.studentSummaries = run.overallSnapshot.studentSummaries.map((s) => ({
          ...s,
          emailStatus: statusMap.get(s.studentKey) ?? s.emailStatus,
        }));
        run.markModified('overallSnapshot');
      }
      if (stats.failed > 0 || run.teacherEmailStatus === 'FAILED') {
        run.status = 'PARTIAL_FAILURE';
      } else if (run.status === 'PARTIAL_FAILURE') {
        run.status = 'COMPLETED';
      }
      await run.save();
    }
    return stats;
  }

  /**
   * Dispatches all pending monthly emails (individual student emails + teacher summary) in batches.
   */
  async dispatchMonthlyEmailsForPeriod(
    userId: mongoose.Types.ObjectId | string,
    periodKey: string,
    options: {
      onlyFailedStudents?: boolean;
      gmailOverride?: gmail_v1.Gmail;
      senderEmailOverride?: string;
    } = {}
  ) {
    const settings = await AutomationSettingsModel.findOne({ userId });
    const run = await MonthlyReportRunModel.findOne({ userId, periodKey });
    if (!run) {
      throw new Error(`Monthly report run not found for ${periodKey}`);
    }

    const studentEmailsActive = settings?.monthlyStudentEmailsEnabled !== false;
    const teacherEmailsActive =
      !options.onlyFailedStudents && settings?.monthlyTeacherEmailsEnabled !== false;

    if (!studentEmailsActive && !teacherEmailsActive) {
      const stats = await this.refreshRunEmailStats(userId, periodKey);
      return {
        studentSent: 0,
        studentFailed: 0,
        studentSkipped: 0,
        teacherOutcome: 'SKIPPED' as const,
        stats,
      };
    }

    const { gmail, senderEmail } = await this.getGmailClient(
      userId,
      options.gmailOverride,
      options.senderEmailOverride
    );
    const user = await UserModel.findById(userId).lean();
    const teacherName = user?.name ?? 'Academic Team';

    let studentSent = 0;
    let studentFailed = 0;
    let studentSkipped = 0;

    if (settings?.monthlyStudentEmailsEnabled !== false) {
      const statusFilter = options.onlyFailedStudents ? ['FAILED'] : ['PENDING'];
      const reports = await StudentMonthlyReportModel.find({
        userId,
        periodKey,
        emailStatus: { $in: statusFilter },
      });

      const batchSize = 10;
      for (let i = 0; i < reports.length; i += batchSize) {
        const batch = reports.slice(i, i + batchSize);
        for (const r of batch) {
          const outcome = await this.sendStudentMonthlyEmail(r, {
            gmail,
            senderEmail,
            teacherName,
            forceResend: Boolean(options.onlyFailedStudents),
          });
          if (outcome === 'SENT') studentSent++;
          else if (outcome === 'FAILED') studentFailed++;
          else studentSkipped++;
        }
      }
    }

    let teacherOutcome: 'SENT' | 'SKIPPED' | 'FAILED' = 'SKIPPED';
    if (!options.onlyFailedStudents && settings?.monthlyTeacherEmailsEnabled !== false) {
      teacherOutcome = await this.sendTeacherSummaryEmail(run, {
        gmail,
        senderEmail,
        teacherName,
      });
    }

    const stats = await this.refreshRunEmailStats(userId, periodKey);

    if (settings) {
      settings.lastMonthlyReportPeriodKey = periodKey;
      settings.lastMonthlyReportSentAt = new Date();
      await settings.save();
    }

    return { studentSent, studentFailed, studentSkipped, teacherOutcome, stats };
  }

  /**
   * End-to-end automated monthly workflow for a user (generates previous calendar month report in IST and sends emails).
   */
  async runAutomatedMonthlyWorkflowForUser(
    userId: mongoose.Types.ObjectId | string,
    referenceDate: Date = new Date()
  ) {
    const prev = getPreviousCalendarMonthIST(referenceDate);
    const { run } = await monthlyReportService.generateMonthlyReport(userId, prev.year, prev.month, {
      trigger: 'SCHEDULED',
    });

    const settings = await AutomationSettingsModel.findOne({ userId }).lean();
    if (settings?.isPaused) {
      return { periodKey: prev.periodKey, run, emailsSkippedDueToPause: true };
    }

    try {
      const dispatch = await this.dispatchMonthlyEmailsForPeriod(userId, prev.periodKey);
      return { periodKey: prev.periodKey, run, dispatch };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Monthly email dispatch failed';
      await SystemLogModel.create({
        userId,
        level: 'ERROR',
        category: 'EMAIL',
        message: `Monthly email dispatch error for ${prev.periodKey}: ${msg}`,
      }).catch(() => {});
      return { periodKey: prev.periodKey, run, error: msg };
    }
  }
}

export const monthlyEmailService = new MonthlyEmailService();
