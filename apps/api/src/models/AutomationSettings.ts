import mongoose, { Document, Schema } from 'mongoose';

export interface IAutomationSettings extends Document {
  userId: mongoose.Types.ObjectId;
  assignmentsEnabled: boolean;
  quizzesEnabled: boolean;
  emailsEnabled: boolean;
  isPaused: boolean;
  assignmentGradingMode: 'AUTO_FULL_MARKS' | 'CONTENT_BASED' | 'MANUAL';
  requireApprovalBeforePublish: boolean;
  defaultGradingCriteria: string;
  fullMarksPolicyEnabled: boolean;
  lateSubmissionPolicy: 'AWARD_FULL_MARKS' | 'SKIP_LATE';
  resubmissionPolicy: 'REGRADE_IF_SAME_OR_HIGHER' | 'SKIP_ALREADY_GRADED';
  allowEmailOnlyFallbackForUnsupported: boolean;
  sendDraftQuizGrades: boolean;
  pollingIntervalMinutes: number;
  assignmentEmailSubjectTemplate: string;
  assignmentEmailBodyTemplate: string;
  quizEmailSubjectTemplate: string;
  quizEmailBodyTemplate: string;
  lastWorkerRunAt?: Date;
  lastWorkerStatus?: 'OK' | 'ERROR';
  lastWorkerError?: string;
  monthlyStudentEmailsEnabled: boolean;
  monthlyTeacherEmailsEnabled: boolean;
  monthlyTeacherRecipients: string[];
  monthlyReportTimezone: string;
  lastMonthlyReportPeriodKey?: string;
  lastMonthlyReportSentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AutomationSettingsSchema = new Schema<IAutomationSettings>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    assignmentsEnabled: { type: Boolean, default: true },
    quizzesEnabled: { type: Boolean, default: true },
    emailsEnabled: { type: Boolean, default: true },
    isPaused: { type: Boolean, default: false },
    assignmentGradingMode: {
      type: String,
      enum: ['AUTO_FULL_MARKS', 'CONTENT_BASED', 'MANUAL'],
      default: 'AUTO_FULL_MARKS',
    },
    requireApprovalBeforePublish: { type: Boolean, default: true },
    defaultGradingCriteria: {
      type: String,
      default:
        'Evaluate completeness, accuracy, clarity, and alignment with assignment instructions.',
    },
    fullMarksPolicyEnabled: { type: Boolean, default: true },
    lateSubmissionPolicy: {
      type: String,
      enum: ['AWARD_FULL_MARKS', 'SKIP_LATE'],
      default: 'AWARD_FULL_MARKS',
    },
    resubmissionPolicy: {
      type: String,
      enum: ['REGRADE_IF_SAME_OR_HIGHER', 'SKIP_ALREADY_GRADED'],
      default: 'SKIP_ALREADY_GRADED',
    },
    allowEmailOnlyFallbackForUnsupported: { type: Boolean, default: false },
    sendDraftQuizGrades: { type: Boolean, default: false },
    pollingIntervalMinutes: { type: Number, default: 5, min: 1, max: 1440 },
    assignmentEmailSubjectTemplate: {
      type: String,
      default: 'Your Assignment Result - {{assignmentName}}',
    },
    assignmentEmailBodyTemplate: {
      type: String,
      default: `Hello {{studentName}},\n\nYour assignment has been processed.\n\nCourse: {{courseName}}\nAssignment: {{assignmentName}}\nMaximum Marks: {{maxMarks}}\nMarks Obtained: {{obtainedMarks}}\nPercentage: {{percentage}}\nSubmission Status: {{submissionStatus}}\n\nRegards,\n{{teacherName}}`,
    },
    quizEmailSubjectTemplate: {
      type: String,
      default: 'Your Quiz Result - {{quizName}}',
    },
    quizEmailBodyTemplate: {
      type: String,
      default: `Hello {{studentName}},\n\nYour quiz result is available.\n\nCourse: {{courseName}}\nQuiz: {{quizName}}\nMarks Obtained: {{obtainedMarks}}\nMaximum Marks: {{maxMarks}}\nPercentage: {{percentage}}\n\nRegards,\n{{teacherName}}`,
    },
    lastWorkerRunAt: { type: Date },
    lastWorkerStatus: { type: String, enum: ['OK', 'ERROR'] },
    lastWorkerError: { type: String },
    monthlyStudentEmailsEnabled: { type: Boolean, default: true },
    monthlyTeacherEmailsEnabled: { type: Boolean, default: true },
    monthlyTeacherRecipients: { type: [String], default: [] },
    monthlyReportTimezone: { type: String, default: 'Asia/Kolkata' },
    lastMonthlyReportPeriodKey: { type: String },
    lastMonthlyReportSentAt: { type: Date },
  },
  { timestamps: true, collection: 'automation_settings' }
);

export const AutomationSettingsModel = mongoose.model<IAutomationSettings>(
  'AutomationSettings',
  AutomationSettingsSchema
);
