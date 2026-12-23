import mongoose, { Document, Schema } from 'mongoose';
import { GoogleAccountRole } from '@autograde/shared';

export type SyncStatus =
  | 'IDLE'
  | 'SYNCING'
  | 'UP_TO_DATE'
  | 'DELAYED'
  | 'CONNECTION_EXPIRED'
  | 'FAILED';

export interface ISyncState extends Document {
  userId: mongoose.Types.ObjectId;
  accountRole: GoogleAccountRole;
  status: SyncStatus;
  currentResource?: string;
  lastSyncStartedAt?: Date;
  lastSuccessfulSyncAt?: Date;
  lastFailedAt?: Date;
  lastError?: string;
  driveStartPageToken?: string;
  lockUntil?: Date;
  stats: {
    processed: number;
    created: number;
    updated: number;
    failed: number;
    retries: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

const SyncStateSchema = new Schema<ISyncState>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    accountRole: {
      type: String,
      enum: Object.values(GoogleAccountRole),
      required: true,
    },
    status: {
      type: String,
      enum: ['IDLE', 'SYNCING', 'UP_TO_DATE', 'DELAYED', 'CONNECTION_EXPIRED', 'FAILED'],
      default: 'IDLE',
    },
    currentResource: { type: String },
    lastSyncStartedAt: { type: Date },
    lastSuccessfulSyncAt: { type: Date },
    lastFailedAt: { type: Date },
    lastError: { type: String },
    driveStartPageToken: { type: String },
    lockUntil: { type: Date },
    stats: {
      processed: { type: Number, default: 0 },
      created: { type: Number, default: 0 },
      updated: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      retries: { type: Number, default: 0 },
    },
  },
  { timestamps: true, collection: 'sync_states' }
);

SyncStateSchema.index({ userId: 1, accountRole: 1 }, { unique: true });

export const SyncStateModel = mongoose.model<ISyncState>('SyncState', SyncStateSchema);
