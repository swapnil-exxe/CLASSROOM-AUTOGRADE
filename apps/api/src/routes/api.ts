import { google } from 'googleapis';
import mongoose from 'mongoose';
import { Router, Request, Response } from 'express';
import {
  AutomationSettingsSchema,
  CompatibilityStatus,
  CourseworkKind,
  EmailStatus,
  formatPercentage,
  GoogleServiceRole,
  ProcessingState,
  renderTemplate,
} from '@autograde/shared';
import { requireAuth } from '../middleware/auth';
import {
  AutomationSettingsModel,
  CourseModel,
  CourseworkModel,
  EmailLogModel,
  GoogleConnectionModel,
  GradingLogModel,
  QuizResponseModel,
  StudentModel,
  SubmissionModel,
  SystemLogModel,
  UserModel,
} from '../models';
import { assignmentGradingService } from '../services/assignmentGradingService';
import { buildResponsiveHtmlEmail, encodeMimeEmail, gmailService } from '../services/gmailService';
import { getAuthorizedOAuthClient } from '../services/googleAuthService';
import { pubsubService } from '../services/pubsubService';
import { queueService } from '../services/queueService';
import { quizAutomationService } from '../services/quizAutomationService';
import { studentTrackingService } from '../services/studentTrackingService';
import { submissionPreviewService } from '../services/submissionPreviewService';
import { syncEventBus } from '../services/syncEventBus';
import { syncOrchestrator } from '../services/syncOrchestrator';
import { workerService } from '../services/workerService';
import studentsRouter from './students';
import monthlyReportsRouter from './monthlyReports';

const router = Router();

function coursesMatchUserId(userId: string) {
  return new mongoose.Types.ObjectId(userId);
}

router.use(requireAuth);
router.use('/students', studentsRouter);
router.use('/monthly-reports', monthlyReportsRouter);

// Global Search across students, assignments, quizzes, and courses
router.get('/search', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ students: [], coursework: [], courses: [] });
    return;
  }
  const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const [students, coursework, courses] = await Promise.all([
    StudentModel.find({
      userId,
      isRemovedFromCourse: { $ne: true },
      $or: [{ fullName: regex }, { email: regex }],
    })
      .select('_id fullName email')
      .limit(5)
      .lean(),
    CourseworkModel.find({ userId, title: regex })
      .select('_id title kind maxPoints')
      .limit(5)
      .lean(),
    CourseModel.find({ userId, name: regex }).select('_id name section').limit(3).lean(),
  ]);
  res.json({ students, coursework, courses });
});

