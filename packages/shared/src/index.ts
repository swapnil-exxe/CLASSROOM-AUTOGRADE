import { z } from 'zod';

// ============================================================================
// Enums & Constants
// ============================================================================

export const GoogleServiceRole = {
  CLASSROOM: 'CLASSROOM',
  GMAIL: 'GMAIL',
} as const;
export type GoogleServiceRole = (typeof GoogleServiceRole)[keyof typeof GoogleServiceRole];

export const GoogleAccountRole = {
  DEVELOPER: 'DEVELOPER',
  TEACHER: 'TEACHER',
  OPERATOR: 'OPERATOR',
} as const;
export type GoogleAccountRole = (typeof GoogleAccountRole)[keyof typeof GoogleAccountRole];

export const AssignmentGradingMode = {
  AUTO_FULL_MARKS: 'AUTO_FULL_MARKS',
  CONTENT_BASED: 'CONTENT_BASED',
  MANUAL: 'MANUAL',
} as const;
export type AssignmentGradingMode =
  (typeof AssignmentGradingMode)[keyof typeof AssignmentGradingMode];

export const ConnectionHealth = {
  HEALTHY: 'HEALTHY',
  EXPIRING_SOON: 'EXPIRING_SOON',
  NEEDS_REAUTH: 'NEEDS_REAUTH',
  ERROR: 'ERROR',
  DISCONNECTED: 'DISCONNECTED',
} as const;
export type ConnectionHealth = (typeof ConnectionHealth)[keyof typeof ConnectionHealth];

export const CourseworkKind = {
  ASSIGNMENT: 'ASSIGNMENT',
  QUIZ_ASSIGNMENT: 'QUIZ_ASSIGNMENT',
  GOOGLE_FORMS_QUIZ: 'GOOGLE_FORMS_QUIZ',
} as const;
export type CourseworkKind = (typeof CourseworkKind)[keyof typeof CourseworkKind];

export const CompatibilityStatus = {
  COMPATIBLE: 'COMPATIBLE',
  UNSUPPORTED_PERMISSION_DENIED: 'UNSUPPORTED_PERMISSION_DENIED',
  UNCHECKED: 'UNCHECKED',
  ERROR: 'ERROR',
} as const;
export type CompatibilityStatus = (typeof CompatibilityStatus)[keyof typeof CompatibilityStatus];

export const SubmissionState = {
  NEW: 'NEW',
  CREATED: 'CREATED',
  TURNED_IN: 'TURNED_IN',
  RETURNED: 'RETURNED',
  RECLAIMED_BY_STUDENT: 'RECLAIMED_BY_STUDENT',
} as const;
export type SubmissionState = (typeof SubmissionState)[keyof typeof SubmissionState];

export const ProcessingState = {
  PENDING: 'PENDING',
  PENDING_TEACHER_REVIEW: 'PENDING_TEACHER_REVIEW',
  GRADED_AND_RETURNED: 'GRADED_AND_RETURNED',
  QUIZ_SCORE_FETCHED: 'QUIZ_SCORE_FETCHED',
  EMAIL_ONLY_PROCESSED: 'EMAIL_ONLY_PROCESSED',
  SKIPPED_MISSING: 'SKIPPED_MISSING',
  SKIPPED_MANUAL_GRADE: 'SKIPPED_MANUAL_GRADE',
  SKIPPED_UNGRADED_QUIZ: 'SKIPPED_UNGRADED_QUIZ',
  SKIPPED_AMBIGUOUS_IDENTITY: 'SKIPPED_AMBIGUOUS_IDENTITY',
  UNSUPPORTED_CLASSROOM_API: 'UNSUPPORTED_CLASSROOM_API',
  FAILED: 'FAILED',
} as const;
export type ProcessingState = (typeof ProcessingState)[keyof typeof ProcessingState];

export const EmailStatus = {
  PENDING: 'PENDING',
  SENT: 'SENT',
  FAILED: 'FAILED',
  SKIPPED: 'SKIPPED',
} as const;
export type EmailStatus = (typeof EmailStatus)[keyof typeof EmailStatus];

