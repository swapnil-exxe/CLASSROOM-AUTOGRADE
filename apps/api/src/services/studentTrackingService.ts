import mongoose from 'mongoose';
import { CourseworkKind, SubmissionState } from '@autograde/shared';
import {
  CourseModel,
  CourseworkModel,
  GradingLogModel,
  QuizResponseModel,
  StudentModel,
  SubmissionModel,
} from '../models';

export type VisualStatusColor = 'GREEN' | 'RED' | 'YELLOW' | 'BLUE' | 'ORANGE';

export interface StudentAssessmentItem {
  courseworkId: string;
  googleCourseWorkId: string;
  title: string;
  kind: CourseworkKind;
  maxPoints: number;
  dueDate?: Date;
  submissionState: string;
  isSubmitted: boolean;
  isGraded: boolean;
  isLate: boolean;
  isReturned: boolean;
  obtainedMarks?: number;
  statusLabel: string;
  statusColor: VisualStatusColor;
  submittedAt?: Date;
  scoreSource?: string;
}

export interface StudentSummaryRow {
  studentId: string; // Mongo _id
  googleStudentId: string;
  fullName: string;
  email?: string;
  courseId: string;
  courseName: string;
  totalAssignments: number;
  assignmentsSubmitted: number;
  assignmentsMissing: number;
  assignmentsGraded: number;
  assignmentsPendingGrading: number;
  lateSubmissionsCount: number;
  totalQuizzes: number;
  quizzesSubmitted: number;
  quizzesMissing: number;
  quizzesGraded: number;
  assignmentMarksObtained: number;
  assignmentPossibleGradedMarks: number;
  quizMarksObtained: number;
  quizPossibleGradedMarks: number;
  totalMarksObtained: number;
  totalPossibleGradedMarks: number;
  assignmentCompletionPct: number;
  quizCompletionPct: number;
  overallCompletionPct: number;
  assignmentAveragePct: number | null;
  quizAveragePct: number | null;
  overallGradedPct: number | null;
  lastActivityAt?: Date;
}

