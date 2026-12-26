import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../app';
import { QueueService } from '../services/queueService';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { CourseworkKind, SubmissionState } from '@autograde/shared';
import {
  AutomationSettingsModel,
  CourseModel,
  CourseworkModel,
  MonthlyReportRunModel,
  QuizResponseModel,
  StudentModel,
  StudentMonthlyReportModel,
  SubmissionModel,
  UserModel,
} from '../models';
import {
  getMonthRangeIST,
  getPreviousCalendarMonthIST,
  monthlyReportService,
} from '../services/monthlyReportService';
import {
  buildStudentMonthlyEmailContent,
  buildTeacherMonthlyEmailContent,
  monthlyEmailService,
} from '../services/monthlyEmailService';
import {
  generateOverallReportCsv,
  generateOverallReportPdf,
  generateStudentReportPdf,
} from '../services/monthlyReportPdfService';
import { recoverMissedMonthlyReports } from '../services/monthlyReportScheduler';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([
    UserModel.deleteMany({}),
    AutomationSettingsModel.deleteMany({}),
    CourseModel.deleteMany({}),
    CourseworkModel.deleteMany({}),
    StudentModel.deleteMany({}),
    SubmissionModel.deleteMany({}),
    QuizResponseModel.deleteMany({}),
    MonthlyReportRunModel.deleteMany({}),
    StudentMonthlyReportModel.deleteMany({}),
  ]);
});

