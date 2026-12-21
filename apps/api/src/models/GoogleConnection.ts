import mongoose, { Document, Schema } from 'mongoose';
import { ConnectionHealth, GoogleAccountRole, GoogleServiceRole } from '@autograde/shared';

export interface IGoogleConnection extends Document {
  userId: mongoose.Types.ObjectId;
  accountRole: GoogleAccountRole;
  serviceRole: GoogleServiceRole;
  googleAccountEmail: string;
  googleAccountName?: string;
  googleSubjectId: string;
  encryptedAccessToken?: string;
  encryptedRefreshToken: string;
  accessTokenExpiresAt?: Date;
  scopes: string[];
  health: ConnectionHealth;
  lastCheckedAt?: Date;
  lastRefreshedAt?: Date;
  lastError?: string;
  isRevoked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const GoogleConnectionSchema = new Schema<IGoogleConnection>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    accountRole: {
      type: String,
      enum: Object.values(GoogleAccountRole),
      default: GoogleAccountRole.TEACHER,
    },
    serviceRole: {
      type: String,
      enum: Object.values(GoogleServiceRole),
      required: true,
    },
    googleAccountEmail: { type: String, required: true, lowercase: true, trim: true },
    googleAccountName: { type: String },
    googleSubjectId: { type: String, required: true },
    encryptedAccessToken: { type: String },
    encryptedRefreshToken: { type: String, required: true },
    accessTokenExpiresAt: { type: Date },
    scopes: { type: [String], default: [] },
    health: {
      type: String,
      enum: Object.values(ConnectionHealth),
      default: ConnectionHealth.HEALTHY,
    },
    lastCheckedAt: { type: Date },
    lastRefreshedAt: { type: Date },
    lastError: { type: String },
    isRevoked: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'google_connections' }
);

// Each user has at most one active connection per (accountRole, serviceRole)
GoogleConnectionSchema.index({ userId: 1, accountRole: 1, serviceRole: 1 }, { unique: true });

export const GoogleConnectionModel = mongoose.model<IGoogleConnection>(
  'GoogleConnection',
  GoogleConnectionSchema
);