// 1. Overview Dashboard Metrics
router.get('/overview', async (req: Request, res: Response) => {
  const userId = req.session.userId!;

  const [
    totalCourses,
    totalAssignments,
    totalQuizzes,
    totalStudents,
    totalSubmissions,
    awaitingProcessing,
    gradedSubmissions,
    quizResultsFetched,
    emailsSent,
    failedOperations,
    connections,
    settings,
  ] = await Promise.all([
    CourseModel.countDocuments({ userId }),
    CourseworkModel.countDocuments({ userId, kind: CourseworkKind.ASSIGNMENT }),
    CourseworkModel.countDocuments({
      userId,
      kind: { $in: [CourseworkKind.QUIZ_ASSIGNMENT, CourseworkKind.GOOGLE_FORMS_QUIZ] },
    }),
    StudentModel.countDocuments({ userId }),
    SubmissionModel.countDocuments({ userId }),
    SubmissionModel.countDocuments({
      userId,
      processingState: { $in: [ProcessingState.PENDING, ProcessingState.PENDING_TEACHER_REVIEW] },
    }),
    SubmissionModel.countDocuments({
      userId,
      processingState: ProcessingState.GRADED_AND_RETURNED,
    }),
    QuizResponseModel.countDocuments({ userId, obtainedPoints: { $ne: null } }),
    EmailLogModel.countDocuments({ userId, status: EmailStatus.SENT }),
    Promise.all([
      SubmissionModel.countDocuments({ userId, processingState: ProcessingState.FAILED }),
      EmailLogModel.countDocuments({ userId, status: EmailStatus.FAILED }),
    ]).then(([a, b]) => a + b),
    GoogleConnectionModel.find({ userId }).select('-encryptedRefreshToken').lean(),
    AutomationSettingsModel.findOne({ userId }).lean(),
  ]);

  const classroomConn = connections.find((c) => c.serviceRole === GoogleServiceRole.CLASSROOM);
  const gmailConn = connections.find((c) => c.serviceRole === GoogleServiceRole.GMAIL);

  const analytics = await studentTrackingService.getAnalyticsOverview(userId);
  const avgPerformance =
    analytics.avgAssignmentPct !== null && analytics.avgQuizPct !== null
      ? Math.round(((analytics.avgAssignmentPct + analytics.avgQuizPct) / 2) * 10) / 10
      : (analytics.avgAssignmentPct ?? analytics.avgQuizPct);

  const [coursesList, recentSubmissions, recentGrading, recentEmails, gradedQuizzes] =
    await Promise.all([
      CourseModel.find({ userId }).sort({ name: 1 }).lean(),
      SubmissionModel.find({
        userId,
        submissionState: { $in: ['TURNED_IN', 'RETURNED'] },
      })
        .populate('courseworkId', 'title maxPoints')
        .populate('courseId', 'name')
        .sort({ updatedAt: -1 })
        .limit(8)
        .lean(),
      GradingLogModel.find({ userId })
        .populate('courseworkId', 'title')
        .sort({ createdAt: -1 })
        .limit(6)
        .lean(),
      EmailLogModel.find({ userId }).sort({ createdAt: -1 }).limit(6).lean(),
      QuizResponseModel.find({ userId, percentage: { $ne: null } })
        .populate('courseworkId', 'title')
        .sort({ retrievedAt: -1 })
        .limit(50)
        .lean(),
    ]);

  const missingSubmissions = await SubmissionModel.countDocuments({
    userId,
    submissionState: { $in: ['NEW', 'CREATED', 'RECLAIMED_BY_STUDENT'] },
  });

  // Build real per-assessment performance points for the Violet analytics chart
  const perfByQuiz = new Map<string, { label: string; sum: number; count: number }>();
  for (const q of gradedQuizzes) {
    const title = (q.courseworkId as { title?: string })?.title || 'Quiz';
    const cur = perfByQuiz.get(title) ?? { label: title, sum: 0, count: 0 };
    cur.sum += q.percentage ?? 0;
    cur.count += 1;
    perfByQuiz.set(title, cur);
  }
  const performanceSeries = Array.from(perfByQuiz.values())
    .slice(0, 7)
    .map((p) => ({
      label: p.label.length > 14 ? `${p.label.slice(0, 14)}…` : p.label,
      value: Math.round(p.sum / p.count),
    }));

  const courseBreakdown = await Promise.all(
    coursesList.map(async (c) => {
      const [cwCount, subCount, turnedInCount] = await Promise.all([
        CourseworkModel.countDocuments({ userId, courseId: c._id }),
        SubmissionModel.countDocuments({ userId, courseId: c._id }),
        SubmissionModel.countDocuments({
          userId,
          courseId: c._id,
          submissionState: { $in: ['TURNED_IN', 'RETURNED'] },
        }),
      ]);
      return {
        _id: String(c._id),
        name: c.name,
        section: c.section,
        studentCount: c.studentCount,
        courseworkCount: cwCount,
        completionPct: subCount > 0 ? Math.round((turnedInCount / subCount) * 100) : 0,
      };
    })
  );

  res.json({
    metrics: {
      totalCourses,
      totalAssignments,
      totalQuizzes,
      totalStudents,
      totalSubmissions,
      awaitingProcessing,
      gradedSubmissions,
      missingSubmissions,
      quizResultsFetched,
      emailsSent,
      failedOperations,
      averageStudentPerformance: avgPerformance,
    },
    courseBreakdown,
    performanceSeries,
    recentActivity: recentSubmissions.map((s) => ({
      id: String(s._id),
      studentName: s.studentName || 'Student',
      studentEmail: s.studentEmail,
      courseName: (s.courseId as { name?: string })?.name ?? 'Course',
      assessmentTitle: (s.courseworkId as { title?: string })?.title ?? 'Assignment',
      maxPoints: (s.courseworkId as { maxPoints?: number })?.maxPoints ?? s.maxPoints,
      obtainedPoints: s.obtainedPoints ?? s.assignedGrade,
      submissionState: s.submissionState,
      processingState: s.processingState,
      emailStatus: s.emailStatus,
      updatedAt: s.submittedAt ?? s.classroomUpdateTime ?? s.updatedAt,
    })),
    notifications: [
      ...recentGrading.map((g) => ({
        id: String(g._id),
        kind: 'GRADING' as const,
        title: `${g.studentName || 'Student'} — ${(g.courseworkId as { title?: string })?.title ?? 'Assignment'}`,
        subtitle: `${g.action} (${g.newGrade ?? '—'}/${g.maxPoints})`,
        timestamp: g.createdAt,
      })),
      ...recentEmails.map((e) => ({
        id: String(e._id),
        kind: 'EMAIL' as const,
        title: `Email ${e.status}: ${e.studentName}`,
        subtitle: e.subject,
        timestamp: e.sentAt ?? e.createdAt,
      })),
    ]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 8),
    connectionHealth: {
      classroom: classroomConn?.health ?? 'DISCONNECTED',
      classroomEmail: classroomConn?.googleAccountEmail,
      gmail: gmailConn?.health ?? 'DISCONNECTED',
      gmailEmail: gmailConn?.googleAccountEmail,
    },
    workerHealth: {
      isPaused: settings?.isPaused ?? false,
      lastWorkerRunAt: settings?.lastWorkerRunAt,
      lastWorkerStatus: settings?.lastWorkerStatus ?? 'OK',
      lastWorkerError: settings?.lastWorkerError,
      pollingIntervalMinutes: settings?.pollingIntervalMinutes ?? 5,
    },
  });
});

