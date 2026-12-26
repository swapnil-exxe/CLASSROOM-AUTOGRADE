import { Router, Request, Response } from 'express';
import {
  AutomationSettingsModel,
  MonthlyReportRunModel,
  StudentMonthlyReportModel,
  UserModel,
} from '../models';
import { requireRole } from '../middleware/auth';
import {
  formatPeriodKey,
  formatPeriodLabel,
  getNextScheduledReportDateIST,
  getPreviousCalendarMonthIST,
  monthlyReportService,
} from '../services/monthlyReportService';
import {
  generateOverallReportCsv,
  generateOverallReportPdf,
  generateStudentReportPdf,
} from '../services/monthlyReportPdfService';
import {
  buildStudentMonthlyEmailContent,
  isValidEmail,
  monthlyEmailService,
} from '../services/monthlyEmailService';
import { buildResponsiveHtmlEmail } from '../services/gmailService';

const router = Router();

// Strictly internal teacher / operator / developer access only — never students
router.use(requireRole('TEACHER', 'OPERATOR', 'DEVELOPER'));

function parsePeriod(query: { year?: unknown; month?: unknown }): {
  year: number;
  month: number;
  periodKey: string;
  periodLabel: string;
} {
  const def = getPreviousCalendarMonthIST();
  const y = Number(query.year);
  const m = Number(query.month);
  const year = Number.isInteger(y) && y >= 2020 && y <= 2100 ? y : def.year;
  const month = Number.isInteger(m) && m >= 1 && m <= 12 ? m : def.month;
  return {
    year,
    month,
    periodKey: formatPeriodKey(year, month),
    periodLabel: formatPeriodLabel(year, month),
  };
}

// GET /api/monthly-reports/overall
router.get('/overall', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { year, month, periodKey, periodLabel } = parsePeriod(req.query);

  const [run, settings, history] = await Promise.all([
    MonthlyReportRunModel.findOne({ userId, periodKey }).lean(),
    AutomationSettingsModel.findOne({ userId }).lean(),
    MonthlyReportRunModel.find({ userId })
      .select('-overallSnapshot.studentSummaries')
      .sort({ year: -1, month: -1 })
      .limit(24)
      .lean(),
  ]);

  res.json({
    year,
    month,
    periodKey,
    periodLabel,
    timezone: 'Asia/Kolkata',
    nextScheduledReportDate: getNextScheduledReportDateIST().toISOString(),
    run,
    history,
    settings: {
      monthlyStudentEmailsEnabled: settings?.monthlyStudentEmailsEnabled ?? true,
      monthlyTeacherEmailsEnabled: settings?.monthlyTeacherEmailsEnabled ?? true,
      monthlyTeacherRecipients: settings?.monthlyTeacherRecipients ?? [],
      lastMonthlyReportPeriodKey: settings?.lastMonthlyReportPeriodKey,
      lastMonthlyReportSentAt: settings?.lastMonthlyReportSentAt,
    },
  });
});

// POST /api/monthly-reports/generate
router.post('/generate', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { year, month } = parsePeriod(req.body ?? {});
  const forceRegenerate = Boolean(req.body?.forceRegenerate);

  try {
    const result = await monthlyReportService.generateMonthlyReport(userId, year, month, {
      trigger: 'MANUAL',
      forceRegenerate,
    });
    res.json({
      ok: true,
      reused: result.reused,
      run: result.run,
      studentCount: result.studentReports.length,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate monthly report',
    });
  }
});

// GET /api/monthly-reports/history
router.get('/history', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const history = await MonthlyReportRunModel.find({ userId })
    .select('-overallSnapshot.studentSummaries')
    .sort({ year: -1, month: -1 })
    .limit(36)
    .lean();
  res.json({ history });
});

// GET /api/monthly-reports/overall/pdf
router.get('/overall/pdf', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { periodKey } = parsePeriod(req.query);

  const run = await MonthlyReportRunModel.findOne({ userId, periodKey }).lean();
  if (!run) {
    res.status(404).json({ error: `No report generated for ${periodKey}` });
    return;
  }

  const pdf = await generateOverallReportPdf(run as never);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="Classroom-AutoGrade-Overall-${periodKey}.pdf"`
  );
  res.send(pdf);
});

// GET /api/monthly-reports/overall/csv
router.get('/overall/csv', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { periodKey } = parsePeriod(req.query);

  const run = await MonthlyReportRunModel.findOne({ userId, periodKey }).lean();
  if (!run) {
    res.status(404).json({ error: `No report generated for ${periodKey}` });
    return;
  }

  const csv = generateOverallReportCsv(run as never);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="Classroom-AutoGrade-Students-${periodKey}.csv"`
  );
  res.send(csv);
});

// GET /api/monthly-reports/students
router.get('/students', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { periodKey } = parsePeriod(req.query);
  const search = String(req.query.search ?? '').trim();
  const emailStatus = String(req.query.emailStatus ?? '').trim();

  const filter: Record<string, unknown> = { userId, periodKey };
  if (emailStatus && emailStatus !== 'ALL') {
    filter.emailStatus = emailStatus;
  }
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ studentName: regex }, { studentEmail: regex }];
  }

  const reports = await StudentMonthlyReportModel.find(filter)
    .sort({ studentName: 1 })
    .lean();

  res.json({ periodKey, reports });
});

