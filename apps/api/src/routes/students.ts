import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { queueService } from '../services/queueService';
import { StudentListQuery, studentTrackingService } from '../services/studentTrackingService';
import { workerService } from '../services/workerService';

const router = Router();
router.use(requireAuth);

router.get('/', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const query: StudentListQuery = {
    search: req.query.search ? String(req.query.search) : undefined,
    courseId: req.query.courseId ? String(req.query.courseId) : undefined,
    filter: req.query.filter ? (String(req.query.filter) as StudentListQuery['filter']) : 'ALL',
    sort: req.query.sort ? (String(req.query.sort) as StudentListQuery['sort']) : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 25,
  };

  const result = await studentTrackingService.listStudents(userId, query);
  res.json(result);
});

router.get('/analytics/overview', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const courseId = req.query.courseId ? String(req.query.courseId) : undefined;
  const analytics = await studentTrackingService.getAnalyticsOverview(userId, courseId);
  res.json(analytics);
});

router.get('/export', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const courseId = req.query.courseId ? String(req.query.courseId) : undefined;
  const format = String(req.query.format || 'csv').toLowerCase();
  const rows = await studentTrackingService.buildAllStudentSummaries(userId, courseId);

  const csv = studentTrackingService.toCsv(
    [
      'Student Name',
      'Email',
      'Google Student ID',
      'Course',
      'Total Assignments',
      'Assignments Submitted',
      'Assignments Missing',
      'Total Quizzes',
      'Quizzes Submitted',
      'Quizzes Missing',
      'Marks Obtained',
      'Possible Graded Marks',
      'Completion %',
      'Graded Average %',
      'Last Activity',
    ],
    rows.map((r) => [
      r.fullName,
      r.email ?? '',
      r.googleStudentId,
      r.courseName,
      r.totalAssignments,
      r.assignmentsSubmitted,
      r.assignmentsMissing,
      r.totalQuizzes,
      r.quizzesSubmitted,
      r.quizzesMissing,
      r.totalMarksObtained,
      r.totalPossibleGradedMarks,
      r.overallCompletionPct,
      r.overallGradedPct ?? '',
      r.lastActivityAt ? new Date(r.lastActivityAt).toISOString() : '',
    ])
  );

  const ext = format === 'excel' || format === 'xls' ? 'xls' : 'csv';
  res.setHeader(
    'Content-Type',
    ext === 'xls' ? 'application/vnd.ms-excel; charset=utf-8' : 'text/csv; charset=utf-8'
  );
  res.setHeader('Content-Disposition', `attachment; filename="students-report.${ext}"`);
  res.send(csv);
});

router.post('/sync', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const outcome = await queueService.enqueueSync(
      { userId, trigger: 'MANUAL' },
      () => workerService.runReconciliationForUser(userId)
    );
    res.json({ success: true, ...outcome });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Student sync failed' });
  }
});

router.get('/:studentId', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const detail = await studentTrackingService.getStudentDetail(userId, String(req.params.studentId));
    res.json(detail);
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Student not found' });
  }
});

router.get('/:studentId/assignments', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const detail = await studentTrackingService.getStudentDetail(userId, String(req.params.studentId));
    res.json({ student: detail.student, assignments: detail.assignments });
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Student not found' });
  }
});

router.get('/:studentId/quizzes', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const detail = await studentTrackingService.getStudentDetail(userId, String(req.params.studentId));
    res.json({ student: detail.student, quizzes: detail.quizzes });
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Student not found' });
  }
});

router.get('/:studentId/performance', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const detail = await studentTrackingService.getStudentDetail(userId, String(req.params.studentId));
    res.json({ student: detail.student, performance: detail.summary });
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Student not found' });
  }
});

router.get('/:studentId/activity', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const detail = await studentTrackingService.getStudentDetail(userId, String(req.params.studentId));
    res.json({ student: detail.student, timeline: detail.timeline });
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Student not found' });
  }
});

router.get('/:studentId/progress', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  try {
    const detail = await studentTrackingService.getStudentDetail(userId, String(req.params.studentId));
    res.json(detail);
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Student not found' });
  }
});

router.get('/:studentId/export', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const format = String(req.query.format || 'csv').toLowerCase();
  try {
    const detail = await studentTrackingService.getStudentDetail(userId, String(req.params.studentId));
    const allItems = [...detail.assignments, ...detail.quizzes];
    const csv = studentTrackingService.toCsv(
      ['Type', 'Title', 'Status', 'Marks Obtained', 'Max Marks', 'Late', 'Submission Date'],
      allItems.map((i) => [
        i.kind,
        i.title,
        i.statusLabel,
        i.obtainedMarks ?? '',
        i.maxPoints,
        i.isLate ? 'Yes' : 'No',
        i.submittedAt ? new Date(i.submittedAt).toISOString() : '',
      ])
    );
    const ext = format === 'excel' || format === 'xls' ? 'xls' : 'csv';
    const safeName = detail.student.fullName.replace(/[^a-zA-Z0-9_-]/g, '_');
    res.setHeader(
      'Content-Type',
      ext === 'xls' ? 'application/vnd.ms-excel; charset=utf-8' : 'text/csv; charset=utf-8'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-report.${ext}"`);
    res.send(csv);
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Student not found' });
  }
});

export default router;