// 2. Courses (O(1) aggregation instead of N+1 queries)
router.get('/courses', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const [courses, counts] = await Promise.all([
    CourseModel.find({ userId }).sort({ name: 1 }).lean(),
    CourseworkModel.aggregate([
      { $match: { userId: coursesMatchUserId(userId) } },
      {
        $group: {
          _id: { courseId: '$courseId', kind: '$kind' },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const countMap = new Map<string, { assignments: number; quizzes: number }>();
  for (const row of counts) {
    const cid = String(row._id.courseId);
    const entry = countMap.get(cid) ?? { assignments: 0, quizzes: 0 };
    if (row._id.kind === CourseworkKind.ASSIGNMENT) entry.assignments += row.count;
    else entry.quizzes += row.count;
    countMap.set(cid, entry);
  }

  const enriched = courses.map((c) => {
    const stats = countMap.get(String(c._id)) ?? { assignments: 0, quizzes: 0 };
    return { ...c, assignmentCount: stats.assignments, quizCount: stats.quizzes };
  });

  res.json({ courses: enriched });
});

router.get('/courses/:courseId/students', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const result = await studentTrackingService.listStudents(userId, {
    courseId: String(req.params.courseId),
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 50,
  });
  res.json(result);
});

// 3. Assignments (O(1) aggregation instead of N+1 queries)
router.get('/assignments', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const [assignments, subAgg] = await Promise.all([
    CourseworkModel.find({ userId, kind: CourseworkKind.ASSIGNMENT })
      .populate('courseId', 'name section')
      .sort({ updatedAt: -1 })
      .lean(),
    SubmissionModel.aggregate([
      { $match: { userId: coursesMatchUserId(userId) } },
      {
        $group: {
          _id: '$courseworkId',
          total: { $sum: 1 },
          submitted: {
            $sum: {
              $cond: [{ $in: ['$submissionState', ['TURNED_IN', 'RETURNED']] }, 1, 0],
            },
          },
          pending: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $in: ['$submissionState', ['TURNED_IN', 'RETURNED']] },
                    {
                      $eq: [
                        { $ifNull: ['$obtainedPoints', { $ifNull: ['$assignedGrade', null] }] },
                        null,
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
          graded: {
            $sum: {
              $cond: [
                {
                  $or: [
                    { $eq: ['$processingState', ProcessingState.GRADED_AND_RETURNED] },
                    {
                      $ne: [
                        { $ifNull: ['$obtainedPoints', { $ifNull: ['$assignedGrade', null] }] },
                        null,
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
          unsupported: {
            $sum: {
              $cond: [{ $eq: ['$processingState', ProcessingState.UNSUPPORTED_CLASSROOM_API] }, 1, 0],
            },
          },
          sentEmails: {
            $sum: { $cond: [{ $eq: ['$emailStatus', EmailStatus.SENT] }, 1, 0] },
          },
          failedEmails: {
            $sum: { $cond: [{ $eq: ['$emailStatus', EmailStatus.FAILED] }, 1, 0] },
          },
        },
      },
    ]),
  ]);

  const aggMap = new Map(subAgg.map((r) => [String(r._id), r]));

  const enriched = assignments.map((a) => {
    const stats = aggMap.get(String(a._id));
    return {
      ...a,
      courseName: (a.courseId as { name?: string })?.name ?? 'Unknown Course',
      submissionStats: {
        total: stats?.total ?? 0,
        submitted: stats?.submitted ?? 0,
        pending: stats?.pending ?? 0,
        graded: stats?.graded ?? 0,
        unsupported: stats?.unsupported ?? 0,
      },
      emailStats: {
        sent: stats?.sentEmails ?? 0,
        failed: stats?.failedEmails ?? 0,
      },
    };
  });

  res.json({ assignments: enriched });
});

router.post('/assignments/:id/compatibility', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const result = await assignmentGradingService.runCompatibilityDiagnostic(userId, String(req.params.id));
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Diagnostic failed' });
  }
});

router.get('/assignments/:id/submissions', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const submissions = await SubmissionModel.find({
    userId,
    courseworkId: String(req.params.id),
  })
    .sort({ updatedAt: -1 })
    .lean();
  res.json({ submissions });
});

router.patch('/assignments/:id/policy', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { gradingMode, gradingCriteria } = req.body as {
    gradingMode?: 'AUTO_FULL_MARKS' | 'CONTENT_BASED' | 'MANUAL';
    gradingCriteria?: string;
  };
  const cw = await CourseworkModel.findOneAndUpdate(
    { _id: String(req.params.id), userId },
    { $set: { ...(gradingMode ? { gradingMode } : {}), ...(gradingCriteria !== undefined ? { gradingCriteria } : {}) } },
    { new: true }
  );
  if (!cw) {
    res.status(404).json({ error: 'Assignment not found' });
    return;
  }
  res.json({ assignment: cw });
});

router.post('/submissions/:submissionId/approve', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { grade, feedback, isOverride, sendEmail } = req.body as {
    grade: number;
    feedback?: string;
    isOverride?: boolean;
    sendEmail?: boolean;
  };
  if (typeof grade !== 'number' || Number.isNaN(grade) || grade < 0) {
    res.status(400).json({ error: 'Valid numeric grade is required' });
    return;
  }
  try {
    const updated = await assignmentGradingService.approveOrOverrideGrade({
      userId,
      submissionId: String(req.params.submissionId),
      grade,
      feedback,
      isOverride: Boolean(isOverride ?? true),
    });

    let emailResult: { sent: number; failed: number; skipped: number } | undefined;
    if (sendEmail) {
      const gmailConn = await GoogleConnectionModel.findOne({
        userId,
        serviceRole: GoogleServiceRole.GMAIL,
        isRevoked: false,
      });
      if (gmailConn) {
        emailResult = await gmailService.dispatchPendingEmails(userId);
      }
    }

    res.json({ submission: updated, emailResult });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Grading failed' });
  }
});

router.get('/submissions/:submissionId/preview', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const preview = await submissionPreviewService.getSubmissionPreview(
      userId,
      String(req.params.submissionId)
    );
    res.json(preview);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to load preview' });
  }
});

router.get('/submissions/:submissionId/file/:fileId', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    await submissionPreviewService.streamDriveFile(
      userId,
      String(req.params.submissionId),
      String(req.params.fileId),
      res
    );
  } catch (err: unknown) {
    if (!res.headersSent) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to stream file' });
    }
  }
});

// 4. Quizzes
router.get('/quizzes', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const responses = await QuizResponseModel.find({ userId })
    .populate('courseId', 'name')
    .populate('courseworkId', 'title maxPoints')
    .sort({ retrievedAt: -1 })
    .lean();

  const items = responses.map((r) => ({
    ...r,
    courseName: (r.courseId as { name?: string })?.name ?? 'Unknown Course',
    quizTitle: (r.courseworkId as { title?: string })?.title ?? 'Quiz',
  }));

  const quizCoursework = await CourseworkModel.find({
    userId,
    kind: { $in: [CourseworkKind.QUIZ_ASSIGNMENT, CourseworkKind.GOOGLE_FORMS_QUIZ] },
  })
    .populate('courseId', 'name')
    .lean();

  res.json({ quizResults: items, quizCoursework });
});