export interface StudentListQuery {
  search?: string;
  courseId?: string;
  filter?:
    | 'ALL'
    | 'FULLY_COMPLETED'
    | 'PARTIAL'
    | 'MISSING_ASSIGNMENTS'
    | 'MISSING_QUIZZES'
    | 'PENDING_GRADING'
    | 'LATE_SUBMISSIONS';
  sort?:
    | 'highest_marks'
    | 'lowest_marks'
    | 'most_submissions'
    | 'least_submissions'
    | 'highest_completion'
    | 'lowest_completion'
    | 'recent_activity';
  page?: number;
  limit?: number;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function mapSubmissionVisualStatus(params: {
  submissionState?: string;
  isSubmitted: boolean;
  isGraded: boolean;
  isLate: boolean;
  isReturned: boolean;
}): { statusLabel: string; statusColor: VisualStatusColor } {
  if (!params.isSubmitted) {
    if (params.submissionState === SubmissionState.RECLAIMED_BY_STUDENT) {
      return { statusLabel: 'Reclaimed (Not Submitted)', statusColor: 'RED' };
    }
    return { statusLabel: 'Missing', statusColor: 'RED' };
  }
  if (params.isLate) {
    return {
      statusLabel: params.isGraded ? 'Late (Graded)' : 'Late (Submitted)',
      statusColor: 'ORANGE',
    };
  }
  if (params.isGraded) {
    return {
      statusLabel: params.isReturned ? 'Returned & Graded' : 'Graded',
      statusColor: 'BLUE',
    };
  }
  return { statusLabel: 'Submitted (Awaiting Grade)', statusColor: 'YELLOW' };
}

export class StudentTrackingService {
  /**
   * Builds per-student summaries for all enrolled (non-removed) students of a teacher.
   */
  async buildAllStudentSummaries(
    userId: mongoose.Types.ObjectId | string,
    courseIdFilter?: string
  ): Promise<StudentSummaryRow[]> {
    const studentQuery: Record<string, unknown> = {
      userId,
      isRemovedFromCourse: { $ne: true },
    };
    if (courseIdFilter) {
      studentQuery.courseId = courseIdFilter;
    }

    const [students, courses, courseworks, submissions, quizResponses] = await Promise.all([
      StudentModel.find(studentQuery).lean(),
      CourseModel.find({ userId }).lean(),
      CourseworkModel.find({ userId, state: 'PUBLISHED' }).lean(),
      SubmissionModel.find({ userId }).lean(),
      QuizResponseModel.find({ userId }).lean(),
    ]);

    const courseMap = new Map(courses.map((c) => [String(c._id), c]));

    // Group coursework by courseId
    const cwByCourse = new Map<string, typeof courseworks>();
    for (const cw of courseworks) {
      const cid = String(cw.courseId);
      const list = cwByCourse.get(cid) ?? [];
      list.push(cw);
      cwByCourse.set(cid, list);
    }

    // Index submissions by `${courseId}:${studentId}:${courseworkId}`
    const subMap = new Map<string, (typeof submissions)[number]>();
    for (const s of submissions) {
      subMap.set(`${s.courseId}:${s.studentId}:${s.courseworkId}`, s);
    }

    // Index quiz responses by `${courseId}:${studentId}:${courseworkId}`
    const qrMap = new Map<string, (typeof quizResponses)[number]>();
    for (const qr of quizResponses) {
      qrMap.set(`${qr.courseId}:${qr.studentId}:${qr.courseworkId}`, qr);
    }

    const rows: StudentSummaryRow[] = [];

    for (const st of students) {
      const cid = String(st.courseId);
      const course = courseMap.get(cid);
      const courseWorkList = cwByCourse.get(cid) ?? [];

      const assignments = courseWorkList.filter((w) => w.kind === CourseworkKind.ASSIGNMENT);
      const quizzes = courseWorkList.filter(
        (w) =>
          w.kind === CourseworkKind.QUIZ_ASSIGNMENT ||
          w.kind === CourseworkKind.GOOGLE_FORMS_QUIZ
      );

      let assignmentsSubmitted = 0;
      let assignmentsGraded = 0;
      let assignmentsPendingGrading = 0;
      let lateSubmissionsCount = 0;
      let assignmentMarksObtained = 0;
      let assignmentPossibleGradedMarks = 0;

      let lastActivity: Date | undefined = st.lastActivityAt;

      for (const a of assignments) {
        const sub = subMap.get(`${cid}:${st.googleStudentId}:${a._id}`);
        const state = sub?.submissionState ?? SubmissionState.NEW;
        const isSubmitted =
          state === SubmissionState.TURNED_IN || state === SubmissionState.RETURNED;

        const grade = sub?.obtainedPoints ?? sub?.assignedGrade;
        const isGraded = grade !== undefined && grade !== null;

        if (isSubmitted) {
          assignmentsSubmitted++;
          if (sub?.late) lateSubmissionsCount++;
          if (!isGraded) assignmentsPendingGrading++;
        }
        if (isGraded) {
          assignmentsGraded++;
          assignmentMarksObtained += grade!;
          assignmentPossibleGradedMarks += a.maxPoints > 0 ? a.maxPoints : 0;
        }

        const ts = sub?.submittedAt ?? sub?.classroomUpdateTime;
        if (ts && (!lastActivity || ts > lastActivity)) {
          lastActivity = ts;
        }
      }

      let quizzesSubmitted = 0;
      let quizzesGraded = 0;
      let quizMarksObtained = 0;
      let quizPossibleGradedMarks = 0;

      for (const q of quizzes) {
        const sub = subMap.get(`${cid}:${st.googleStudentId}:${q._id}`);
        const qr = qrMap.get(`${cid}:${st.googleStudentId}:${q._id}`);
        const state = sub?.submissionState ?? SubmissionState.NEW;
        const isSubmitted =
          state === SubmissionState.TURNED_IN ||
          state === SubmissionState.RETURNED ||
          Boolean(qr);

        const grade = qr?.obtainedPoints ?? sub?.obtainedPoints ?? sub?.assignedGrade;
        const isGraded = grade !== undefined && grade !== null;

        if (isSubmitted) {
          quizzesSubmitted++;
          if (sub?.late) lateSubmissionsCount++;
        }
        if (isGraded) {
          quizzesGraded++;
          quizMarksObtained += grade!;
          const maxPts = qr?.maxPoints ?? q.maxPoints;
          quizPossibleGradedMarks += maxPts > 0 ? maxPts : 0;
        }

        const ts = qr?.retrievedAt ?? sub?.submittedAt ?? sub?.classroomUpdateTime;
        if (ts && (!lastActivity || ts > lastActivity)) {
          lastActivity = ts;
        }
      }

      const totalAssignments = assignments.length;
      const totalQuizzes = quizzes.length;
      const totalWork = totalAssignments + totalQuizzes;
      const totalSubmitted = assignmentsSubmitted + quizzesSubmitted;

      const totalMarksObtained = round1(assignmentMarksObtained + quizMarksObtained);
      const totalPossibleGradedMarks = round1(
        assignmentPossibleGradedMarks + quizPossibleGradedMarks
      );

      rows.push({
        studentId: String(st._id),
        googleStudentId: st.googleStudentId,
        fullName: st.fullName,
        email: st.email,
        courseId: cid,
        courseName: course?.name ?? 'Unknown Course',
        totalAssignments,
        assignmentsSubmitted,
        assignmentsMissing: Math.max(0, totalAssignments - assignmentsSubmitted),
        assignmentsGraded,
        assignmentsPendingGrading,
        lateSubmissionsCount,
        totalQuizzes,
        quizzesSubmitted,
        quizzesMissing: Math.max(0, totalQuizzes - quizzesSubmitted),
        quizzesGraded,
        assignmentMarksObtained: round1(assignmentMarksObtained),
        assignmentPossibleGradedMarks: round1(assignmentPossibleGradedMarks),
        quizMarksObtained: round1(quizMarksObtained),
        quizPossibleGradedMarks: round1(quizPossibleGradedMarks),
        totalMarksObtained,
        totalPossibleGradedMarks,
        assignmentCompletionPct:
          totalAssignments > 0 ? round1((assignmentsSubmitted / totalAssignments) * 100) : 0,
        quizCompletionPct:
          totalQuizzes > 0 ? round1((quizzesSubmitted / totalQuizzes) * 100) : 0,
        overallCompletionPct: totalWork > 0 ? round1((totalSubmitted / totalWork) * 100) : 0,
        assignmentAveragePct:
          assignmentPossibleGradedMarks > 0
            ? round1((assignmentMarksObtained / assignmentPossibleGradedMarks) * 100)
            : null,
        quizAveragePct:
          quizPossibleGradedMarks > 0
            ? round1((quizMarksObtained / quizPossibleGradedMarks) * 100)
            : null,
        overallGradedPct:
          totalPossibleGradedMarks > 0
            ? round1((totalMarksObtained / totalPossibleGradedMarks) * 100)
            : null,
        lastActivityAt: lastActivity,
      });
    }

    return rows;
  }

