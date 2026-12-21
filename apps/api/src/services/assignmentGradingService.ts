import { google, classroom_v1 } from 'googleapis';
import mongoose from 'mongoose';
import {
  CompatibilityStatus,
  CourseworkKind,
  GoogleServiceRole,
  ProcessingState,
  SubmissionState,
} from '@autograde/shared';
import {
  AutomationSettingsModel,
  CourseworkModel,
  GradingLogModel,
  SubmissionModel,
  SystemLogModel,
} from '../models';
import { getAuthorizedOAuthClient } from './googleAuthService';
import { logger } from '../utils/logger';

export interface GradeProcessingSummary {
  processed: number;
  gradedAndReturned: number;
  skipped: number;
  unsupported: number;
  failed: number;
}

export class AssignmentGradingService {
  /**
   * Checks whether a specific coursework item can have its grades modified via the Classroom API.
   * Respects Google's associatedWithDeveloper restriction and never pretends unsupported items work.
   */
  async runCompatibilityDiagnostic(
    userId: mongoose.Types.ObjectId | string,
    courseworkId: mongoose.Types.ObjectId | string,
    classroomClientOverride?: classroom_v1.Classroom
  ) {
    const cw = await CourseworkModel.findOne({ _id: courseworkId, userId });
    if (!cw) throw new Error('Coursework not found');

    let classroom = classroomClientOverride;
    if (!classroom) {
      const { client } = await getAuthorizedOAuthClient(userId, GoogleServiceRole.CLASSROOM);
      classroom = google.classroom({ version: 'v1', auth: client });
    }

    const res = await classroom.courses.courseWork.get({
      courseId: cw.googleCourseId,
      id: cw.googleCourseWorkId,
    });

    const associated = Boolean(res.data.associatedWithDeveloper);
    cw.associatedWithDeveloper = associated;
    cw.compatibilityStatus = associated
      ? CompatibilityStatus.COMPATIBLE
      : CompatibilityStatus.UNSUPPORTED_PERMISSION_DENIED;
    cw.compatibilityReason = associated
      ? 'Coursework is associated with this developer project. Grade updates and returns are supported.'
      : 'Google Classroom API restricts grade updates to coursework created by this developer project (associatedWithDeveloper=false).';
    cw.compatibilityCheckedAt = new Date();
    await cw.save();

    await GradingLogModel.create({
      userId,
      courseId: cw.courseId,
      courseworkId: cw._id,
      googleCourseId: cw.googleCourseId,
      googleCourseWorkId: cw.googleCourseWorkId,
      studentId: 'SYSTEM',
      action: 'COMPATIBILITY_CHECK',
      maxPoints: cw.maxPoints,
      returnedInClassroom: false,
      verifiedAfterUpdate: true,
      metadata: {
        associatedWithDeveloper: associated,
        compatibilityStatus: cw.compatibilityStatus,
      },
    });

    return {
      courseworkId: cw._id,
      title: cw.title,
      associatedWithDeveloper: associated,
      compatibilityStatus: cw.compatibilityStatus,
      compatibilityReason: cw.compatibilityReason,
    };
  }

