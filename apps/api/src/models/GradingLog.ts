import mongoose, { Document, Schema } from 'mongoose';

export interface IGradingLog extends Document {
  userId: mongoose.Types.ObjectId;
  courseId: mongoose.Types.ObjectId;
  courseworkId: mongoose.Types.ObjectId;
  submissionId?: mongoose.Types.ObjectId;
  googleCourseId: string;
  googleCourseWorkId: string;
  googleSubmissionId?: string;
  studentId: string;
  studentEmail?: string;
  studentName?: string;
  action:
    | 'GRADE_UPDATED'
    | 'SUBMISSION_RETURNED'
    | 'COMPATIBILITY_CHECK'
    | 'QUIZ_SCORE_FETCHED'
    | 'SKIPPED'
    | 'FAILED';
  previousGrade?: number;
  newGrade?: number;
  maxPoints: number;
  returnedInClassroom: boolean;
  verifiedAfterUpdate: boolean;
  errorMessage?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

const GradingLogSchema = new Schema<IGradingLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    courseworkId: { type: Schema.Types.ObjectId, ref: 'Coursework', required: true },
    submissionId: { type: Schema.Types.ObjectId, ref: 'Submission' },
    googleCourseId: { type: String, required: true },
    googleCourseWorkId: { type: String, required: true },
    googleSubmissionId: { type: String },
    studentId: { type: String, required: true },
    studentEmail: { type: String },
    studentName: { type: String },
    action: {
      type: String,
      enum: [
        'GRADE_UPDATED',
        'SUBMISSION_RETURNED',
        'COMPATIBILITY_CHECK',
        'QUIZ_SCORE_FETCHED',
        'SKIPPED',
        'FAILED',
      ],
      required: true,
    },
    previousGrade: { type: Number },
    newGrade: { type: Number },
    maxPoints: { type: Number, required: true },
    returnedInClassroom: { type: Boolean, default: false },
    verifiedAfterUpdate: { type: Boolean, default: false },
    errorMessage: { type: String },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'grading_logs' }
);

GradingLogSchema.index({ userId: 1, createdAt: -1 });

export const GradingLogModel = mongoose.model<IGradingLog>('GradingLog', GradingLogSchema);