  async listStudents(userId: mongoose.Types.ObjectId | string, query: StudentListQuery) {
    let rows = await this.buildAllStudentSummaries(userId, query.courseId || undefined);

    if (query.search && query.search.trim()) {
      const q = query.search.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.fullName.toLowerCase().includes(q) ||
          (r.email && r.email.toLowerCase().includes(q)) ||
          r.googleStudentId.toLowerCase().includes(q)
      );
    }

    switch (query.filter) {
      case 'FULLY_COMPLETED':
        rows = rows.filter(
          (r) => r.totalAssignments + r.totalQuizzes > 0 && r.overallCompletionPct === 100
        );
        break;
      case 'PARTIAL':
        rows = rows.filter((r) => r.overallCompletionPct > 0 && r.overallCompletionPct < 100);
        break;
      case 'MISSING_ASSIGNMENTS':
        rows = rows.filter((r) => r.assignmentsMissing > 0);
        break;
      case 'MISSING_QUIZZES':
        rows = rows.filter((r) => r.quizzesMissing > 0);
        break;
      case 'PENDING_GRADING':
        rows = rows.filter((r) => r.assignmentsPendingGrading > 0);
        break;
      case 'LATE_SUBMISSIONS':
        rows = rows.filter((r) => r.lateSubmissionsCount > 0);
        break;
      default:
        break;
    }

    const totalSubmittedOf = (r: StudentSummaryRow) =>
      r.assignmentsSubmitted + r.quizzesSubmitted;