  /**
   * Processes all pending/eligible assignment submissions for a user according to their AutomationSettings.
   */
  async processPendingAssignments(
    userId: mongoose.Types.ObjectId | string,
    classroomClientOverride?: classroom_v1.Classroom
  ): Promise<GradeProcessingSummary> {
    const settings = await AutomationSettingsModel.findOne({ userId });
    if (!settings || settings.isPaused || !settings.assignmentsEnabled) {
      return { processed: 0, gradedAndReturned: 0, skipped: 0, unsupported: 0, failed: 0 };
    }

    let classroom = classroomClientOverride;
    if (!classroom) {
      const { client } = await getAuthorizedOAuthClient(userId, GoogleServiceRole.CLASSROOM);
      classroom = google.classroom({ version: 'v1', auth: client });
    }

    const assignments = await CourseworkModel.find({
      userId,
      kind: CourseworkKind.ASSIGNMENT,
      state: 'PUBLISHED',
    });

    const summary: GradeProcessingSummary = {
      processed: 0,
      gradedAndReturned: 0,
      skipped: 0,
      unsupported: 0,
      failed: 0,
    };

    for (const cw of assignments) {
      const submissions = await SubmissionModel.find({
        userId,
        courseworkId: cw._id,
      });

      for (const sub of submissions) {
        summary.processed++;

        // 1. Do not grade missing / unsubmitted work
        const isSubmitted =
          sub.submissionState === SubmissionState.TURNED_IN ||
          sub.submissionState === SubmissionState.RETURNED;

        if (!isSubmitted) {
          if (sub.processingState === ProcessingState.PENDING) {
            sub.processingState = ProcessingState.SKIPPED_MISSING;
            await sub.save();
          }
          summary.skipped++;
          continue;
        }

        // 2. Late submission policy
        if (sub.late && settings.lateSubmissionPolicy === 'SKIP_LATE') {
          sub.processingState = ProcessingState.SKIPPED_MISSING;
          sub.lastError = 'Skipped due to late submission policy';
          await sub.save();
          summary.skipped++;
          continue;
        }

        const targetGrade = cw.maxPoints;
        if (!targetGrade || targetGrade <= 0) {
          summary.skipped++;
          continue;
        }

        // 3. Already graded with full marks and returned -> prevent duplicate updates
        if (
          sub.assignedGrade === targetGrade &&
          sub.submissionState === SubmissionState.RETURNED &&
          settings.resubmissionPolicy === 'SKIP_ALREADY_GRADED'
        ) {
          sub.obtainedPoints = targetGrade;
          sub.processingState = ProcessingState.GRADED_AND_RETURNED;
          await sub.save();
          summary.skipped++;
          continue;
        }

        // 4. Never silently overwrite a manually entered teacher grade
        if (
          sub.assignedGrade !== undefined &&
          sub.assignedGrade !== null &&
          sub.assignedGrade !== targetGrade
        ) {
          sub.processingState = ProcessingState.SKIPPED_MANUAL_GRADE;
          sub.obtainedPoints = sub.assignedGrade;
          await sub.save();

          await GradingLogModel.create({
            userId,
            courseId: cw.courseId,
            courseworkId: cw._id,
            submissionId: sub._id,
            googleCourseId: cw.googleCourseId,
            googleCourseWorkId: cw.googleCourseWorkId,
            googleSubmissionId: sub.googleSubmissionId,
            studentId: sub.studentId,
            studentEmail: sub.studentEmail,
            studentName: sub.studentName,
            action: 'SKIPPED',
            previousGrade: sub.assignedGrade,
            maxPoints: targetGrade,
            returnedInClassroom: sub.submissionState === SubmissionState.RETURNED,
            verifiedAfterUpdate: false,
            errorMessage: 'Existing manual teacher grade preserved',
          });
          summary.skipped++;
          continue;
        }

        // 5. Check Classroom API compatibility
        if (cw.compatibilityStatus === CompatibilityStatus.UNSUPPORTED_PERMISSION_DENIED) {
          if (settings.allowEmailOnlyFallbackForUnsupported) {
            sub.obtainedPoints = targetGrade;
            sub.processingState = ProcessingState.EMAIL_ONLY_PROCESSED;
            sub.gradeUpdateStatus = 'EMAIL_ONLY_FALLBACK';
            sub.lastProcessedAt = new Date();
            await sub.save();
          } else {
            sub.processingState = ProcessingState.UNSUPPORTED_CLASSROOM_API;
            sub.gradeUpdateStatus = 'UNSUPPORTED_PERMISSION_DENIED';
            sub.lastError = cw.compatibilityReason;
            await sub.save();
            summary.unsupported++;
          }
          continue;
        }

        // 6. Attempt Classroom API grade update + return + verify
        try {
          await classroom.courses.courseWork.studentSubmissions.patch({
            courseId: cw.googleCourseId,
            courseWorkId: cw.googleCourseWorkId,
            id: sub.googleSubmissionId,
            updateMask: 'assignedGrade,draftGrade',
            requestBody: {
              assignedGrade: targetGrade,
              draftGrade: targetGrade,
            },
          });

          await classroom.courses.courseWork.studentSubmissions.return({
            courseId: cw.googleCourseId,
            courseWorkId: cw.googleCourseWorkId,
            id: sub.googleSubmissionId,
            requestBody: {},
          });

          // Verify updated result after API operation
          const verified = await classroom.courses.courseWork.studentSubmissions.get({
            courseId: cw.googleCourseId,
            courseWorkId: cw.googleCourseWorkId,
            id: sub.googleSubmissionId,
          });

          const verifiedGrade = verified.data.assignedGrade;
          const verifiedState = verified.data.state as SubmissionState;

          if (verifiedGrade !== targetGrade || verifiedState !== SubmissionState.RETURNED) {
            throw new Error(
              `Verification mismatch: expected grade=${targetGrade}, state=RETURNED; got grade=${verifiedGrade}, state=${verifiedState}`
            );
          }

          sub.assignedGrade = verifiedGrade;
          sub.draftGrade = verified.data.draftGrade ?? verifiedGrade;
          sub.obtainedPoints = verifiedGrade;
          sub.submissionState = verifiedState;
          sub.gradeUpdateStatus = 'SUCCESS';
          sub.processingState = ProcessingState.GRADED_AND_RETURNED;
          sub.lastProcessedAt = new Date();
          sub.lastError = undefined;
          await sub.save();

          await GradingLogModel.create({
            userId,
            courseId: cw.courseId,
            courseworkId: cw._id,
            submissionId: sub._id,
            googleCourseId: cw.googleCourseId,
            googleCourseWorkId: cw.googleCourseWorkId,
            googleSubmissionId: sub.googleSubmissionId,
            studentId: sub.studentId,
            studentEmail: sub.studentEmail,
            studentName: sub.studentName,
            action: 'GRADE_UPDATED',
            previousGrade: undefined,
            newGrade: verifiedGrade,
            maxPoints: targetGrade,
            returnedInClassroom: true,
            verifiedAfterUpdate: true,
          });

          summary.gradedAndReturned++;
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : 'Classroom grade update failed';
          const isPermissionDenied =
            message.includes('PERMISSION_DENIED') ||
            message.includes('403') ||
            message.includes('not associated with');

          if (isPermissionDenied) {
            cw.compatibilityStatus = CompatibilityStatus.UNSUPPORTED_PERMISSION_DENIED;
            cw.compatibilityReason = message;
            cw.compatibilityCheckedAt = new Date();
            await cw.save();

            sub.processingState = ProcessingState.UNSUPPORTED_CLASSROOM_API;
            sub.gradeUpdateStatus = 'UNSUPPORTED_PERMISSION_DENIED';
            sub.lastError = message;
            await sub.save();
            summary.unsupported++;
          } else {
            sub.processingState = ProcessingState.FAILED;
            sub.gradeUpdateStatus = 'FAILED';
            sub.lastError = message;
            await sub.save();
            summary.failed++;
          }

          await GradingLogModel.create({
            userId,
            courseId: cw.courseId,
            courseworkId: cw._id,
            submissionId: sub._id,
            googleCourseId: cw.googleCourseId,
            googleCourseWorkId: cw.googleCourseWorkId,
            googleSubmissionId: sub.googleSubmissionId,
            studentId: sub.studentId,
            studentEmail: sub.studentEmail,
            studentName: sub.studentName,
            action: 'FAILED',
            maxPoints: targetGrade,
            returnedInClassroom: false,
            verifiedAfterUpdate: false,
            errorMessage: message,
          });

          logger.error({ err, courseworkId: cw._id, submissionId: sub._id }, 'Assignment grading failed');
        }
      }
    }

    await SystemLogModel.create({
      userId,
      level: summary.failed > 0 ? 'WARN' : 'INFO',
      category: 'ASSIGNMENT_GRADING',
      message: `Assignment processing complete: ${summary.gradedAndReturned} graded & returned, ${summary.unsupported} unsupported, ${summary.failed} failed`,
      details: summary as unknown as Record<string, unknown>,
    });

    return summary;
  }
}

export const assignmentGradingService = new AssignmentGradingService();
