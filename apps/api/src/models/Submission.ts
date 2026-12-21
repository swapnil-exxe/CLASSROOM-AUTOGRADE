import mongoose, { Document, Schema } from 'mongoose';
import { EmailStatus, ProcessingState, SubmissionState } from '@autograde/shared';

export interface ISubmissionAttachment {
  kind: 'DRIVE_FILE' | 'LINK' | 'YOUTUBE_VIDEO';
  driveFileId?: string;
  title?: string;
  url?: string;
  thumbnailUrl?: string;
  mimeType?: string;
}

export interface ISubmission extends Document {
  userId: mongoose.Types.ObjectId;
  courseId: mongoose.Types.ObjectId;
  courseworkId: mongoose.Types.ObjectId;
  googleCourseId: string;
  googleCourseWorkId: string;
  googleSubmissionId: string;
  studentId: string;
  studentEmail?: string;
  studentName?: string;
  submissionState: SubmissionState;
  late: boolean;
  maxPoints: number;
  assignedGrade?: number;
  draftGrade?: number;
  obtainedPoints?: number;
  suggestedGrade?: number;
  gradingFeedback?: string;
  submittedContentSummary?: string;
  submittedAttachmentTitle?: string;
  submittedAttachmentUrl?: string;
  attachments?: ISubmissionAttachment[];
  shortAnswerText?: string;
  teacherApproved?: boolean;
  teacherOverridden?: boolean;
  gradeUpdateStatus: string;
  processingState: ProcessingState;
  emailStatus: EmailStatus;
  classroomUpdateTime?: Date;
  submittedAt?: Date;
  lastProcessedAt?: Date;
  lastError?: string;
  submissionHistoryHash?: string;
  createdAt: Date;
  updatedAt: Date;
}

const SubmissionSchema = new Schema<ISubmission>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    courseworkId: { type: Schema.Types.ObjectId, ref: 'Coursework', required: true, index: true },
    googleCourseId: { type: String, required: true, index: true },
    googleCourseWorkId: { type: String, required: true, index: true },
    googleSubmissionId: { type: String, required: true },
    studentId: { type: String, required: true, index: true },
    studentEmail: { type: String, lowercase: true, trim: true },
    studentName: { type: String },
    submissionState: {
      type: String,
      enum: Object.values(SubmissionState),
      default: SubmissionState.NEW,
    },
    late: { type: Boolean, default: false },
    maxPoints: { type: Number, default: 0 },
    assignedGrade: { type: Number },
    draftGrade: { type: Number },
    obtainedPoints: { type: Number },
    suggestedGrade: { type: Number },
    gradingFeedback: { type: String },
    submittedContentSummary: { type: String },
    submittedAttachmentTitle: { type: String },
    submittedAttachmentUrl: { type: String },
    attachments: {
      type: [
        {
          kind: { type: String, enum: ['DRIVE_FILE', 'LINK', 'YOUTUBE_VIDEO'], required: true },
          driveFileId: { type: String },
          title: { type: String },
          url: { type: String },
          thumbnailUrl: { type: String },
          mimeType: { type: String },
        },
      ],
      default: [],
    },
    shortAnswerText: { type: String },
    teacherApproved: { type: Boolean, default: false },
    teacherOverridden: { type: Boolean, default: false },
    gradeUpdateStatus: { type: String, default: 'PENDING' },
    processingState: {
      type: String,
      enum: Object.values(ProcessingState),
      default: ProcessingState.PENDING,
      index: true,
    },
    emailStatus: {
      type: String,
      enum: Object.values(EmailStatus),
      default: EmailStatus.PENDING,
      index: true,
    },
    classroomUpdateTime: { type: Date },
    submittedAt: { type: Date },
    lastProcessedAt: { type: Date },
    lastError: { type: String },
    submissionHistoryHash: { type: String },
  },
  { timestamps: true, collection: 'submissions' }
);

SubmissionSchema.index(
  { userId: 1, googleCourseId: 1, googleCourseWorkId: 1, googleSubmissionId: 1 },
  { unique: true }
);
SubmissionSchema.index({ userId: 1, studentId: 1 });

export const SubmissionModel = mongoose.model<ISubmission>('Submission', SubmissionSchema);
