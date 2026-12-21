import mongoose, { Document, Schema } from 'mongoose';

export interface IStudent extends Document {
  userId: mongoose.Types.ObjectId;
  courseId: mongoose.Types.ObjectId;
  googleCourseId: string;
  googleStudentId: string;
  email?: string;
  fullName: string;
  photoUrl?: string;
  isRemovedFromCourse: boolean;
  lastSyncedAt?: Date;
  lastActivityAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const StudentSchema = new Schema<IStudent>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    googleCourseId: { type: String, required: true },
    googleStudentId: { type: String, required: true },
    email: { type: String, lowercase: true, trim: true },
    fullName: { type: String, required: true },
    photoUrl: { type: String },
    isRemovedFromCourse: { type: Boolean, default: false },
    lastSyncedAt: { type: Date },
    lastActivityAt: { type: Date },
  },
  { timestamps: true, collection: 'students' }
);

StudentSchema.index({ userId: 1, googleCourseId: 1, googleStudentId: 1 }, { unique: true });
StudentSchema.index({ userId: 1, fullName: 1 });
StudentSchema.index({ userId: 1, email: 1 });

export const StudentModel = mongoose.model<IStudent>('Student', StudentSchema);