router.post('/quizzes/sync', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    // Ensure quizzes are enabled and temporarily bypass pause for an explicit teacher-triggered quiz fetch
    await AutomationSettingsModel.findOneAndUpdate(
      { userId },
      { $setOnInsert: { userId }, $set: { quizzesEnabled: true } },
      { upsert: true }
    );
    const settings = await AutomationSettingsModel.findOne({ userId });
    const wasPaused = Boolean(settings?.isPaused);
    if (wasPaused && settings) {
      settings.isPaused = false;
      await settings.save();
    }
    const summary = await quizAutomationService.processQuizzes(userId);
    if (wasPaused && settings) {
      settings.isPaused = true;
      await settings.save();
    }
    res.json({ success: true, summary });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Quiz sync failed' });
  }
});

// 5. Students (handled by studentsRouter mounted at /students)

// 6. Email History & Preview
router.get('/emails', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const emails = await EmailLogModel.find({ userId })
    .populate('courseworkId', 'title')
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();

  res.json({
    emails: emails.map((e) => ({
      ...e,
      assessmentTitle: (e.courseworkId as { title?: string })?.title ?? 'Assessment',
    })),
  });
});

router.post('/emails/preview', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const user = await UserModel.findById(userId).lean();
  const { type, subjectTemplate, bodyTemplate } = req.body as {
    type: 'ASSIGNMENT' | 'QUIZ';
    subjectTemplate: string;
    bodyTemplate: string;
  };

  const sampleVars = {
    studentName: 'Alex Johnson',
    courseName: 'CS 101 - Intro to Computer Science',
    assignmentName: 'Assignment 50: Binary Search Trees',
    quizName: 'Midterm Quiz 2',
    maxMarks: 10,
    obtainedMarks: type === 'ASSIGNMENT' ? 10 : 8,
    percentage: formatPercentage(type === 'ASSIGNMENT' ? 10 : 8, 10),
    submissionStatus: 'Submitted',
    teacherName: user?.name || 'Prof. Smith',
  };

  const subject = renderTemplate(subjectTemplate || '', sampleVars);
  const textBody = renderTemplate(bodyTemplate || '', sampleVars);
  const htmlBody = buildResponsiveHtmlEmail(subject, textBody);

  res.json({ subject, textBody, htmlBody });
});

