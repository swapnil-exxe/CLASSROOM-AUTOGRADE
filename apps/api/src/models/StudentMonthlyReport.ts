import mongoose, { Document, Schema } from 'mongoose';
import { ReportEmailDeliveryStatus } from './MonthlyReportRun';

export type MonthlyAssignmentItemStatus =
  | 'NOT_SUBMITTED'
  | 'SUBMITTED_UNGRADED'
  | 'GRADED'
  | 'RETURNED'
  | 'RESUBMISSION_REQUIRED';

export interface IStudentMonthlyAssignmentItem {
  courseworkId: string;
  googleCourseWorkId: string;
  title: string;
  courseName: string;
  status: MonthlyAssignmentItemStatus;
  late: boolean;
  obtainedMarks?: number;
  maxMarks: number;
  submittedAt?: Date;
}

export interface IStudentMonthlyQuizItem {
  courseworkId: string;
  googleCourseWorkId: string;
  title: string;
  courseName: string;
  status: 'ATTEMPTED' | 'NOT_ATTEMPTED' | 'UNGRADED';
  obtainedMarks?: number;
  maxMarks: number;
  percentage?: number;
  retrievedAt?: Date;
}

export interface IStudentMonthlyReport extends Document {
  userId: mongoose.Types.ObjectId;
  reportRunId: mongoose.Types.ObjectId;
  year: number;
  month: number;
  periodKey: string;
  periodLabel: string;
  studentKey: string;
  googleStudentIds: string[];
  studentName: string;
  studentEmail?: string;
  courseNames: string[];
  courseIds: string[];
  assignments: {
    totalAssigned: number;
    submitted: number;
    graded: number;
    missing: number;
    submittedNotGraded: number;
    returned: number;
    resubmissionRequired: number;
    completionPercentage: number;
    totalObtainedMarks: number;
    totalPossibleMarks: number;
    averagePercentage: number | null;
    items: IStudentMonthlyAssignmentItem[];
  };
  quizzes: {
    totalConducted: number;
    attempted: number;
    totalObtainedMarks: number;
    totalPossibleMarks: number;
    averagePercentage: number | null;
    items: IStudentMonthlyQuizItem[];
  };
  previousMonthComparison: {
    available: boolean;
    previousPeriodKey?: string;
    assignmentCompletionDelta?: number;
    quizAverageDelta?: number;
    trend: 'IMPROVED' | 'DECLINED' | 'STABLE' | 'UNAVAILABLE';
  };
  yearToDate: {
    assignmentsAssigned: number;
    assignmentsCompleted: number;
    assignmentCompletionPercentage: number;
    quizzesAttempted: number;
    quizAveragePercentage: number | null;
  };
  summaryText: string;
  emailStatus: ReportEmailDeliveryStatus;
  emailIdempotencyKey: string;
  gmailMessageId?: string;
  emailAttempts: number;
  emailLastAttemptAt?: Date;
  emailSentAt?: Date;
  emailError?: string;
  createdAt: Date;
  updatedAt: Date;
}

const StudentMonthlyReportSchema = new Schema<IStudentMonthlyReport>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    reportRunId: {
      type: Schema.Types.ObjectId,
      ref: 'MonthlyReportRun',
      required: true,
      index: true,
    },
    year: { type: Number, required: true },
    month: { type: Number, required: true, min: 1, max: 12 },
    periodKey: { type: String, required: true },
    periodLabel: { type: String, required: true },
    studentKey: { type: String, required: true },
    googleStudentIds: { type: [String], default: [] },
    studentName: { type: String, required: true },
    studentEmail: { type: String, lowercase: true, trim: true },
    courseNames: { type: [String], default: [] },
    courseIds: { type: [String], default: [] },
    assignments: { type: Schema.Types.Mixed, required: true },
    quizzes: { type: Schema.Types.Mixed, required: true },
    previousMonthComparison: { type: Schema.Types.Mixed, required: true },
    yearToDate: { type: Schema.Types.Mixed, required: true },
    summaryText: { type: String, required: true },
    emailStatus: {
      type: String,
      enum: ['PENDING', 'SENT', 'FAILED', 'SKIPPED'],
      default: 'PENDING',
      index: true,
    },
    emailIdempotencyKey: { type: String, required: true, unique: true },
    gmailMessageId: { type: String },
    emailAttempts: { type: Number, default: 0 },
    emailLastAttemptAt: { type: Date },
    emailSentAt: { type: Date },
    emailError: { type: String },
  },
  { timestamps: true, collection: 'student_monthly_reports' }
);

StudentMonthlyReportSchema.index({ userId: 1, periodKey: 1, studentKey: 1 }, { unique: true });
StudentMonthlyReportSchema.index({ userId: 1, periodKey: 1, emailStatus: 1 });
StudentMonthlyReportSchema.index({ userId: 1, studentName: 1 });

export const StudentMonthlyReportModel = mongoose.model<IStudentMonthlyReport>(
  'StudentMonthlyReport',
  StudentMonthlyReportSchema
);
