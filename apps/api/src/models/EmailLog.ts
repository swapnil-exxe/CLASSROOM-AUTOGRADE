import mongoose, { Document, Schema } from 'mongoose';
import { EmailStatus } from '@autograde/shared';

export interface IEmailLog extends Document {
  userId: mongoose.Types.ObjectId;
  idempotencyKey: string;
  assessmentType: 'ASSIGNMENT' | 'QUIZ';
  courseId: mongoose.Types.ObjectId;
  courseworkId: mongoose.Types.ObjectId;
  googleCourseId: string;
  googleCourseWorkId: string;
  studentId: string;
  recipientEmail: string;
  studentName: string;
  senderEmail: string;
  subject: string;
  status: EmailStatus;
  gmailMessageId?: string;
  gmailThreadId?: string;
  attempts: number;
  maxAttempts: number;
  nextRetryAt?: Date;
  errorMessage?: string;
  sentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const EmailLogSchema = new Schema<IEmailLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    idempotencyKey: { type: String, required: true, unique: true },
    assessmentType: { type: String, enum: ['ASSIGNMENT', 'QUIZ'], required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    courseworkId: { type: Schema.Types.ObjectId, ref: 'Coursework', required: true },
    googleCourseId: { type: String, required: true },
    googleCourseWorkId: { type: String, required: true },
    studentId: { type: String, required: true },
    recipientEmail: { type: String, required: true, lowercase: true, trim: true },
    studentName: { type: String, required: true },
    senderEmail: { type: String, required: true, lowercase: true, trim: true },
    subject: { type: String, required: true },
    status: {
      type: String,
      enum: Object.values(EmailStatus),
      default: EmailStatus.PENDING,
      index: true,
    },
    gmailMessageId: { type: String },
    gmailThreadId: { type: String },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    nextRetryAt: { type: Date },
    errorMessage: { type: String },
    sentAt: { type: Date },
  },
  { timestamps: true, collection: 'email_logs' }
);

EmailLogSchema.index({ userId: 1, createdAt: -1 });
EmailLogSchema.index({ status: 1, nextRetryAt: 1 });

export const EmailLogModel = mongoose.model<IEmailLog>('EmailLog', EmailLogSchema);
