import mongoose, { Document, Schema } from 'mongoose';

export type MonthlyReportRunStatus =
  | 'PENDING'
  | 'GENERATING'
  | 'COMPLETED'
  | 'PARTIAL_FAILURE'
  | 'FAILED';

export type ReportEmailDeliveryStatus = 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';

export interface IMonthlyStudentSnapshotBrief {
  studentKey: string;
  studentName: string;
  studentEmail?: string;
  courseNames: string[];
  assignmentsAssigned: number;
  assignmentsSubmitted: number;
  assignmentsCompleted: number;
  assignmentsMissing: number;
  assignmentsUngraded: number;
  assignmentCompletionPercentage: number;
  quizzesConducted: number;
  quizzesAttempted: number;
  quizAveragePercentage: number | null;
  trend: 'IMPROVED' | 'DECLINED' | 'STABLE' | 'UNAVAILABLE';
  needsAttention: boolean;
  emailStatus: ReportEmailDeliveryStatus;
}

export interface IOverallMonthlySnapshot {
  totalStudents: number;
  totalAssignments: number;
  totalSubmissions: number;
  completedAssignments: number;
  missingAssignments: number;
  ungradedAssignments: number;
  totalQuizzes: number;
  quizAttempts: number;
  averageQuizPercentage: number | null;
  assignmentCompletionPercentage: number;
  previousMonthComparison: {
    available: boolean;
    previousPeriodKey?: string;
    assignmentCompletionDelta?: number;
    quizAverageDelta?: number;
  };
  yearToDate: {
    assignmentCompletionPercentage: number;
    averageQuizPercentage: number | null;
    monthsIncluded: number;
  };
  monthlyTrends: Array<{
    periodKey: string;
    label: string;
    assignmentCompletionPercentage: number;
    averageQuizPercentage: number | null;
  }>;
  studentsImproved: Array<{ studentKey: string; studentName: string; studentEmail?: string; delta: number }>;
  studentsDeclined: Array<{ studentKey: string; studentName: string; studentEmail?: string; delta: number }>;
  studentsNeedingAttention: Array<{
    studentKey: string;
    studentName: string;
    studentEmail?: string;
    reason: string;
    assignmentCompletionPercentage: number;
    quizAveragePercentage: number | null;
  }>;
  studentsWithMissingAssignments: Array<{
    studentKey: string;
    studentName: string;
    studentEmail?: string;
    missingCount: number;
  }>;
  studentsWithPendingGrading: Array<{
    studentKey: string;
    studentName: string;
    studentEmail?: string;
    ungradedCount: number;
  }>;
  studentSummaries: IMonthlyStudentSnapshotBrief[];
}

export interface IMonthlyReportRun extends Document {
  userId: mongoose.Types.ObjectId;
  year: number;
  month: number;
  periodKey: string;
  periodLabel: string;
  timezone: string;
  trigger: 'SCHEDULED' | 'MANUAL';
  status: MonthlyReportRunStatus;
  generatedAt?: Date;
  overallSnapshot?: IOverallMonthlySnapshot;
  teacherEmailStatus: ReportEmailDeliveryStatus;
  teacherEmailRecipients: string[];
  teacherEmailMessageId?: string;
  teacherEmailSentAt?: Date;
  teacherEmailError?: string;
  studentEmailStats: {
    total: number;
    sent: number;
    failed: number;
    pending: number;
    skipped: number;
  };
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

const MonthlyReportRunSchema = new Schema<IMonthlyReportRun>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    year: { type: Number, required: true },
    month: { type: Number, required: true, min: 1, max: 12 },
    periodKey: { type: String, required: true },
    periodLabel: { type: String, required: true },
    timezone: { type: String, default: 'Asia/Kolkata' },
    trigger: { type: String, enum: ['SCHEDULED', 'MANUAL'], default: 'SCHEDULED' },
    status: {
      type: String,
      enum: ['PENDING', 'GENERATING', 'COMPLETED', 'PARTIAL_FAILURE', 'FAILED'],
      default: 'PENDING',
    },
    generatedAt: { type: Date },
    overallSnapshot: { type: Schema.Types.Mixed },
    teacherEmailStatus: {
      type: String,
      enum: ['PENDING', 'SENT', 'FAILED', 'SKIPPED'],
      default: 'PENDING',
    },
    teacherEmailRecipients: { type: [String], default: [] },
    teacherEmailMessageId: { type: String },
    teacherEmailSentAt: { type: Date },
    teacherEmailError: { type: String },
    studentEmailStats: {
      total: { type: Number, default: 0 },
      sent: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      pending: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 },
    },
    errorMessage: { type: String },
  },
  { timestamps: true, collection: 'monthly_report_runs' }
);

MonthlyReportRunSchema.index({ userId: 1, periodKey: 1 }, { unique: true });
MonthlyReportRunSchema.index({ userId: 1, year: -1, month: -1 });

export const MonthlyReportRunModel = mongoose.model<IMonthlyReportRun>(
  'MonthlyReportRun',
  MonthlyReportRunSchema
);
