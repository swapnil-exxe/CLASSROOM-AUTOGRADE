import mongoose from 'mongoose';
import { CourseworkKind, SubmissionState } from '@autograde/shared';
import {
  CourseModel,
  CourseworkModel,
  IMonthlyReportRun,
  IMonthlyStudentSnapshotBrief,
  IOverallMonthlySnapshot,
  IStudentMonthlyAssignmentItem,
  IStudentMonthlyQuizItem,
  IStudentMonthlyReport,
  MonthlyAssignmentItemStatus,
  MonthlyReportRunModel,
  QuizResponseModel,
  StudentModel,
  StudentMonthlyReportModel,
  SubmissionModel,
} from '../models';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatPeriodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function formatPeriodLabel(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1] ?? 'Month'} ${year}`;
}

/**
 * Extracts year, month (1-12), and day in Asia/Kolkata timezone.
 */
export function getISTDateParts(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
  };
}

/**
 * Returns the previous calendar month relative to the given date in Asia/Kolkata.
 * Example: Jan 1 2027 IST -> { year: 2026, month: 12, periodKey: '2026-12', periodLabel: 'December 2026' }
 */
export function getPreviousCalendarMonthIST(referenceDate: Date = new Date()): {
  year: number;
  month: number;
  periodKey: string;
  periodLabel: string;
} {
  const ist = getISTDateParts(referenceDate);
  let year = ist.year;
  let month = ist.month - 1;
  if (month === 0) {
    month = 12;
    year -= 1;
  }
  return {
    year,
    month,
    periodKey: formatPeriodKey(year, month),
    periodLabel: formatPeriodLabel(year, month),
  };
}

export function getPreviousPeriod(year: number, month: number): { year: number; month: number; periodKey: string } {
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  return { year: prevYear, month: prevMonth, periodKey: formatPeriodKey(prevYear, prevMonth) };
}

/**
 * Returns exact UTC Date boundaries for a calendar month in Asia/Kolkata (+05:30).
 */
export function getMonthRangeIST(year: number, month: number): { start: Date; end: Date } {
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const start = new Date(`${year}-${String(month).padStart(2, '0')}-01T00:00:00.000+05:30`);
  const end = new Date(`${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00.000+05:30`);
  return { start, end };
}

export function getNextScheduledReportDateIST(referenceDate: Date = new Date()): Date {
  const ist = getISTDateParts(referenceDate);
  const nextMonth = ist.month === 12 ? 1 : ist.month + 1;
  const nextYear = ist.month === 12 ? ist.year + 1 : ist.year;
  return new Date(`${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:05:00.000+05:30`);
}

function inRange(date: Date | undefined | null, start: Date, end: Date): boolean {
  if (!date) return false;
  const t = new Date(date).getTime();
  return t >= start.getTime() && t < end.getTime();
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function buildPersonalizedSummary(params: {
  studentName: string;
  periodLabel: string;
  completionPercentage: number;
  missingCount: number;
  quizAverage: number | null;
  trend: 'IMPROVED' | 'DECLINED' | 'STABLE' | 'UNAVAILABLE';
}): string {
  const parts: string[] = [];
  if (params.completionPercentage >= 90 && params.missingCount === 0) {
    parts.push(`Excellent consistency in ${params.periodLabel} with all assigned work completed.`);
  } else if (params.completionPercentage >= 70) {
    parts.push(
      `Good progress in ${params.periodLabel}${
        params.missingCount > 0 ? ` — ${params.missingCount} assignment(s) remain pending.` : '.'
      }`
    );
  } else if (params.missingCount > 0) {
    parts.push(
      `Needs attention in ${params.periodLabel}: ${params.missingCount} assignment(s) were not submitted.`
    );
  } else {
    parts.push(`Academic activity for ${params.periodLabel} is summarized above.`);
  }

  if (params.quizAverage !== null) {
    parts.push(`Quiz average stands at ${params.quizAverage}%.`);
  }
  if (params.trend === 'IMPROVED') {
    parts.push('Performance improved compared to the previous month.');
  } else if (params.trend === 'DECLINED') {
    parts.push('Performance dipped compared to the previous month; focus on upcoming submissions.');
  }
  return parts.join(' ');
}

export class MonthlyReportService {
  /**
   * Generates (or returns existing, unless forceRegenerate=true) monthly reports for a given user and period.
   * Enforces idempotency via unique (userId, periodKey) on MonthlyReportRunModel.
   */
  async generateMonthlyReport(
    userId: mongoose.Types.ObjectId | string,
    year: number,
    month: number,
    options: { trigger?: 'SCHEDULED' | 'MANUAL'; forceRegenerate?: boolean } = {}
  ): Promise<{ run: IMonthlyReportRun; studentReports: IStudentMonthlyReport[]; reused: boolean }> {
    const uid = new mongoose.Types.ObjectId(String(userId));
    const periodKey = formatPeriodKey(year, month);
    const periodLabel = formatPeriodLabel(year, month);
    const trigger = options.trigger ?? 'MANUAL';

    const existingRun = await MonthlyReportRunModel.findOne({ userId: uid, periodKey });
    if (existingRun && existingRun.status === 'COMPLETED' && !options.forceRegenerate) {
      const existingStudents = await StudentMonthlyReportModel.find({ userId: uid, periodKey })
        .sort({ studentName: 1 })
        .lean();
      return {
        run: existingRun,
        studentReports: existingStudents as unknown as IStudentMonthlyReport[],
        reused: true,
      };
    }

    const run =
      existingRun ??
      (await MonthlyReportRunModel.findOneAndUpdate(
        { userId: uid, periodKey },
        {
          $setOnInsert: {
            userId: uid,
            year,
            month,
            periodKey,
            periodLabel,
            timezone: 'Asia/Kolkata',
            trigger,
            status: 'GENERATING',
          },
        },
        { upsert: true, new: true }
      ));

    if (!run) {
      throw new Error('Failed to initialize monthly report run');
    }

    run.status = 'GENERATING';
    run.errorMessage = undefined;
    await run.save();

    try {
      const { start, end } = getMonthRangeIST(year, month);
      const prev = getPreviousPeriod(year, month);

      const [
        courses,
        students,
        allCoursework,
        allSubmissions,
        allQuizResponses,
        prevStudentReports,
        prevRun,
        ytdStudentReports,
        recentRuns,
      ] = await Promise.all([
        CourseModel.find({ userId: uid }).lean(),
        StudentModel.find({ userId: uid, isRemovedFromCourse: { $ne: true } }).lean(),
        CourseworkModel.find({ userId: uid, state: 'PUBLISHED' }).lean(),
        SubmissionModel.find({ userId: uid }).lean(),
        QuizResponseModel.find({ userId: uid }).lean(),
        StudentMonthlyReportModel.find({ userId: uid, periodKey: prev.periodKey }).lean(),
        MonthlyReportRunModel.findOne({ userId: uid, periodKey: prev.periodKey }).lean(),
        StudentMonthlyReportModel.find({
          userId: uid,
          year,
          month: { $lt: month },
        }).lean(),
        MonthlyReportRunModel.find({ userId: uid, status: { $in: ['COMPLETED', 'PARTIAL_FAILURE'] } })
          .sort({ year: 1, month: 1 })
          .limit(12)
          .lean(),
      ]);

      const courseMap = new Map(courses.map((c) => [String(c._id), c]));

      // Index submissions and quiz responses for fast lookup
      const subByCwAndStudent = new Map<string, (typeof allSubmissions)[number]>();
      const subDatesByCw = new Map<string, Date[]>();
      for (const s of allSubmissions) {
        const key = `${String(s.courseworkId)}:${s.studentId}`;
        subByCwAndStudent.set(key, s);
        const ts = s.submittedAt ?? s.classroomUpdateTime ?? s.updatedAt;
        if (ts) {
          const list = subDatesByCw.get(String(s.courseworkId)) ?? [];
          list.push(ts);
          subDatesByCw.set(String(s.courseworkId), list);
        }
      }

      const quizByCwAndStudent = new Map<string, (typeof allQuizResponses)[number]>();
      const quizDatesByCw = new Map<string, Date[]>();
      for (const q of allQuizResponses) {
        const key = `${String(q.courseworkId)}:${q.studentId}`;
        quizByCwAndStudent.set(key, q);
        if (q.retrievedAt) {
          const list = quizDatesByCw.get(String(q.courseworkId)) ?? [];
          list.push(q.retrievedAt);
          quizDatesByCw.set(String(q.courseworkId), list);
        }
      }

      // Filter coursework belonging to the reporting month without double-counting
      const seenCwIds = new Set<string>();
      const monthlyAssignments: typeof allCoursework = [];
      const monthlyQuizzes: typeof allCoursework = [];

      for (const cw of allCoursework) {
        const cwKey = `${cw.googleCourseId}:${cw.googleCourseWorkId}`;
        if (seenCwIds.has(cwKey)) continue;

        const cwIdStr = String(cw._id);
        const hasActivityInMonth =
          (subDatesByCw.get(cwIdStr) ?? []).some((d) => inRange(d, start, end)) ||
          (quizDatesByCw.get(cwIdStr) ?? []).some((d) => inRange(d, start, end));

        const matchesDate = cw.dueDate
          ? inRange(cw.dueDate, start, end)
          : inRange(cw.createdAt, start, end);

        if (!matchesDate && !hasActivityInMonth) continue;

        seenCwIds.add(cwKey);
        if (
          cw.kind === CourseworkKind.QUIZ_ASSIGNMENT ||
          cw.kind === CourseworkKind.GOOGLE_FORMS_QUIZ
        ) {
          monthlyQuizzes.push(cw);
        } else {
          monthlyAssignments.push(cw);
        }
      }

      // Group enrolled students by canonical key (email if available, else googleStudentId)
      // so students enrolled in multiple courses get a unified, non-duplicated report.
      const studentGroups = new Map<
        string,
        {
          studentKey: string;
          studentName: string;
          studentEmail?: string;
          googleStudentIds: Set<string>;
          courseIds: Set<string>;
          courseNames: Set<string>;
          courseStudentPairs: Array<{ courseId: string; googleStudentId: string }>;
        }
      >();

      for (const st of students) {
        const canonical = st.email ? st.email.toLowerCase().trim() : st.googleStudentId;
        const courseName = courseMap.get(String(st.courseId))?.name ?? 'Unknown Course';
        const existing = studentGroups.get(canonical);
        if (existing) {
          existing.googleStudentIds.add(st.googleStudentId);
          existing.courseIds.add(String(st.courseId));
          existing.courseNames.add(courseName);
          existing.courseStudentPairs.push({
            courseId: String(st.courseId),
            googleStudentId: st.googleStudentId,
          });
          if (!existing.studentEmail && st.email) existing.studentEmail = st.email;
        } else {
          studentGroups.set(canonical, {
            studentKey: canonical,
            studentName: st.fullName,
            studentEmail: st.email,
            googleStudentIds: new Set([st.googleStudentId]),
            courseIds: new Set([String(st.courseId)]),
            courseNames: new Set([courseName]),
            courseStudentPairs: [
              { courseId: String(st.courseId), googleStudentId: st.googleStudentId },
            ],
          });
        }
      }

      const prevStudentMap = new Map(prevStudentReports.map((r) => [r.studentKey, r]));
      const ytdByStudent = new Map<string, typeof ytdStudentReports>();
      for (const r of ytdStudentReports) {
        const arr = ytdByStudent.get(r.studentKey) ?? [];
        arr.push(r);
        ytdByStudent.set(r.studentKey, arr);
      }

      const generatedStudents: IStudentMonthlyReport[] = [];
      const studentBriefs: IMonthlyStudentSnapshotBrief[] = [];

      let overallSubmissions = 0;
      let overallCompletedAssignments = 0;
      let overallMissingAssignments = 0;
      let overallUngradedAssignments = 0;
      let overallAssignedSlots = 0;
      let overallQuizAttempts = 0;
      let overallQuizObtained = 0;
      let overallQuizPossible = 0;

      const studentsImproved: IOverallMonthlySnapshot['studentsImproved'] = [];
      const studentsDeclined: IOverallMonthlySnapshot['studentsDeclined'] = [];
      const studentsNeedingAttention: IOverallMonthlySnapshot['studentsNeedingAttention'] = [];
      const studentsWithMissingAssignments: IOverallMonthlySnapshot['studentsWithMissingAssignments'] = [];
      const studentsWithPendingGrading: IOverallMonthlySnapshot['studentsWithPendingGrading'] = [];

      for (const group of studentGroups.values()) {
        // Assignments for courses this student is enrolled in
        const assignmentItems: IStudentMonthlyAssignmentItem[] = [];
        let aAssigned = 0;
        let aSubmitted = 0;
        let aGraded = 0;
        let aMissing = 0;
        let aUngraded = 0;
        let aReturned = 0;
        let aResubmission = 0;
        let aObtained = 0;
        let aPossible = 0;

        for (const cw of monthlyAssignments) {
          const courseIdStr = String(cw.courseId);
          const pair = group.courseStudentPairs.find((p) => p.courseId === courseIdStr);
          if (!pair) continue;

          aAssigned++;
          overallAssignedSlots++;

          const sub = subByCwAndStudent.get(`${String(cw._id)}:${pair.googleStudentId}`);
          const courseName = courseMap.get(courseIdStr)?.name ?? 'Course';
          const numericGrade = sub ? (sub.obtainedPoints ?? sub.assignedGrade ?? null) : null;

          let itemStatus: MonthlyAssignmentItemStatus = 'NOT_SUBMITTED';
          if (!sub || sub.submissionState === SubmissionState.NEW || sub.submissionState === SubmissionState.CREATED) {
            itemStatus = 'NOT_SUBMITTED';
            aMissing++;
            overallMissingAssignments++;
          } else if (sub.submissionState === SubmissionState.RECLAIMED_BY_STUDENT) {
            itemStatus = 'RESUBMISSION_REQUIRED';
            aResubmission++;
            aMissing++;
            overallMissingAssignments++;
          } else if (sub.submissionState === SubmissionState.RETURNED) {
            itemStatus = 'RETURNED';
            aSubmitted++;
            aReturned++;
            overallSubmissions++;
            if (numericGrade !== null && numericGrade !== undefined) {
              aGraded++;
              overallCompletedAssignments++;
              aObtained += numericGrade;
              aPossible += cw.maxPoints;
            } else {
              aUngraded++;
              overallUngradedAssignments++;
            }
          } else if (sub.submissionState === SubmissionState.TURNED_IN) {
            aSubmitted++;
            overallSubmissions++;
            if (numericGrade !== null && numericGrade !== undefined) {
              itemStatus = 'GRADED';
              aGraded++;
              overallCompletedAssignments++;
              aObtained += numericGrade;
              aPossible += cw.maxPoints;
            } else {
              itemStatus = 'SUBMITTED_UNGRADED';
              aUngraded++;
              overallUngradedAssignments++;
            }
          }

          assignmentItems.push({
            courseworkId: String(cw._id),
            googleCourseWorkId: cw.googleCourseWorkId,
            title: cw.title,
            courseName,
            status: itemStatus,
            late: Boolean(sub?.late),
            obtainedMarks: numericGrade ?? undefined,
            maxMarks: cw.maxPoints,
            submittedAt: sub?.submittedAt ?? sub?.classroomUpdateTime,
          });
        }

        const assignmentCompletionPct = aAssigned > 0 ? round1((aSubmitted / aAssigned) * 100) : 0;
        const assignmentAvgPct = aPossible > 0 ? round1((aObtained / aPossible) * 100) : null;

        // Quizzes for courses this student is enrolled in
        const quizItems: IStudentMonthlyQuizItem[] = [];
        let qConducted = 0;
        let qAttempted = 0;
        let qObtained = 0;
        let qPossible = 0;

        for (const cw of monthlyQuizzes) {
          const courseIdStr = String(cw.courseId);
          const pair = group.courseStudentPairs.find((p) => p.courseId === courseIdStr);
          if (!pair) continue;

          qConducted++;
          const qr = quizByCwAndStudent.get(`${String(cw._id)}:${pair.googleStudentId}`);
          const sub = subByCwAndStudent.get(`${String(cw._id)}:${pair.googleStudentId}`);
          const courseName = courseMap.get(courseIdStr)?.name ?? 'Course';

          const gradeFromQr = qr && qr.obtainedPoints != null && qr.isFinal ? qr.obtainedPoints : null;
          const gradeFromSub = sub && sub.assignedGrade != null ? sub.assignedGrade : null;
          const obtained = gradeFromQr ?? gradeFromSub;
          const maxMarks = qr?.maxPoints ?? cw.maxPoints;

          if (obtained !== null && obtained !== undefined) {
            qAttempted++;
            overallQuizAttempts++;
            qObtained += obtained;
            qPossible += maxMarks;
            overallQuizObtained += obtained;
            overallQuizPossible += maxMarks;
            const pct = maxMarks > 0 ? round1((obtained / maxMarks) * 100) : 0;
            quizItems.push({
              courseworkId: String(cw._id),
              googleCourseWorkId: cw.googleCourseWorkId,
              title: cw.title,
              courseName,
              status: 'ATTEMPTED',
              obtainedMarks: obtained,
              maxMarks,
              percentage: pct,
              retrievedAt: qr?.retrievedAt ?? sub?.submittedAt,
            });
          } else if (
            sub &&
            (sub.submissionState === SubmissionState.TURNED_IN ||
              sub.submissionState === SubmissionState.RETURNED)
          ) {
            qAttempted++;
            overallQuizAttempts++;
            quizItems.push({
              courseworkId: String(cw._id),
              googleCourseWorkId: cw.googleCourseWorkId,
              title: cw.title,
              courseName,
              status: 'UNGRADED',
              maxMarks,
              retrievedAt: sub.submittedAt ?? sub.classroomUpdateTime,
            });
          } else {
            quizItems.push({
              courseworkId: String(cw._id),
              googleCourseWorkId: cw.googleCourseWorkId,
              title: cw.title,
              courseName,
              status: 'NOT_ATTEMPTED',
              maxMarks,
            });
          }
        }

        const quizAvgPct = qPossible > 0 ? round1((qObtained / qPossible) * 100) : null;

        // Previous month comparison
        const prevReport = prevStudentMap.get(group.studentKey);
        let trend: 'IMPROVED' | 'DECLINED' | 'STABLE' | 'UNAVAILABLE' = 'UNAVAILABLE';
        let assignmentCompletionDelta: number | undefined;
        let quizAverageDelta: number | undefined;

        if (prevReport) {
          assignmentCompletionDelta = round1(
            assignmentCompletionPct - prevReport.assignments.completionPercentage
          );
          if (quizAvgPct !== null && prevReport.quizzes.averagePercentage !== null) {
            quizAverageDelta = round1(quizAvgPct - prevReport.quizzes.averagePercentage);
          }
          const primaryDelta = quizAverageDelta ?? assignmentCompletionDelta;
          if (primaryDelta >= 3) trend = 'IMPROVED';
          else if (primaryDelta <= -3) trend = 'DECLINED';
          else trend = 'STABLE';
        }

        // Year-to-date calculation (previous months in same year + current month)
        const priorYtd = ytdByStudent.get(group.studentKey) ?? [];
        const ytdAssigned =
          priorYtd.reduce((acc, r) => acc + r.assignments.totalAssigned, 0) + aAssigned;
        const ytdSubmitted =
          priorYtd.reduce((acc, r) => acc + r.assignments.submitted, 0) + aSubmitted;
        const ytdQuizAttempted =
          priorYtd.reduce((acc, r) => acc + r.quizzes.attempted, 0) + qAttempted;
        const ytdQuizObt =
          priorYtd.reduce((acc, r) => acc + r.quizzes.totalObtainedMarks, 0) + qObtained;
        const ytdQuizPoss =
          priorYtd.reduce((acc, r) => acc + r.quizzes.totalPossibleMarks, 0) + qPossible;

        const ytdCompletionPct = ytdAssigned > 0 ? round1((ytdSubmitted / ytdAssigned) * 100) : 0;
        const ytdQuizAvgPct = ytdQuizPoss > 0 ? round1((ytdQuizObt / ytdQuizPoss) * 100) : null;

        const summaryText = buildPersonalizedSummary({
          studentName: group.studentName,
          periodLabel,
          completionPercentage: assignmentCompletionPct,
          missingCount: aMissing,
          quizAverage: quizAvgPct,
          trend,
        });

        const idempotencyKey = `${uid}:MONTHLY_STUDENT:${periodKey}:${group.studentKey}`;

        const doc = await StudentMonthlyReportModel.findOneAndUpdate(
          { userId: uid, periodKey, studentKey: group.studentKey },
          {
            $set: {
              reportRunId: run._id,
              year,
              month,
              periodLabel,
              googleStudentIds: Array.from(group.googleStudentIds),
              studentName: group.studentName,
              studentEmail: group.studentEmail,
              courseNames: Array.from(group.courseNames),
              courseIds: Array.from(group.courseIds),
              assignments: {
                totalAssigned: aAssigned,
                submitted: aSubmitted,
                graded: aGraded,
                missing: aMissing,
                submittedNotGraded: aUngraded,
                returned: aReturned,
                resubmissionRequired: aResubmission,
                completionPercentage: assignmentCompletionPct,
                totalObtainedMarks: aObtained,
                totalPossibleMarks: aPossible,
                averagePercentage: assignmentAvgPct,
                items: assignmentItems,
              },
              quizzes: {
                totalConducted: qConducted,
                attempted: qAttempted,
                totalObtainedMarks: qObtained,
                totalPossibleMarks: qPossible,
                averagePercentage: quizAvgPct,
                items: quizItems,
              },
              previousMonthComparison: {
                available: Boolean(prevReport),
                previousPeriodKey: prevReport ? prev.periodKey : undefined,
                assignmentCompletionDelta,
                quizAverageDelta,
                trend,
              },
              yearToDate: {
                assignmentsAssigned: ytdAssigned,
                assignmentsCompleted: ytdSubmitted,
                assignmentCompletionPercentage: ytdCompletionPct,
                quizzesAttempted: ytdQuizAttempted,
                quizAveragePercentage: ytdQuizAvgPct,
              },
              summaryText,
            },
            $setOnInsert: {
              emailStatus: group.studentEmail ? 'PENDING' : 'SKIPPED',
              emailIdempotencyKey: idempotencyKey,
              emailAttempts: 0,
              ...(group.studentEmail ? {} : { emailError: 'Missing student email address' }),
            },
          },
          { upsert: true, new: true }
        );

        generatedStudents.push(doc);

        const needsAttention =
          (aAssigned > 0 && assignmentCompletionPct < 60) ||
          aMissing > 0 ||
          trend === 'DECLINED' ||
          (quizAvgPct !== null && quizAvgPct < 50);

        studentBriefs.push({
          studentKey: group.studentKey,
          studentName: group.studentName,
          studentEmail: group.studentEmail,
          courseNames: Array.from(group.courseNames),
          assignmentsAssigned: aAssigned,
          assignmentsSubmitted: aSubmitted,
          assignmentsCompleted: aGraded,
          assignmentsMissing: aMissing,
          assignmentsUngraded: aUngraded,
          assignmentCompletionPercentage: assignmentCompletionPct,
          quizzesConducted: qConducted,
          quizzesAttempted: qAttempted,
          quizAveragePercentage: quizAvgPct,
          trend,
          needsAttention,
          emailStatus: doc.emailStatus,
        });

        if (trend === 'IMPROVED') {
          studentsImproved.push({
            studentKey: group.studentKey,
            studentName: group.studentName,
            studentEmail: group.studentEmail,
            delta: quizAverageDelta ?? assignmentCompletionDelta ?? 0,
          });
        } else if (trend === 'DECLINED') {
          studentsDeclined.push({
            studentKey: group.studentKey,
            studentName: group.studentName,
            studentEmail: group.studentEmail,
            delta: quizAverageDelta ?? assignmentCompletionDelta ?? 0,
          });
        }

        if (needsAttention) {
          const reasons: string[] = [];
          if (aMissing > 0) reasons.push(`${aMissing} missing assignment(s)`);
          if (trend === 'DECLINED') reasons.push('Performance declined vs last month');
          if (quizAvgPct !== null && quizAvgPct < 50) reasons.push(`Low quiz avg (${quizAvgPct}%)`);
          studentsNeedingAttention.push({
            studentKey: group.studentKey,
            studentName: group.studentName,
            studentEmail: group.studentEmail,
            reason: reasons.join(' • ') || 'Low completion rate',
            assignmentCompletionPercentage: assignmentCompletionPct,
            quizAveragePercentage: quizAvgPct,
          });
        }

        if (aMissing > 0) {
          studentsWithMissingAssignments.push({
            studentKey: group.studentKey,
            studentName: group.studentName,
            studentEmail: group.studentEmail,
            missingCount: aMissing,
          });
        }

        if (aUngraded > 0) {
          studentsWithPendingGrading.push({
            studentKey: group.studentKey,
            studentName: group.studentName,
            studentEmail: group.studentEmail,
            ungradedCount: aUngraded,
          });
        }
      }

      const overallAssignmentCompletionPct =
        overallAssignedSlots > 0 ? round1((overallSubmissions / overallAssignedSlots) * 100) : 0;
      const overallQuizAvgPct =
        overallQuizPossible > 0 ? round1((overallQuizObtained / overallQuizPossible) * 100) : null;

      // Build monthly trends including current month
      const monthlyTrendsMap = new Map<
        string,
        { periodKey: string; label: string; assignmentCompletionPercentage: number; averageQuizPercentage: number | null }
      >();
      for (const r of recentRuns) {
        if (r.overallSnapshot) {
          monthlyTrendsMap.set(r.periodKey, {
            periodKey: r.periodKey,
            label: r.periodLabel,
            assignmentCompletionPercentage: r.overallSnapshot.assignmentCompletionPercentage,
            averageQuizPercentage: r.overallSnapshot.averageQuizPercentage,
          });
        }
      }
      monthlyTrendsMap.set(periodKey, {
        periodKey,
        label: periodLabel,
        assignmentCompletionPercentage: overallAssignmentCompletionPct,
        averageQuizPercentage: overallQuizAvgPct,
      });

      const ytdRuns = recentRuns.filter((r) => r.year === year && r.month < month && r.overallSnapshot);
      const ytdCompValues = [
        ...ytdRuns.map((r) => r.overallSnapshot!.assignmentCompletionPercentage),
        overallAssignmentCompletionPct,
      ];
      const ytdQuizValues = [
        ...ytdRuns
          .map((r) => r.overallSnapshot!.averageQuizPercentage)
          .filter((v): v is number => v !== null),
        ...(overallQuizAvgPct !== null ? [overallQuizAvgPct] : []),
      ];

      const prevSnap = prevRun?.overallSnapshot;
      const overallSnapshot: IOverallMonthlySnapshot = {
        totalStudents: studentGroups.size,
        totalAssignments: monthlyAssignments.length,
        totalSubmissions: overallSubmissions,
        completedAssignments: overallCompletedAssignments,
        missingAssignments: overallMissingAssignments,
        ungradedAssignments: overallUngradedAssignments,
        totalQuizzes: monthlyQuizzes.length,
        quizAttempts: overallQuizAttempts,
        averageQuizPercentage: overallQuizAvgPct,
        assignmentCompletionPercentage: overallAssignmentCompletionPct,
        previousMonthComparison: {
          available: Boolean(prevSnap),
          previousPeriodKey: prevSnap ? prev.periodKey : undefined,
          assignmentCompletionDelta: prevSnap
            ? round1(overallAssignmentCompletionPct - prevSnap.assignmentCompletionPercentage)
            : undefined,
          quizAverageDelta:
            prevSnap && overallQuizAvgPct !== null && prevSnap.averageQuizPercentage !== null
              ? round1(overallQuizAvgPct - prevSnap.averageQuizPercentage)
              : undefined,
        },
        yearToDate: {
          assignmentCompletionPercentage: round1(
            ytdCompValues.reduce((a, b) => a + b, 0) / ytdCompValues.length
          ),
          averageQuizPercentage:
            ytdQuizValues.length > 0
              ? round1(ytdQuizValues.reduce((a, b) => a + b, 0) / ytdQuizValues.length)
              : null,
          monthsIncluded: ytdCompValues.length,
        },
        monthlyTrends: Array.from(monthlyTrendsMap.values()).sort((a, b) =>
          a.periodKey.localeCompare(b.periodKey)
        ),
        studentsImproved,
        studentsDeclined,
        studentsNeedingAttention,
        studentsWithMissingAssignments,
        studentsWithPendingGrading,
        studentSummaries: studentBriefs.sort((a, b) => a.studentName.localeCompare(b.studentName)),
      };

      const emailStats = {
        total: generatedStudents.length,
        sent: generatedStudents.filter((s) => s.emailStatus === 'SENT').length,
        failed: generatedStudents.filter((s) => s.emailStatus === 'FAILED').length,
        pending: generatedStudents.filter((s) => s.emailStatus === 'PENDING').length,
        skipped: generatedStudents.filter((s) => s.emailStatus === 'SKIPPED').length,
      };

      run.overallSnapshot = overallSnapshot;
      run.studentEmailStats = emailStats;
      run.generatedAt = new Date();
      run.status = 'COMPLETED';
      await run.save();

      return { run, studentReports: generatedStudents, reused: false };
    } catch (err) {
      run.status = 'FAILED';
      run.errorMessage = err instanceof Error ? err.message : 'Report generation failed';
      await run.save();
      throw err;
    }
  }
}

export const monthlyReportService = new MonthlyReportService();
