import mongoose, { Document, Schema } from 'mongoose';

export interface INotificationEvent extends Document {
  messageId: string;
  subscription?: string;
  eventType: string;
  resourceId?: Record<string, unknown>;
  googleCourseId?: string;
  googleCourseWorkId?: string;
  status: 'RECEIVED' | 'PROCESSING' | 'PROCESSED' | 'DEAD_LETTER' | 'DUPLICATE';
  attempts: number;
  lastError?: string;
  processedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationEventSchema = new Schema<INotificationEvent>(
  {
    messageId: { type: String, required: true, unique: true },
    subscription: { type: String },
    eventType: { type: String, required: true },
    resourceId: { type: Schema.Types.Mixed },
    googleCourseId: { type: String, index: true },
    googleCourseWorkId: { type: String },
    status: {
      type: String,
      enum: ['RECEIVED', 'PROCESSING', 'PROCESSED', 'DEAD_LETTER', 'DUPLICATE'],
      default: 'RECEIVED',
      index: true,
    },
    attempts: { type: Number, default: 0 },
    lastError: { type: String },
    processedAt: { type: Date },
  },
  { timestamps: true, collection: 'notification_events' }
);

export const NotificationEventModel = mongoose.model<INotificationEvent>(
  'NotificationEvent',
  NotificationEventSchema
);