router.post('/emails/test', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { recipientEmail, type, subjectTemplate, bodyTemplate } = req.body as {
    recipientEmail: string;
    type?: 'ASSIGNMENT' | 'QUIZ';
    subjectTemplate?: string;
    bodyTemplate?: string;
  };

  if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail.trim())) {
    res.status(400).json({ error: 'Please enter a valid recipient email address.' });
    return;
  }

  try {
    const [user, settings, auth] = await Promise.all([
      UserModel.findById(userId).lean(),
      AutomationSettingsModel.findOne({ userId }).lean(),
      getAuthorizedOAuthClient(userId, GoogleServiceRole.GMAIL),
    ]);

    const emailType = type === 'QUIZ' ? 'QUIZ' : 'ASSIGNMENT';
    const subjTpl =
      subjectTemplate ||
      (emailType === 'ASSIGNMENT'
        ? settings?.assignmentEmailSubjectTemplate
        : settings?.quizEmailSubjectTemplate) ||
      'Your Result - {{assignmentName}}';
    const bodyTpl =
      bodyTemplate ||
      (emailType === 'ASSIGNMENT'
        ? settings?.assignmentEmailBodyTemplate
        : settings?.quizEmailBodyTemplate) ||
      'Hello {{studentName}},\n\nMarks: {{obtainedMarks}}/{{maxMarks}}';

    const sampleVars = {
      studentName: 'Demo Student',
      courseName: 'Utkarsh Minds - SPIT (AI, Deep learning, Machine learning)',
      assignmentName: 'Assignment 1: Neural Networks',
      quizName: 'Python Quiz',
      maxMarks: 20,
      obtainedMarks: emailType === 'ASSIGNMENT' ? 20 : 18,
      percentage: formatPercentage(emailType === 'ASSIGNMENT' ? 20 : 18, 20),
      submissionStatus: 'Submitted',
      teacherName: user?.name || 'Your Teacher',
    };

    const subject = `[DEMO] ${renderTemplate(subjTpl, sampleVars)}`;
    const textBody = renderTemplate(bodyTpl, sampleVars);
    const htmlBody = buildResponsiveHtmlEmail(subject, textBody);
    const raw = encodeMimeEmail({
      from: auth.connection.googleAccountEmail,
      to: recipientEmail.trim(),
      subject,
      textBody,
      htmlBody,
    });

    const gmail = google.gmail({ version: 'v1', auth: auth.client });
    const sent = await gmail.users.messages.send({
      userId: 'me',
      requestBody: { raw },
    });

    res.json({
      success: true,
      senderEmail: auth.connection.googleAccountEmail,
      recipientEmail: recipientEmail.trim(),
      gmailMessageId: sent.data.id,
    });
  } catch (err: unknown) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Failed to send test email. Ensure Teacher Gmail permission is connected.',
    });
  }
});

