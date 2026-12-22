import { google, gmail_v1 } from 'googleapis';
import mongoose from 'mongoose';
import {
  EmailStatus,
  EmailTemplateVariables,
  formatPercentage,
  GoogleServiceRole,
  ProcessingState,
  renderTemplate,
} from '@autograde/shared';
import {
  AutomationSettingsModel,
  CourseModel,
  CourseworkModel,
  EmailLogModel,
  QuizResponseModel,
  SubmissionModel,
  SystemLogModel,
  UserModel,
} from '../models';
import { getAuthorizedOAuthClient } from './googleAuthService';
import { logger } from '../utils/logger';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildResponsiveHtmlEmail(subject: string, plainTextBody: string): string {
  const paragraphs = plainTextBody
    .split('\n')
    .map((line) => (line.trim() === '' ? '<br/>' : `<p style="margin:0 0 8px 0;">${escapeHtml(line)}</p>`))
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;border:1px solid #e2e8f0;overflow:hidden;">
    <tr>
      <td style="background:#0f172a;padding:20px 24px;color:#ffffff;font-size:18px;font-weight:600;">
        Classroom AutoGrade
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:15px;line-height:1.6;color:#334155;">
        ${paragraphs}
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
        Sent automatically via your teacher's Google Classroom &amp; Gmail integration.
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function encodeMimeEmail(params: {
  from: string;
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}): string {
  const boundary = `----=_Part_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const rawLines = [
    `From: ${params.from}`,
    `To: ${params.to}`,
    `Subject: =?UTF-8?B?${Buffer.from(params.subject, 'utf8').toString('base64')}?=`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    params.textBody,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    params.htmlBody,
    '',
    `--${boundary}--`,
  ];

  const raw = rawLines.join('\r\n');
  return Buffer.from(raw)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export class GmailService {
  /**
   * Sends pending result emails for graded assignments and fetched quiz scores.
   * Uses the teacher's authorized Gmail account via Gmail API and enforces strict idempotency.
   */
  async dispatchPendingEmails(
    userId: mongoose.Types.ObjectId | string,
    gmailClientOverride?: gmail_v1.Gmail,
    senderEmailOverride?: string
  ) {
    const settings = await AutomationSettingsModel.findOne({ userId });
    if (!settings || settings.isPaused || !settings.emailsEnabled) {
      return { sent: 0, failed: 0, skipped: 0 };
    }

    const user = await UserModel.findById(userId).lean();
    const teacherName = user?.name || 'Your Teacher';

    let gmail = gmailClientOverride;
    let senderEmail = senderEmailOverride;

    if (!gmail || !senderEmail) {
      const { client, connection } = await getAuthorizedOAuthClient(
        userId,
        GoogleServiceRole.GMAIL
      );
      gmail = google.gmail({ version: 'v1', auth: client });
      senderEmail = connection.googleAccountEmail;
    }

    let sent = 0;
    let failed = 0;
    let skipped = 0;

    // 1. Assignment emails
    const eligibleStates: ProcessingState[] = [ProcessingState.GRADED_AND_RETURNED];
    if (settings.allowEmailOnlyFallbackForUnsupported) {
      eligibleStates.push(ProcessingState.EMAIL_ONLY_PROCESSED);
    }

    const pendingSubmissions = await SubmissionModel.find({
      userId,
      processingState: { $in: eligibleStates },
      emailStatus: EmailStatus.PENDING,
    });

    for (const sub of pendingSubmissions) {
      if (!sub.studentEmail) {
        sub.emailStatus = EmailStatus.SKIPPED;
        sub.lastError = 'Missing student email address';
        await sub.save();
        skipped++;
        continue;
      }

      const [course, cw] = await Promise.all([
        CourseModel.findById(sub.courseId).lean(),
        CourseworkModel.findById(sub.courseworkId).lean(),
      ]);
      if (!course || !cw) continue;

      const obtained = sub.obtainedPoints ?? sub.assignedGrade ?? cw.maxPoints;
      const vars: EmailTemplateVariables = {
        studentName: sub.studentName || sub.studentEmail,
        courseName: course.name,
        assignmentName: cw.title,
        maxMarks: cw.maxPoints,
        obtainedMarks: obtained,
        percentage: formatPercentage(obtained, cw.maxPoints),
        submissionStatus: sub.late ? 'Submitted (Late)' : 'Submitted',
        teacherName,
      };

      const subject = renderTemplate(settings.assignmentEmailSubjectTemplate, vars);
      let textBody = renderTemplate(settings.assignmentEmailBodyTemplate, vars);
      if (sub.gradingFeedback && sub.gradingFeedback.trim()) {
        textBody += `\n\nTeacher Feedback:\n${sub.gradingFeedback.trim()}`;
      }
      const idempotencyKey = `${userId}:ASSIGNMENT:${cw.googleCourseWorkId}:${sub.studentId}`;

      const result = await this.sendIdempotentEmail({
        userId,
        idempotencyKey,
        assessmentType: 'ASSIGNMENT',
        courseId: course._id,
        courseworkId: cw._id,
        googleCourseId: cw.googleCourseId,
        googleCourseWorkId: cw.googleCourseWorkId,
        studentId: sub.studentId,
        recipientEmail: sub.studentEmail,
        studentName: sub.studentName || sub.studentEmail,
        senderEmail,
        subject,
        textBody,
        gmail,
      });

      if (result === 'SENT') {
        sub.emailStatus = EmailStatus.SENT;
        await sub.save();
        sent++;
      } else if (result === 'DUPLICATE') {
        sub.emailStatus = EmailStatus.SENT;
        await sub.save();
        skipped++;
      } else {
        sub.emailStatus = EmailStatus.FAILED;
        await sub.save();
        failed++;
      }
    }

    // 2. Quiz emails
    const pendingQuizzes = await QuizResponseModel.find({
      userId,
      emailStatus: EmailStatus.PENDING,
      obtainedPoints: { $ne: null },
      identityMatchConfidence: { $in: ['EXACT_EMAIL', 'CLASSROOM_USER_ID'] },
    });

    for (const qr of pendingQuizzes) {
      if (!qr.isFinal && !settings.sendDraftQuizGrades) {
        skipped++;
        continue;
      }
      if (!qr.studentEmail) {
        qr.emailStatus = EmailStatus.SKIPPED;
        qr.lastError = 'Missing student email';
        await qr.save();
        skipped++;
        continue;
      }

      const [course, cw] = await Promise.all([
        CourseModel.findById(qr.courseId).lean(),
        CourseworkModel.findById(qr.courseworkId).lean(),
      ]);
      if (!course || !cw) continue;

      const obtained = qr.obtainedPoints!;
      const vars: EmailTemplateVariables = {
        studentName: qr.studentName || qr.studentEmail,
        courseName: course.name,
        quizName: cw.title,
        maxMarks: qr.maxPoints,
        obtainedMarks: obtained,
        percentage: formatPercentage(obtained, qr.maxPoints),
        teacherName,
      };

      const subject = renderTemplate(settings.quizEmailSubjectTemplate, vars);
      const textBody = renderTemplate(settings.quizEmailBodyTemplate, vars);
      const idempotencyKey = `${userId}:QUIZ:${cw.googleCourseWorkId}:${qr.studentId}`;

      const result = await this.sendIdempotentEmail({
        userId,
        idempotencyKey,
        assessmentType: 'QUIZ',
        courseId: course._id,
        courseworkId: cw._id,
        googleCourseId: cw.googleCourseId,
        googleCourseWorkId: cw.googleCourseWorkId,
        studentId: qr.studentId,
        recipientEmail: qr.studentEmail,
        studentName: qr.studentName || qr.studentEmail,
        senderEmail,
        subject,
        textBody,
        gmail,
      });

      if (result === 'SENT') {
        qr.emailStatus = EmailStatus.SENT;
        await qr.save();
        sent++;
      } else if (result === 'DUPLICATE') {
        qr.emailStatus = EmailStatus.SENT;
        await qr.save();
        skipped++;
      } else {
        qr.emailStatus = EmailStatus.FAILED;
        await qr.save();
        failed++;
      }
    }

    return { sent, failed, skipped };
  }

  async sendIdempotentEmail(params: {
    userId: mongoose.Types.ObjectId | string;
    idempotencyKey: string;
    assessmentType: 'ASSIGNMENT' | 'QUIZ';
    courseId: mongoose.Types.ObjectId;
    courseworkId: mongoose.Types.ObjectId;
    googleCourseId: string;
    googleCourseWorkId: string;
    studentId: string;
    recipientEmail: string;
    studentName: string;
    senderEmail: string;
    subject: string;
    textBody: string;
    gmail: gmail_v1.Gmail;
  }): Promise<'SENT' | 'DUPLICATE' | 'FAILED'> {
    const existing = await EmailLogModel.findOne({ idempotencyKey: params.idempotencyKey });
    if (existing && existing.status === EmailStatus.SENT) {
      return 'DUPLICATE';
    }

    const logDoc =
      existing ??
      (await EmailLogModel.create({
        userId: params.userId,
        idempotencyKey: params.idempotencyKey,
        assessmentType: params.assessmentType,
        courseId: params.courseId,
        courseworkId: params.courseworkId,
        googleCourseId: params.googleCourseId,
        googleCourseWorkId: params.googleCourseWorkId,
        studentId: params.studentId,
        recipientEmail: params.recipientEmail,
        studentName: params.studentName,
        senderEmail: params.senderEmail,
        subject: params.subject,
        status: EmailStatus.PENDING,
      }));

    try {
      const htmlBody = buildResponsiveHtmlEmail(params.subject, params.textBody);
      const raw = encodeMimeEmail({
        from: params.senderEmail,
        to: params.recipientEmail,
        subject: params.subject,
        textBody: params.textBody,
        htmlBody,
      });

      const res = await params.gmail.users.messages.send({
        userId: 'me',
        requestBody: { raw },
      });

      logDoc.status = EmailStatus.SENT;
      logDoc.gmailMessageId = res.data.id ?? undefined;
      logDoc.gmailThreadId = res.data.threadId ?? undefined;
      logDoc.attempts += 1;
      logDoc.sentAt = new Date();
      logDoc.errorMessage = undefined;
      await logDoc.save();

      return 'SENT';
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gmail send failed';
      logDoc.status = EmailStatus.FAILED;
      logDoc.attempts += 1;
      logDoc.errorMessage = message;
      const backoffMinutes = Math.min(60, Math.pow(2, logDoc.attempts));
      logDoc.nextRetryAt = new Date(Date.now() + backoffMinutes * 60 * 1000);
      await logDoc.save();

      await SystemLogModel.create({
        userId: params.userId,
        level: 'ERROR',
        category: 'EMAIL',
        message: `Failed to send ${params.assessmentType} email to ${params.recipientEmail}: ${message}`,
      });

      logger.error({ err, idempotencyKey: params.idempotencyKey }, 'Gmail send failed');
      return 'FAILED';
    }
  }

  /**
   * Retries failed emails whose nextRetryAt has passed and attempts < maxAttempts.
   */
  async retryFailedEmails(
    userId: mongoose.Types.ObjectId | string,
    gmailClientOverride?: gmail_v1.Gmail
  ): Promise<number> {
    const dueLogs = await EmailLogModel.find({
      userId,
      status: EmailStatus.FAILED,
      $expr: { $lt: ['$attempts', '$maxAttempts'] },
      nextRetryAt: { $lte: new Date() },
    });

    if (dueLogs.length === 0) return 0;

    let gmail = gmailClientOverride;
    if (!gmail) {
      const { client } = await getAuthorizedOAuthClient(userId, GoogleServiceRole.GMAIL);
      gmail = google.gmail({ version: 'v1', auth: client });
    }

    const settings = await AutomationSettingsModel.findOne({ userId });
    const user = await UserModel.findById(userId).lean();
    let retriedSuccess = 0;

    for (const log of dueLogs) {
      const [course, cw] = await Promise.all([
        CourseModel.findById(log.courseId).lean(),
        CourseworkModel.findById(log.courseworkId).lean(),
      ]);
      if (!course || !cw || !settings) continue;

      const sub = await SubmissionModel.findOne({
        userId,
        courseworkId: cw._id,
        studentId: log.studentId,
      }).lean();

      const obtained = sub?.obtainedPoints ?? cw.maxPoints;
      const vars: EmailTemplateVariables = {
        studentName: log.studentName,
        courseName: course.name,
        assignmentName: cw.title,
        quizName: cw.title,
        maxMarks: cw.maxPoints,
        obtainedMarks: obtained,
        percentage: formatPercentage(obtained, cw.maxPoints),
        submissionStatus: sub?.late ? 'Submitted (Late)' : 'Submitted',
        teacherName: user?.name || 'Your Teacher',
      };

      const textBody = renderTemplate(
        log.assessmentType === 'ASSIGNMENT'
          ? settings.assignmentEmailBodyTemplate
          : settings.quizEmailBodyTemplate,
        vars
      );

      try {
        const raw = encodeMimeEmail({
          from: log.senderEmail,
          to: log.recipientEmail,
          subject: log.subject,
          textBody,
          htmlBody: buildResponsiveHtmlEmail(log.subject, textBody),
        });

        const res = await gmail.users.messages.send({
          userId: 'me',
          requestBody: { raw },
        });

        log.status = EmailStatus.SENT;
        log.gmailMessageId = res.data.id ?? undefined;
        log.attempts += 1;
        log.sentAt = new Date();
        log.errorMessage = undefined;
        await log.save();
        retriedSuccess++;
      } catch (err: unknown) {
        log.attempts += 1;
        log.errorMessage = err instanceof Error ? err.message : 'Retry failed';
        log.nextRetryAt = new Date(Date.now() + Math.pow(2, log.attempts) * 60 * 1000);
        await log.save();
      }
    }

    return retriedSuccess;
  }
}

export const gmailService = new GmailService();
