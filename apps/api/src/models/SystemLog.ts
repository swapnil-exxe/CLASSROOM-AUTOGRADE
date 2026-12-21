import mongoose, { Document, Schema } from 'mongoose';

export interface ISystemLog extends Document {
  userId?: mongoose.Types.ObjectId;
  level: 'INFO' | 'WARN' | 'ERROR';
  category: 'OAUTH' | 'CLASSROOM_SYNC' | 'ASSIGNMENT_GRADING' | 'QUIZ_SYNC' | 'EMAIL' | 'PUBSUB' | 'WORKER' | 'SECURITY';
  message: string;
  details?: Record<string, unknown>;
  createdAt: Date;
}

const SystemLogSchema = new Schema<ISystemLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    level: { type: String, enum: ['INFO', 'WARN', 'ERROR'], required: true, index: true },
    category: {
      type: String,
      enum: [
        'OAUTH',
        'CLASSROOM_SYNC',
        'ASSIGNMENT_GRADING',
        'QUIZ_SYNC',
        'EMAIL',
        'PUBSUB',
        'WORKER',
        'SECURITY',
      ],
      required: true,
      index: true,
    },
    message: { type: String, required: true },
    details: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'system_logs' }
);

SystemLogSchema.index({ createdAt: -1 });

export const SystemLogModel = mongoose.model<ISystemLog>('SystemLog', SystemLogSchema);