export const LatePolicy = {
  AWARD_FULL_MARKS: 'AWARD_FULL_MARKS',
  SKIP_LATE: 'SKIP_LATE',
} as const;
export type LatePolicy = (typeof LatePolicy)[keyof typeof LatePolicy];

export const ResubmissionPolicy = {
  REGRADE_IF_SAME_OR_HIGHER: 'REGRADE_IF_SAME_OR_HIGHER',
  SKIP_ALREADY_GRADED: 'SKIP_ALREADY_GRADED',
} as const;
export type ResubmissionPolicy = (typeof ResubmissionPolicy)[keyof typeof ResubmissionPolicy];

// ============================================================================
// Zod Schemas
// ============================================================================

export const AutomationSettingsSchema = z.object({
  assignmentsEnabled: z.boolean().default(true),
  quizzesEnabled: z.boolean().default(true),
  emailsEnabled: z.boolean().default(true),
  isPaused: z.boolean().default(false),
  assignmentGradingMode: z
    .enum(['AUTO_FULL_MARKS', 'CONTENT_BASED', 'MANUAL'])
    .default('AUTO_FULL_MARKS'),
  requireApprovalBeforePublish: z.boolean().default(true),
  defaultGradingCriteria: z
    .string()
    .default('Evaluate completeness, accuracy, clarity, and alignment with assignment instructions.'),
  fullMarksPolicyEnabled: z.boolean().default(true),
  lateSubmissionPolicy: z.enum(['AWARD_FULL_MARKS', 'SKIP_LATE']).default('AWARD_FULL_MARKS'),
  resubmissionPolicy: z
    .enum(['REGRADE_IF_SAME_OR_HIGHER', 'SKIP_ALREADY_GRADED'])
    .default('SKIP_ALREADY_GRADED'),
  allowEmailOnlyFallbackForUnsupported: z.boolean().default(false),
  sendDraftQuizGrades: z.boolean().default(false),
  pollingIntervalMinutes: z.number().int().min(1).max(1440).default(5),
  assignmentEmailSubjectTemplate: z
    .string()
    .min(1)
    .default('Your Assignment Result - {{assignmentName}}'),
  assignmentEmailBodyTemplate: z
    .string()
    .min(1)
    .default(
      `Hello {{studentName}},\n\nYour assignment has been processed.\n\nCourse: {{courseName}}\nAssignment: {{assignmentName}}\nMaximum Marks: {{maxMarks}}\nMarks Obtained: {{obtainedMarks}}\nPercentage: {{percentage}}\nSubmission Status: {{submissionStatus}}\n\nRegards,\n{{teacherName}}`
    ),
  quizEmailSubjectTemplate: z
    .string()
    .min(1)
    .default('Your Quiz Result - {{quizName}}'),
  quizEmailBodyTemplate: z
    .string()
    .min(1)
    .default(
      `Hello {{studentName}},\n\nYour quiz result is available.\n\nCourse: {{courseName}}\nQuiz: {{quizName}}\nMarks Obtained: {{obtainedMarks}}\nMaximum Marks: {{maxMarks}}\nPercentage: {{percentage}}\n\nRegards,\n{{teacherName}}`
    ),
});

export type AutomationSettingsDTO = z.infer<typeof AutomationSettingsSchema>;

// ============================================================================
// Template Rendering Helpers
// ============================================================================

export interface EmailTemplateVariables {
  studentName: string;
  courseName: string;
  assignmentName?: string;
  quizName?: string;
  maxMarks: string | number;
  obtainedMarks: string | number;
  percentage: string;
  submissionStatus?: string;
  teacherName: string;
}

export function renderTemplate(template: string, vars: EmailTemplateVariables): string {
  const map: Record<string, string> = {
    studentName: vars.studentName,
    courseName: vars.courseName,
    assignmentName: vars.assignmentName ?? '',
    quizName: vars.quizName ?? '',
    maxMarks: String(vars.maxMarks),
    obtainedMarks: String(vars.obtainedMarks),
    percentage: vars.percentage,
    submissionStatus: vars.submissionStatus ?? '',
    teacherName: vars.teacherName,
  };

  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    return key in map ? map[key] : '';
  });
}

export function formatPercentage(obtained: number, max: number): string {
  if (!Number.isFinite(max) || max <= 0) return '0%';
  const pct = (obtained / max) * 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
}