// 7. Grading History
router.get('/grading-logs', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const logs = await GradingLogModel.find({ userId })
    .populate('courseId', 'name')
    .populate('courseworkId', 'title')
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();

  res.json({
    logs: logs.map((l) => ({
      ...l,
      courseName: (l.courseId as { name?: string })?.name ?? 'Course',
      courseworkTitle: (l.courseworkId as { title?: string })?.title ?? 'Assignment',
    })),
  });
});

// 8. System Logs
router.get('/system-logs', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const logs = await SystemLogModel.find({ userId })
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  res.json({ logs });
});

// 9. Automation Settings & Controls
router.get('/settings', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const settings = await AutomationSettingsModel.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId } },
    { upsert: true, new: true }
  ).lean();
  res.json({ settings });
});

router.patch('/settings', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const parsed = AutomationSettingsSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid settings payload', details: parsed.error.flatten() });
    return;
  }

  const settings = await AutomationSettingsModel.findOneAndUpdate(
    { userId },
    { $set: parsed.data },
    { upsert: true, new: true }
  );
  res.json({ settings });
});

router.get('/sync/status', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const status = await syncOrchestrator.getSyncStatusForUser(userId);
  res.json(status);
});

router.get('/sync/events', (req: Request, res: Response) => {
  const userId = req.session.userId!;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`);

  const unsubscribe = syncEventBus.subscribeUser(userId, (event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    res.write(`: keepalive\n\n`);
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

router.post('/automation/sync', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const outcome = await syncOrchestrator.triggerLoginSync(userId);
    res.json({ success: true, ...outcome });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Manual sync failed' });
  }
});

router.post('/automation/register-pubsub', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const result = await pubsubService.registerCoursesForUser(userId);
    res.json({ success: true, result });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Pub/Sub registration failed' });
  }
});

router.post('/automation/pause', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const settings = await AutomationSettingsModel.findOneAndUpdate(
    { userId },
    { $set: { isPaused: true } },
    { upsert: true, new: true }
  );
  res.json({ settings });
});

router.post('/automation/resume', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const settings = await AutomationSettingsModel.findOneAndUpdate(
    { userId },
    { $set: { isPaused: false } },
    { upsert: true, new: true }
  );
  res.json({ settings });
});

export default router;