// GET /api/monthly-reports/students/:studentKey
router.get('/students/:studentKey', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { periodKey } = parsePeriod(req.query);
  const studentKey = decodeURIComponent(String(req.params.studentKey));

  const report = await StudentMonthlyReportModel.findOne({
    userId,
    periodKey,
    studentKey,
  }).lean();

  if (!report) {
    res.status(404).json({ error: 'Student monthly report not found' });
    return;
  }

  res.json({ report });
});

// GET /api/monthly-reports/students/:studentKey/pdf
router.get('/students/:studentKey/pdf', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { periodKey } = parsePeriod(req.query);
  const studentKey = decodeURIComponent(String(req.params.studentKey));

  const report = await StudentMonthlyReportModel.findOne({
    userId,
    periodKey,
    studentKey,
  }).lean();

  if (!report) {
    res.status(404).json({ error: 'Student monthly report not found' });
    return;
  }

  const pdf = await generateStudentReportPdf(report as never);
  const safeName = report.studentName.replace(/[^a-z0-9-_]/gi, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="Monthly-Report-${safeName}-${periodKey}.pdf"`
  );
  res.send(pdf);
});

// GET /api/monthly-reports/students/:studentKey/email-preview
router.get('/students/:studentKey/email-preview', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { periodKey } = parsePeriod(req.query);
  const studentKey = decodeURIComponent(String(req.params.studentKey));

  const [report, user] = await Promise.all([
    StudentMonthlyReportModel.findOne({ userId, periodKey, studentKey }).lean(),
    UserModel.findById(userId).lean(),
  ]);

  if (!report) {
    res.status(404).json({ error: 'Student monthly report not found' });
    return;
  }

  const { subject, textBody } = buildStudentMonthlyEmailContent(
    report as never,
    user?.name ?? 'Academic Team'
  );
  const htmlBody = buildResponsiveHtmlEmail(subject, textBody);

  res.json({
    recipientEmail: report.studentEmail ?? null,
    subject,
    textBody,
    htmlBody,
    emailStatus: report.emailStatus,
  });
});

// POST /api/monthly-reports/students/:studentKey/send
router.post('/students/:studentKey/send', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { periodKey } = parsePeriod(req.body ?? req.query);
  const studentKey = decodeURIComponent(String(req.params.studentKey));
  const forceResend = Boolean(req.body?.forceResend);

  const report = await StudentMonthlyReportModel.findOne({
    userId,
    periodKey,
    studentKey,
  });

  if (!report) {
    res.status(404).json({ error: 'Student monthly report not found' });
    return;
  }

  try {
    const outcome = await monthlyEmailService.sendStudentMonthlyEmail(report, { forceResend });
    await monthlyEmailService.refreshRunEmailStats(userId, periodKey);
    res.json({
      ok: outcome === 'SENT',
      outcome,
      emailStatus: report.emailStatus,
      gmailMessageId: report.gmailMessageId,
      error: report.emailError,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to send student report email',
    });
  }
});

// POST /api/monthly-reports/emails/dispatch
router.post('/emails/dispatch', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { periodKey } = parsePeriod(req.body ?? {});
  const onlyFailedStudents = Boolean(req.body?.onlyFailedStudents);

  try {
    const result = await monthlyEmailService.dispatchMonthlyEmailsForPeriod(userId, periodKey, {
      onlyFailedStudents,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Monthly email dispatch failed',
    });
  }
});

// POST /api/monthly-reports/teacher-email/send
router.post('/teacher-email/send', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const { periodKey } = parsePeriod(req.body ?? {});
  const forceResend = Boolean(req.body?.forceResend ?? true);

  const run = await MonthlyReportRunModel.findOne({ userId, periodKey });
  if (!run) {
    res.status(404).json({ error: `No report generated for ${periodKey}` });
    return;
  }

  try {
    const outcome = await monthlyEmailService.sendTeacherSummaryEmail(run, { forceResend });
    res.json({
      ok: outcome === 'SENT',
      outcome,
      teacherEmailStatus: run.teacherEmailStatus,
      teacherEmailRecipients: run.teacherEmailRecipients,
      error: run.teacherEmailError,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to send teacher summary email',
    });
  }
});

// PATCH /api/monthly-reports/settings
router.patch('/settings', async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const {
    monthlyStudentEmailsEnabled,
    monthlyTeacherEmailsEnabled,
    monthlyTeacherRecipients,
  } = req.body as {
    monthlyStudentEmailsEnabled?: boolean;
    monthlyTeacherEmailsEnabled?: boolean;
    monthlyTeacherRecipients?: string[];
  };

  const update: Record<string, unknown> = {};
  if (typeof monthlyStudentEmailsEnabled === 'boolean') {
    update.monthlyStudentEmailsEnabled = monthlyStudentEmailsEnabled;
  }
  if (typeof monthlyTeacherEmailsEnabled === 'boolean') {
    update.monthlyTeacherEmailsEnabled = monthlyTeacherEmailsEnabled;
  }
  if (Array.isArray(monthlyTeacherRecipients)) {
    const valid = monthlyTeacherRecipients
      .map((s) => String(s).trim().toLowerCase())
      .filter((s) => isValidEmail(s));
    update.monthlyTeacherRecipients = valid;
  }

  const settings = await AutomationSettingsModel.findOneAndUpdate(
    { userId },
    { $set: update },
    { new: true, upsert: true }
  ).lean();

  res.json({
    ok: true,
    settings: {
      monthlyStudentEmailsEnabled: settings.monthlyStudentEmailsEnabled,
      monthlyTeacherEmailsEnabled: settings.monthlyTeacherEmailsEnabled,
      monthlyTeacherRecipients: settings.monthlyTeacherRecipients,
    },
  });
});

export default router;
