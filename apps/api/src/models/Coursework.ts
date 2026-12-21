import mongoose, { Document, Schema } from 'mongoose';
import { AssignmentGradingMode, CompatibilityStatus, CourseworkKind } from '@autograde/shared';

export interface ICoursework extends Document {
  userId: mongoose.Types.ObjectId;
  courseId: mongoose.Types.ObjectId;
  googleCourseId: string;
  googleCourseWorkId: string;
  title: string;
  description?: string;
  workType: string;
  kind: CourseworkKind;
  gradingMode?: AssignmentGradingMode;
  gradingCriteria?: string;
  state: string;
  maxPoints: number;
  dueDate?: Date;
  associatedWithDeveloper: boolean;
  compatibilityStatus: CompatibilityStatus;
  compatibilityReason?: string;
  compatibilityCheckedAt?: Date;
  linkedFormId?: string;
  linkedFormUrl?: string;
  lastSyncedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const CourseworkSchema = new Schema<ICoursework>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    googleCourseId: { type: String, required: true, index: true },
    googleCourseWorkId: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String },
    workType: { type: String, default: 'ASSIGNMENT' },
    kind: {
      type: String,
      enum: Object.values(CourseworkKind),
      default: CourseworkKind.ASSIGNMENT,
    },
    gradingMode: {
      type: String,
      enum: Object.values(AssignmentGradingMode),
    },
    gradingCriteria: { type: String },
    state: { type: String, default: 'PUBLISHED' },
    maxPoints: { type: Number, default: 0 },
    dueDate: { type: Date },
    associatedWithDeveloper: { type: Boolean, default: false },
    compatibilityStatus: {
      type: String,
      enum: Object.values(CompatibilityStatus),
      default: CompatibilityStatus.UNCHECKED,
    },
    compatibilityReason: { type: String },
    compatibilityCheckedAt: { type: Date },
    linkedFormId: { type: String },
    linkedFormUrl: { type: String },
    lastSyncedAt: { type: Date },
  },
  { timestamps: true, collection: 'coursework' }
);

CourseworkSchema.index(
  { userId: 1, googleCourseId: 1, googleCourseWorkId: 1 },
  { unique: true }
);

export const CourseworkModel = mongoose.model<ICoursework>('Coursework', CourseworkSchema);
