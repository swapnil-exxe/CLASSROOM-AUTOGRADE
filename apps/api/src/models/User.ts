import mongoose, { Document, Schema } from 'mongoose';

export interface IUser extends Document {
  email: string;
  name: string;
  picture?: string;
  googleSubjectId?: string;
  role: 'DEVELOPER' | 'TEACHER' | 'OPERATOR';
  themePreference?: 'light' | 'dark';
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    picture: { type: String },
    googleSubjectId: { type: String, index: true },
    role: { type: String, enum: ['DEVELOPER', 'TEACHER', 'OPERATOR'], default: 'TEACHER' },
    themePreference: { type: String, enum: ['light', 'dark'], default: 'light' },
    lastLoginAt: { type: Date },
  },
  { timestamps: true, collection: 'users' }
);

export const UserModel = mongoose.model<IUser>('User', UserSchema);
