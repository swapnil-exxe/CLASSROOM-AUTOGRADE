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
import { buildResponsiveHtmlEmail, gmailService } from '../services/gmailService';
import { pubsubService } from '../services/pubsubService';
import { queueService } from '../services/queueService';
import { quizAutomationService } from '../services/quizAutomationService';
import { studentTrackingService } from '../services/studentTrackingService';
import { submissionPreviewService } from '../services/submissionPreviewService';
import { workerService } from '../services/workerService';
import studentsRouter from './students';

const router = Router();

router.use(requireAuth);
router.use('/students', studentsRouter);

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

  res.json({
    metrics: {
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
      averageStudentPerformance: avgPerformance,
    },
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

// 2. Courses
router.get('/courses', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const courses = await CourseModel.find({ userId }).sort({ name: 1 }).lean();

  const enriched = await Promise.all(
    courses.map(async (c) => {
      const [assignmentCount, quizCount] = await Promise.all([
        CourseworkModel.countDocuments({ userId, courseId: c._id, kind: CourseworkKind.ASSIGNMENT }),
        CourseworkModel.countDocuments({
          userId,
          courseId: c._id,
          kind: { $in: [CourseworkKind.QUIZ_ASSIGNMENT, CourseworkKind.GOOGLE_FORMS_QUIZ] },
        }),
      ]);
      return { ...c, assignmentCount, quizCount };
    })
  );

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

// 3. Assignments
router.get('/assignments', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const assignments = await CourseworkModel.find({
    userId,
    kind: CourseworkKind.ASSIGNMENT,
  })
    .populate('courseId', 'name section')
    .sort({ updatedAt: -1 })
    .lean();

  const enriched = await Promise.all(
    assignments.map(async (a) => {
      const [totalSubs, pendingSubs, gradedSubs, unsupportedSubs, sentEmails, failedEmails] = await Promise.all([
        SubmissionModel.countDocuments({ userId, courseworkId: a._id }),
        SubmissionModel.countDocuments({
          userId,
          courseworkId: a._id,
          submissionState: { $in: ['TURNED_IN', 'RETURNED'] },
          obtainedPoints: { $exists: false },
          assignedGrade: { $exists: false },
        }),
        SubmissionModel.countDocuments({
          userId,
          courseworkId: a._id,
          $or: [
            { processingState: ProcessingState.GRADED_AND_RETURNED },
            { obtainedPoints: { $ne: null } },
            { assignedGrade: { $ne: null } },
          ],
        }),
        SubmissionModel.countDocuments({
          userId,
          courseworkId: a._id,
          processingState: ProcessingState.UNSUPPORTED_CLASSROOM_API,
        }),
        SubmissionModel.countDocuments({
          userId,
          courseworkId: a._id,
          emailStatus: EmailStatus.SENT,
        }),
        SubmissionModel.countDocuments({
          userId,
          courseworkId: a._id,
          emailStatus: EmailStatus.FAILED,
        }),
      ]);

      return {
        ...a,
        courseName: (a.courseId as { name?: string })?.name ?? 'Unknown Course',
        submissionStats: {
          total: totalSubs,
          pending: pendingSubs,
          graded: gradedSubs,
          unsupported: unsupportedSubs,
        },
        emailStats: { sent: sentEmails, failed: failedEmails },
      };
    })
  );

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

router.post('/automation/sync', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const outcome = await queueService.enqueueSync(
      { userId, trigger: 'MANUAL' },
      () => workerService.runReconciliationForUser(userId)
    );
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