    switch (query.sort) {
      case 'highest_marks':
        rows.sort((a, b) => b.totalMarksObtained - a.totalMarksObtained);
        break;
      case 'lowest_marks':
        rows.sort((a, b) => a.totalMarksObtained - b.totalMarksObtained);
        break;
      case 'most_submissions':
        rows.sort((a, b) => totalSubmittedOf(b) - totalSubmittedOf(a));
        break;
      case 'least_submissions':
        rows.sort((a, b) => totalSubmittedOf(a) - totalSubmittedOf(b));
        break;
      case 'highest_completion':
        rows.sort((a, b) => b.overallCompletionPct - a.overallCompletionPct);
        break;
      case 'lowest_completion':
        rows.sort((a, b) => a.overallCompletionPct - b.overallCompletionPct);
        break;
      case 'recent_activity':
        rows.sort(
          (a, b) =>
            (b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0) -
            (a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0)
        );
        break;
      default:
        rows.sort((a, b) => a.fullName.localeCompare(b.fullName));
        break;
    }

    const total = rows.length;
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.max(1, Math.min(200, query.limit ?? 25));
    const start = (page - 1) * limit;
    const paginated = rows.slice(start, start + limit);

    return {
      students: paginated,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async getStudentDetail(userId: mongoose.Types.ObjectId | string, studentId: string) {
    const studentDoc = await StudentModel.findOne({ _id: studentId, userId }).lean();
    if (!studentDoc) {
      throw new Error('Student not found');
    }

    const [course, courseworks, submissions, quizResponses, gradingLogs] = await Promise.all([
      CourseModel.findById(studentDoc.courseId).lean(),
      CourseworkModel.find({
        userId,
        courseId: studentDoc.courseId,
        state: 'PUBLISHED',
      })
        .sort({ createdAt: 1 })
        .lean(),
      SubmissionModel.find({
        userId,
        courseId: studentDoc.courseId,
        studentId: studentDoc.googleStudentId,
      }).lean(),
      QuizResponseModel.find({
        userId,
        courseId: studentDoc.courseId,
        studentId: studentDoc.googleStudentId,
      }).lean(),
      GradingLogModel.find({
        userId,
        courseId: studentDoc.courseId,
        studentId: studentDoc.googleStudentId,
      })
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const subByCw = new Map(submissions.map((s) => [String(s.courseworkId), s]));
    const qrByCw = new Map(quizResponses.map((q) => [String(q.courseworkId), q]));

    const assignments: StudentAssessmentItem[] = [];
    const quizzes: StudentAssessmentItem[] = [];

    for (const cw of courseworks) {
      const sub = subByCw.get(String(cw._id));
      const qr = qrByCw.get(String(cw._id));
      const state = sub?.submissionState ?? SubmissionState.NEW;
      const isSubmitted =
        state === SubmissionState.TURNED_IN ||
        state === SubmissionState.RETURNED ||
        Boolean(qr);
      const isReturned = state === SubmissionState.RETURNED;
      const isLate = Boolean(sub?.late);
      const obtainedMarks = qr?.obtainedPoints ?? sub?.obtainedPoints ?? sub?.assignedGrade;
      const isGraded = obtainedMarks !== undefined && obtainedMarks !== null;

      const { statusLabel, statusColor } = mapSubmissionVisualStatus({
        submissionState: state,
        isSubmitted,
        isGraded,
        isLate,
        isReturned,
      });

      const item: StudentAssessmentItem = {
        courseworkId: String(cw._id),
        googleCourseWorkId: cw.googleCourseWorkId,
        title: cw.title,
        kind: cw.kind,
        maxPoints: qr?.maxPoints ?? cw.maxPoints,
        dueDate: cw.dueDate,
        submissionState: state,
        isSubmitted,
        isGraded,
        isLate,
        isReturned,
        obtainedMarks,
        statusLabel,
        statusColor,
        submittedAt: sub?.submittedAt ?? sub?.classroomUpdateTime ?? qr?.retrievedAt,
        scoreSource: qr?.scoreSource,
      };

      if (cw.kind === CourseworkKind.ASSIGNMENT) {
        assignments.push(item);
      } else {
        quizzes.push(item);
      }
    }

    const [summary] = await this.buildAllStudentSummaries(userId, String(studentDoc.courseId)).then(
      (all) => all.filter((r) => r.studentId === String(studentDoc._id))
    );

    // Build chronological activity timeline
    const timeline: Array<{
      timestamp: Date;
      type: 'SUBMISSION' | 'GRADED' | 'QUIZ';
      title: string;
      description: string;
    }> = [];

    const cwTitleMap = new Map(courseworks.map((c) => [String(c._id), c.title]));

    for (const item of assignments) {
      if (item.isSubmitted && item.submittedAt) {
        timeline.push({
          timestamp: item.submittedAt,
          type: 'SUBMISSION',
          title: item.title,
          description: `${item.title} submitted${item.isLate ? ' (Late)' : ''}.`,
        });
      }
    }
    for (const item of quizzes) {
      if (item.isSubmitted && item.submittedAt) {
        timeline.push({
          timestamp: item.submittedAt,
          type: 'QUIZ',
          title: item.title,
          description: item.isGraded
            ? `${item.title} completed — ${item.obtainedMarks}/${item.maxPoints}.`
            : `${item.title} submitted.`,
        });
      }
    }
    for (const log of gradingLogs) {
      if (log.action === 'GRADE_UPDATED' || log.action === 'QUIZ_SCORE_FETCHED') {
        const title = cwTitleMap.get(String(log.courseworkId)) ?? 'Assessment';
        timeline.push({
          timestamp: log.createdAt,
          type: 'GRADED',
          title,
          description: `${title} graded: ${log.newGrade ?? '—'}/${log.maxPoints}.`,
        });
      }
    }

    timeline.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return {
      student: {
        ...studentDoc,
        courseName: course?.name ?? 'Unknown Course',
      },
      summary,
      assignments,
      quizzes,
      timeline,
    };
  }

  async getAnalyticsOverview(userId: mongoose.Types.ObjectId | string, courseId?: string) {
    const rows = await this.buildAllStudentSummaries(userId, courseId);
    const totalStudents = rows.length;

    const submittedAllAssignments = rows.filter(
      (r) => r.totalAssignments > 0 && r.assignmentsMissing === 0
    ).length;
    const withMissingAssignments = rows.filter((r) => r.assignmentsMissing > 0).length;
    const completedAllQuizzes = rows.filter(
      (r) => r.totalQuizzes > 0 && r.quizzesMissing === 0
    ).length;
    const withMissingQuizzes = rows.filter((r) => r.quizzesMissing > 0).length;

    const assignmentAvgs = rows
      .map((r) => r.assignmentAveragePct)
      .filter((v): v is number => v !== null);
    const quizAvgs = rows.map((r) => r.quizAveragePct).filter((v): v is number => v !== null);

    const avgAssignmentPct =
      assignmentAvgs.length > 0
        ? round1(assignmentAvgs.reduce((a, b) => a + b, 0) / assignmentAvgs.length)
        : null;
    const avgQuizPct =
      quizAvgs.length > 0
        ? round1(quizAvgs.reduce((a, b) => a + b, 0) / quizAvgs.length)
        : null;

    const highestPerforming = [...rows]
      .filter((r) => r.overallGradedPct !== null)
      .sort((a, b) => (b.overallGradedPct ?? 0) - (a.overallGradedPct ?? 0))
      .slice(0, 5);

    const lowestCompletion = [...rows]
      .sort((a, b) => a.overallCompletionPct - b.overallCompletionPct)
      .slice(0, 5);

    return {
      totalStudents,
      submittedAllAssignments,
      withMissingAssignments,
      completedAllQuizzes,
      withMissingQuizzes,
      avgAssignmentPct,
      avgQuizPct,
      highestPerforming,
      lowestCompletion,
    };
  }

  toCsv(headers: string[], dataRows: Array<Array<string | number | undefined | null>>): string {
    const escapeCell = (v: string | number | undefined | null) => {
      const s = v === undefined || v === null ? '' : String(v);
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [
      headers.map(escapeCell).join(','),
      ...dataRows.map((row) => row.map(escapeCell).join(',')),
    ];
    return '\uFEFF' + lines.join('\r\n');
  }
}

export const studentTrackingService = new StudentTrackingService();
