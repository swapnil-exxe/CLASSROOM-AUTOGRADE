import mongoose, { Document, Schema } from 'mongoose';

export interface ICourse extends Document {
  userId: mongoose.Types.ObjectId;
  googleCourseId: string;
  name: string;
  section?: string;
  courseState: string;
  ownerId?: string;
  teacherEmail?: string;
  studentCount: number;
  pubsubRegistrationId?: string;
  pubsubExpiryTime?: Date;
  lastSyncedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const CourseSchema = new Schema<ICourse>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    googleCourseId: { type: String, required: true },
    name: { type: String, required: true },
    section: { type: String },
    courseState: { type: String, default: 'ACTIVE' },
    ownerId: { type: String },
    teacherEmail: { type: String },
    studentCount: { type: Number, default: 0 },
    pubsubRegistrationId: { type: String },
    pubsubExpiryTime: { type: Date },
    lastSyncedAt: { type: Date },
  },
  { timestamps: true, collection: 'courses' }
);

CourseSchema.index({ userId: 1, googleCourseId: 1 }, { unique: true });

export const CourseModel = mongoose.model<ICourse>('Course', CourseSchema);
