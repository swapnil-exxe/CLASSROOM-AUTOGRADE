import mongoose, { Document, Schema } from 'mongoose';
import { EmailStatus } from '@autograde/shared';

export interface IQuizResponse extends Document {
  userId: mongoose.Types.ObjectId;
  courseId: mongoose.Types.ObjectId;
  courseworkId: mongoose.Types.ObjectId;
  googleCourseId: string;
  googleCourseWorkId: string;
  googleFormId?: string;
  googleResponseId?: string;
  studentId: string;
  studentEmail?: string;
  studentName?: string;
  obtainedPoints?: number;
  maxPoints: number;
  percentage?: number;
  scoreSource:
    | 'CLASSROOM_ASSIGNED_GRADE'
    | 'CLASSROOM_DRAFT_GRADE'
    | 'GOOGLE_FORMS_API'
    | 'CALCULATED_FROM_ANSWER_KEY';
  retrievedAt: Date;
  identityMatchConfidence: 'EXACT_EMAIL' | 'CLASSROOM_USER_ID' | 'AMBIGUOUS' | 'UNMATCHED';
  isFinal: boolean;
  emailStatus: EmailStatus;
  lastError?: string;
  createdAt: Date;
  updatedAt: Date;
}

const QuizResponseSchema = new Schema<IQuizResponse>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    courseworkId: { type: Schema.Types.ObjectId, ref: 'Coursework', required: true, index: true },
    googleCourseId: { type: String, required: true },
    googleCourseWorkId: { type: String, required: true },
    googleFormId: { type: String },
    googleResponseId: { type: String },
    studentId: { type: String, required: true },
    studentEmail: { type: String, lowercase: true, trim: true },
    studentName: { type: String },
    obtainedPoints: { type: Number },
    maxPoints: { type: Number, required: true },
    percentage: { type: Number },
    scoreSource: {
      type: String,
      enum: [
        'CLASSROOM_ASSIGNED_GRADE',
        'CLASSROOM_DRAFT_GRADE',
        'GOOGLE_FORMS_API',
        'CALCULATED_FROM_ANSWER_KEY',
      ],
      required: true,
    },
    retrievedAt: { type: Date, required: true },
    identityMatchConfidence: {
      type: String,
      enum: ['EXACT_EMAIL', 'CLASSROOM_USER_ID', 'AMBIGUOUS', 'UNMATCHED'],
      default: 'CLASSROOM_USER_ID',
    },
    isFinal: { type: Boolean, default: true },
    emailStatus: {
      type: String,
      enum: Object.values(EmailStatus),
      default: EmailStatus.PENDING,
    },
    lastError: { type: String },
  },
  { timestamps: true, collection: 'quiz_responses' }
);

QuizResponseSchema.index(
  { userId: 1, googleCourseId: 1, googleCourseWorkId: 1, studentId: 1 },
  { unique: true }
);

export const QuizResponseModel = mongoose.model<IQuizResponse>('QuizResponse', QuizResponseSchema);