describe('Monthly Reporting Automation', () => {
  it('calculates previous calendar month accurately in Asia/Kolkata', () => {
    // Jan 1, 2027 00:05 IST -> December 2026
    const jan1 = new Date('2027-01-01T00:05:00+05:30');
    expect(getPreviousCalendarMonthIST(jan1)).toEqual({
      year: 2026,
      month: 12,
      periodKey: '2026-12',
      periodLabel: 'December 2026',
    });

    // Feb 1, 2027 00:05 IST -> January 2027
    const feb1 = new Date('2027-02-01T00:05:00+05:30');
    expect(getPreviousCalendarMonthIST(feb1)).toEqual({
      year: 2027,
      month: 1,
      periodKey: '2027-01',
      periodLabel: 'January 2027',
    });

    // Mar 1, 2027 00:05 IST -> February 2027
    const mar1 = new Date('2027-03-01T00:05:00+05:30');
    expect(getPreviousCalendarMonthIST(mar1)).toEqual({
      year: 2027,
      month: 2,
      periodKey: '2027-02',
      periodLabel: 'February 2027',
    });

    const { start, end } = getMonthRangeIST(2026, 12);
    expect(start.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-12-31T18:30:00.000Z');
  });

  it('computes multi-course individual and overall reports, distinguishes ungraded vs missing, and prevents duplicates', async () => {
    const user = await UserModel.create({
      email: 'teacher@school.edu',
      name: 'Pranav Sir',
      role: 'TEACHER',
    });
    await AutomationSettingsModel.create({ userId: user._id });

    const course1 = await CourseModel.create({
      userId: user._id,
      googleCourseId: 'c1',
      name: 'AI & ML',
      ownerId: 't1',
    });
    const course2 = await CourseModel.create({
      userId: user._id,
      googleCourseId: 'c2',
      name: 'Data Science',
      ownerId: 't1',
    });

    // Rahul enrolled in both courses; Priya in course 1
    await StudentModel.create([
      {
        userId: user._id,
        courseId: course1._id,
        googleCourseId: 'c1',
        googleStudentId: 's-rahul-1',
        email: 'rahul@example.com',
        fullName: 'Rahul Sharma',
      },
      {
        userId: user._id,
        courseId: course2._id,
        googleCourseId: 'c2',
        googleStudentId: 's-rahul-2',
        email: 'rahul@example.com',
        fullName: 'Rahul Sharma',
      },
      {
        userId: user._id,
        courseId: course1._id,
        googleCourseId: 'c1',
        googleStudentId: 's-priya-1',
        email: 'priya@example.com',
        fullName: 'Priya Verma',
      },
    ]);

    const decDate = new Date('2026-12-15T10:00:00+05:30');
    const a1 = await CourseworkModel.create({
      userId: user._id,
      courseId: course1._id,
      googleCourseId: 'c1',
      googleCourseWorkId: 'cw-a1',
      title: 'Assignment 1',
      kind: CourseworkKind.ASSIGNMENT,
      maxPoints: 10,
      dueDate: decDate,
    });
    const a2 = await CourseworkModel.create({
      userId: user._id,
      courseId: course2._id,
      googleCourseId: 'c2',
      googleCourseWorkId: 'cw-a2',
      title: 'Assignment 2',
      kind: CourseworkKind.ASSIGNMENT,
      maxPoints: 20,
      dueDate: decDate,
    });
    const q1 = await CourseworkModel.create({
      userId: user._id,
      courseId: course1._id,
      googleCourseId: 'c1',
      googleCourseWorkId: 'cw-q1',
      title: 'Quiz 1',
      kind: CourseworkKind.GOOGLE_FORMS_QUIZ,
      maxPoints: 40,
      dueDate: decDate,
    });

    // Rahul: a1 graded 10/10, a2 submitted ungraded (must NOT count as 0 or missing!), q1 30/40
    await SubmissionModel.create([
      {
        userId: user._id,
        courseId: course1._id,
        courseworkId: a1._id,
        googleCourseId: 'c1',
        googleCourseWorkId: 'cw-a1',
        googleSubmissionId: 'sub1',
        studentId: 's-rahul-1',
        studentEmail: 'rahul@example.com',
        studentName: 'Rahul Sharma',
        submissionState: SubmissionState.TURNED_IN,
        maxPoints: 10,
        obtainedPoints: 10,
        assignedGrade: 10,
        submittedAt: decDate,
      },
      {
        userId: user._id,
        courseId: course2._id,
        courseworkId: a2._id,
        googleCourseId: 'c2',
        googleCourseWorkId: 'cw-a2',
        googleSubmissionId: 'sub2',
        studentId: 's-rahul-2',
        studentEmail: 'rahul@example.com',
        studentName: 'Rahul Sharma',
        submissionState: SubmissionState.TURNED_IN,
        maxPoints: 20,
        submittedAt: decDate,
      },
    ]);

    await QuizResponseModel.create({
      userId: user._id,
      courseId: course1._id,
      courseworkId: q1._id,
      googleCourseId: 'c1',
      googleCourseWorkId: 'cw-q1',
      studentId: 's-rahul-1',
      studentEmail: 'rahul@example.com',
      studentName: 'Rahul Sharma',
      obtainedPoints: 30,
      maxPoints: 40,
      percentage: 75,
      scoreSource: 'GOOGLE_FORMS_API',
      retrievedAt: decDate,
      isFinal: true,
    });

    // Priya: a1 missing (NEW), q1 36/40
    await QuizResponseModel.create({
      userId: user._id,
      courseId: course1._id,
      courseworkId: q1._id,
      googleCourseId: 'c1',
      googleCourseWorkId: 'cw-q1',
      studentId: 's-priya-1',
      studentEmail: 'priya@example.com',
      studentName: 'Priya Verma',
      obtainedPoints: 36,
      maxPoints: 40,
      percentage: 90,
      scoreSource: 'GOOGLE_FORMS_API',
      retrievedAt: decDate,
      isFinal: true,
    });

    const first = await monthlyReportService.generateMonthlyReport(user._id, 2026, 12, {
      trigger: 'MANUAL',
    });
    expect(first.reused).toBe(false);
    expect(first.studentReports).toHaveLength(2);

    const rahul = first.studentReports.find((s) => s.studentEmail === 'rahul@example.com')!;
    expect(rahul.courseNames).toHaveLength(2);
    expect(rahul.assignments.totalAssigned).toBe(2);
    expect(rahul.assignments.submitted).toBe(2);
    expect(rahul.assignments.graded).toBe(1);
    expect(rahul.assignments.submittedNotGraded).toBe(1);
    expect(rahul.assignments.missing).toBe(0);
    expect(rahul.assignments.completionPercentage).toBe(100);
    // Average percentage excludes ungraded a2: 10/10 = 100%
    expect(rahul.assignments.averagePercentage).toBe(100);
    expect(rahul.quizzes.averagePercentage).toBe(75);
    expect(rahul.previousMonthComparison.available).toBe(false);

    const priya = first.studentReports.find((s) => s.studentEmail === 'priya@example.com')!;
    expect(priya.assignments.totalAssigned).toBe(1);
    expect(priya.assignments.missing).toBe(1);
    expect(priya.assignments.completionPercentage).toBe(0);
    expect(priya.quizzes.averagePercentage).toBe(90);

    // Duplicate prevention on second call without forceRegenerate
    const second = await monthlyReportService.generateMonthlyReport(user._id, 2026, 12);
    expect(second.reused).toBe(true);

    // Privacy check: Rahul's email never mentions Priya
    const rahulEmail = buildStudentMonthlyEmailContent(rahul, 'Pranav Sir');
    expect(rahulEmail.subject).toBe('Your Monthly Academic Performance Report — December 2026');
    expect(rahulEmail.textBody).toContain('Rahul Sharma');
    expect(rahulEmail.textBody).not.toContain('Priya');

    // Teacher email includes class-wide info
    const teacherEmail = buildTeacherMonthlyEmailContent(first.run, 'Pranav Sir');
    expect(teacherEmail.textBody).toContain('Total Enrolled Students: 2');
    expect(teacherEmail.textBody).toContain('Priya Verma');

    // PDF & CSV exports
    const overallPdf = await generateOverallReportPdf(first.run);
    expect(overallPdf.subarray(0, 4).toString()).toBe('%PDF');
    const studentPdf = await generateStudentReportPdf(rahul);
    expect(studentPdf.subarray(0, 4).toString()).toBe('%PDF');
    const csv = generateOverallReportCsv(first.run);
    expect(csv).toContain('Rahul Sharma');
    expect(csv).toContain('Priya Verma');
  });

  it('tracks Gmail delivery confirmation, prevents duplicate sends, and resends failed emails', async () => {
    const user = await UserModel.create({
      email: 'teacher@school.edu',
      name: 'Pranav Sir',
      role: 'TEACHER',
    });
    await AutomationSettingsModel.create({ userId: user._id });

    const course = await CourseModel.create({
      userId: user._id,
      googleCourseId: 'c1',
      name: 'Python',
      ownerId: 't1',
    });

    await StudentModel.create([
      {
        userId: user._id,
        courseId: course._id,
        googleCourseId: 'c1',
        googleStudentId: 's1',
        email: 's1@example.com',
        fullName: 'Student One',
      },
      {
        userId: user._id,
        courseId: course._id,
        googleCourseId: 'c1',
        googleStudentId: 's2',
        email: 's2@example.com',
        fullName: 'Student Two',
      },
    ]);

    await monthlyReportService.generateMonthlyReport(user._id, 2026, 12);

    let callCount = 0;
    const mockGmail = {
      users: {
        messages: {
          send: vi.fn(async () => {
            callCount++;
            // Fail the 2nd student on first pass, succeed on all others
            if (callCount === 2) {
              throw new Error('Temporary Gmail quota error');
            }
            return { data: { id: `msg-${callCount}` } };
          }),
        },
      },
    };

    const firstDispatch = await monthlyEmailService.dispatchMonthlyEmailsForPeriod(
      user._id,
      '2026-12',
      { gmailOverride: mockGmail as never, senderEmailOverride: 'teacher@school.edu' }
    );

    expect(firstDispatch.studentSent).toBe(1);
    expect(firstDispatch.studentFailed).toBe(1);
    expect(firstDispatch.teacherOutcome).toBe('SENT');

    // Resend failed only — should send ONLY to the 1 failed student, NOT duplicate the already-sent one
    const resend = await monthlyEmailService.dispatchMonthlyEmailsForPeriod(user._id, '2026-12', {
      onlyFailedStudents: true,
      gmailOverride: mockGmail as never,
      senderEmailOverride: 'teacher@school.edu',
    });
    expect(resend.studentSent).toBe(1);
    expect(resend.studentFailed).toBe(0);

    const updatedReports = await StudentMonthlyReportModel.find({
      userId: user._id,
      periodKey: '2026-12',
    }).lean();
    expect(updatedReports.every((r) => r.emailStatus === 'SENT')).toBe(true);
  });

  it('recovers missed monthly reports on the 1st of the month in Asia/Kolkata', async () => {
    const user = await UserModel.create({
      email: 'teacher@school.edu',
      name: 'Pranav Sir',
      role: 'TEACHER',
    });
    await AutomationSettingsModel.create({ userId: user._id });

    // Simulate backend starting on Jan 1, 2027 08:00 IST with no December 2026 report yet
    await recoverMissedMonthlyReports(new Date('2027-01-01T08:00:00+05:30'));

    // Wait briefly for in-process queue fallback
    await new Promise((r) => setTimeout(r, 150));

    const run = await MonthlyReportRunModel.findOne({
      userId: user._id,
      periodKey: '2026-12',
    }).lean();
    expect(run).not.toBeNull();
    expect(run?.periodLabel).toBe('December 2026');
  });

  it('registers BullMQ persistent job scheduler for 1st of month in Asia/Kolkata', async () => {
    const qs = new QueueService();
    const upsertJobScheduler = vi.fn(async () => ({}));
    (qs as unknown as { queues: Map<string, unknown> }).queues.set('monthly-report', {
      upsertJobScheduler,
    });

    await qs.ensureMonthlyReportScheduler();

    expect(upsertJobScheduler).toHaveBeenCalledTimes(1);
    expect(upsertJobScheduler).toHaveBeenCalledWith(
      'monthly-report-ist',
      { pattern: '5 0 1 * *', tz: 'Asia/Kolkata' },
      { name: 'monthly-report-tick', data: { userId: 'ALL', trigger: 'SCHEDULED' } }
    );
  });

  it('sends teacher summary to configured recipients and protects all monthly-reports endpoints', async () => {
    const user = await UserModel.create({
      email: 'teacher@school.edu',
      name: 'Pranav Sir',
      role: 'TEACHER',
    });
    await AutomationSettingsModel.create({
      userId: user._id,
      monthlyTeacherRecipients: ['hod@school.edu', 'principal@school.edu'],
    });
    const { run } = await monthlyReportService.generateMonthlyReport(user._id, 2026, 12);

    const mockSend = vi.fn(async () => ({ data: { id: 'teacher-msg-1' } }));
    const mockGmail = { users: { messages: { send: mockSend } } };
    const outcome = await monthlyEmailService.sendTeacherSummaryEmail(run, {
      gmail: mockGmail as never,
      senderEmail: 'teacher@school.edu',
    });

    expect(outcome).toBe('SENT');
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(run.teacherEmailRecipients).toEqual(['hod@school.edu', 'principal@school.edu']);

    // Verify all monthly report routes require authentication (no public/student access)
    const app = createApp();
    const r1 = await request(app).get('/api/monthly-reports/overall');
    expect(r1.status).toBe(401);
    const r2 = await request(app).get('/api/monthly-reports/overall/pdf');
    expect(r2.status).toBe(401);
    const r3 = await request(app).get('/api/monthly-reports/overall/csv');
    expect(r3.status).toBe(401);
    const r4 = await request(app).get('/api/monthly-reports/students/rahul%40example.com/pdf');
    expect(r4.status).toBe(401);
  });
});
