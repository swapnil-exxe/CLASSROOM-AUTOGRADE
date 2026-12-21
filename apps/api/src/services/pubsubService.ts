import { google } from 'googleapis';
import { PubSub } from '@google-cloud/pubsub';
import mongoose from 'mongoose';
import { GoogleServiceRole } from '@autograde/shared';
import { env } from '../config/env';
import { CourseModel, NotificationEventModel, SystemLogModel } from '../models';
import { getAuthorizedOAuthClient } from './googleAuthService';
import { logger } from '../utils/logger';

export interface PubSubPushEnvelope {
  message?: {
    data?: string;
    messageId?: string;
    publishTime?: string;
    attributes?: Record<string, string>;
  };
  subscription?: string;
}

export interface ClassroomNotificationPayload {
  collection?: string;
  eventType?: string;
  resourceId?: {
    courseId?: string;
    courseWorkId?: string;
  };
}

let pubsubClient: PubSub | null = null;

function getPubSubClient(): PubSub {
  if (!pubsubClient) {
    pubsubClient = new PubSub({ projectId: env.GCP_PROJECT_ID || undefined });
  }
  return pubsubClient;
}

export class PubSubService {
  /**
   * Registers Google Classroom COURSE_WORK_CHANGES push notifications for all courses of a user.
   * Registrations expire after ~7 days and must be renewed by Cloud Scheduler.
   */
  async registerCoursesForUser(userId: mongoose.Types.ObjectId | string) {
    if (!env.PUBSUB_TOPIC_CLASSROOM) {
      throw new Error('PUBSUB_TOPIC_CLASSROOM is not configured');
    }

    const { client } = await getAuthorizedOAuthClient(userId, GoogleServiceRole.CLASSROOM);
    const classroom = google.classroom({ version: 'v1', auth: client });
    const courses = await CourseModel.find({ userId, courseState: 'ACTIVE' });

    const registered: string[] = [];

    for (const course of courses) {
      try {
        const res = await classroom.registrations.create({
          requestBody: {
            feed: {
              feedType: 'COURSE_WORK_CHANGES',
              courseWorkChangesInfo: {
                courseId: course.googleCourseId,
              },
            },
            cloudPubsubTopic: {
              topicName: env.PUBSUB_TOPIC_CLASSROOM,
            },
          },
        });

        course.pubsubRegistrationId = res.data.registrationId ?? undefined;
        course.pubsubExpiryTime = res.data.expiryTime
          ? new Date(res.data.expiryTime)
          : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await course.save();
        registered.push(course.googleCourseId);
      } catch (err) {
        logger.error({ err, courseId: course.googleCourseId }, 'Failed to register Classroom push notification');
      }
    }

    await SystemLogModel.create({
      userId,
      level: 'INFO',
      category: 'PUBSUB',
      message: `Registered Classroom push notifications for ${registered.length}/${courses.length} courses`,
    });

    return { registeredCount: registered.length, totalCourses: courses.length };
  }

  /**
   * Renews Classroom notification registrations expiring within 48 hours.
   */
  async renewExpiringRegistrations(): Promise<number> {
    if (!env.PUBSUB_TOPIC_CLASSROOM) return 0;

    const threshold = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const expiringCourses = await CourseModel.find({
      courseState: 'ACTIVE',
      $or: [{ pubsubExpiryTime: { $exists: false } }, { pubsubExpiryTime: { $lte: threshold } }],
    });

    const userIds = [...new Set(expiringCourses.map((c) => String(c.userId)))];
    let renewed = 0;

    for (const uid of userIds) {
      try {
        const result = await this.registerCoursesForUser(uid);
        renewed += result.registeredCount;
      } catch (err) {
        logger.error({ err, userId: uid }, 'Failed to renew Pub/Sub registration for user');
      }
    }

    return renewed;
  }

  /**
   * Parses, deduplicates, and records a Pub/Sub push notification.
   * Never trusts the notification payload as final grade data — only uses it as a signal.
   */
  async ingestPushNotification(
    envelope: PubSubPushEnvelope,
    onSignalCourse: (userIds: string[], googleCourseId?: string) => Promise<void>
  ): Promise<{ status: 'PROCESSED' | 'DUPLICATE' | 'DEAD_LETTER'; messageId: string }> {
    const messageId = envelope.message?.messageId || `local-${Date.now()}`;

    const existing = await NotificationEventModel.findOne({ messageId });
    if (existing && (existing.status === 'PROCESSED' || existing.status === 'PROCESSING')) {
      return { status: 'DUPLICATE', messageId };
    }

    let payload: ClassroomNotificationPayload = {};
    if (envelope.message?.data) {
      try {
        const decoded = Buffer.from(envelope.message.data, 'base64').toString('utf8');
        payload = JSON.parse(decoded) as ClassroomNotificationPayload;
      } catch {
        payload = {};
      }
    }

    const googleCourseId = payload.resourceId?.courseId;
    const googleCourseWorkId = payload.resourceId?.courseWorkId;
    const eventType = payload.eventType || 'UNKNOWN';

    const eventDoc =
      existing ??
      (await NotificationEventModel.create({
        messageId,
        subscription: envelope.subscription,
        eventType,
        resourceId: payload.resourceId as Record<string, unknown>,
        googleCourseId,
        googleCourseWorkId,
        status: 'PROCESSING',
        attempts: 1,
      }));

    try {
      const matchingCourses = googleCourseId
        ? await CourseModel.find({ googleCourseId }).lean()
        : await CourseModel.find({ courseState: 'ACTIVE' }).lean();

      const userIds = [...new Set(matchingCourses.map((c) => String(c.userId)))];
      await onSignalCourse(userIds, googleCourseId);

      eventDoc.status = 'PROCESSED';
      eventDoc.processedAt = new Date();
      await eventDoc.save();

      return { status: 'PROCESSED', messageId };
    } catch (err: unknown) {
      eventDoc.attempts += 1;
      eventDoc.lastError = err instanceof Error ? err.message : 'Notification processing failed';
      if (eventDoc.attempts >= 5) {
        eventDoc.status = 'DEAD_LETTER';
        await this.publishDeadLetter(envelope, eventDoc.lastError);
      } else {
        eventDoc.status = 'RECEIVED';
      }
      await eventDoc.save();
      return { status: 'DEAD_LETTER', messageId };
    }
  }

  private async publishDeadLetter(envelope: PubSubPushEnvelope, reason: string) {
    if (!env.GCP_PROJECT_ID || !env.PUBSUB_TOPIC_CLASSROOM) return;
    try {
      const dlqTopic = `${env.PUBSUB_TOPIC_CLASSROOM}-dlq`;
      await getPubSubClient().topic(dlqTopic).publishMessage({
        json: { envelope, reason, failedAt: new Date().toISOString() },
      });
    } catch (err) {
      logger.warn({ err }, 'Failed to publish to DLQ topic');
    }
  }
}

export const pubsubService = new PubSubService();
