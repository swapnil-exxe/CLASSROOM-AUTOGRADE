import { google, classroom_v1 } from 'googleapis';
import mongoose from 'mongoose';
import {
  CompatibilityStatus,
  CourseworkKind,
  GoogleServiceRole,
  SubmissionState,
} from '@autograde/shared';
import {
  CourseModel,
  CourseworkModel,
  StudentModel,
  SubmissionModel,
  SystemLogModel,
} from '../models';
import { getAuthorizedOAuthClient } from './googleAuthService';
import { logger } from '../utils/logger';

export function extractGoogleFormIdFromMaterials(
  materials?: classroom_v1.Schema$Material[] | null
): { formId?: string; formUrl?: string } {
  if (!materials || materials.length === 0) return {};

  for (const mat of materials) {
    const formUrl = mat.form?.formUrl;
    if (formUrl) {
      const match = formUrl.match(/\/forms\/d\/(?:e\/)?([a-zA-Z0-9_-]+)/);
      return { formId: match?.[1], formUrl };
    }
    const linkUrl = mat.link?.url;
    if (linkUrl && linkUrl.includes('docs.google.com/forms')) {
      const match = linkUrl.match(/\/forms\/d\/(?:e\/)?([a-zA-Z0-9_-]+)/);
      return { formId: match?.[1], formUrl: linkUrl };
    }
  }
  return {};
}

export function classifyCourseworkKind(
  cw: classroom_v1.Schema$CourseWork
): { kind: CourseworkKind; formId?: string; formUrl?: string } {
  const { formId, formUrl } = extractGoogleFormIdFromMaterials(cw.materials);
  if (formId || formUrl) {
    return { kind: CourseworkKind.GOOGLE_FORMS_QUIZ, formId, formUrl };
  }
  if (
    cw.workType === 'MULTIPLE_CHOICE_QUESTION' ||
    cw.workType === 'SHORT_ANSWER_QUESTION'
  ) {
    return { kind: CourseworkKind.QUIZ_ASSIGNMENT };
  }
  return { kind: CourseworkKind.ASSIGNMENT };
}

function parseDueDate(cw: classroom_v1.Schema$CourseWork): Date | undefined {
  if (!cw.dueDate?.year || !cw.dueDate?.month || !cw.dueDate?.day) return undefined;
  const hours = cw.dueTime?.hours ?? 23;
  const minutes = cw.dueTime?.minutes ?? 59;
  return new Date(Date.UTC(cw.dueDate.year, cw.dueDate.month - 1, cw.dueDate.day, hours, minutes));
}

export class ClassroomSyncService {
  /**
   * Synchronizes all active courses, student rosters, coursework (50+ supported via pagination),
   * and student submissions for a teacher.
   */
  async syncAllForUser(
    userId: mongoose.Types.ObjectId | string,
    classroomClientOverride?: classroom_v1.Classroom
  ) {
    let classroom = classroomClientOverride;
    let teacherEmail: string | undefined;

    if (!classroom) {
      const { client, connection } = await getAuthorizedOAuthClient(
        userId,
        GoogleServiceRole.CLASSROOM
      );
      classroom = google.classroom({ version: 'v1', auth: client });
      teacherEmail = connection.googleAccountEmail;
    }

    const courses = await this.syncCourses(userId, classroom, teacherEmail);
    let totalCoursework = 0;
    let totalSubmissions = 0;

    for (const course of courses) {
      await this.syncCourseStudents(userId, classroom, course._id, course.googleCourseId);
      const cwCount = await this.syncCourseWork(
        userId,
        classroom,
        course._id,
        course.googleCourseId
      );
      totalCoursework += cwCount;

      const subCount = await this.syncSubmissionsForCourse(
        userId,
        classroom,
        course._id,
        course.googleCourseId
      );
      totalSubmissions += subCount;
    }

    await SystemLogModel.create({
      userId,
      level: 'INFO',
      category: 'CLASSROOM_SYNC',
      message: `Synchronized ${courses.length} courses, ${totalCoursework} coursework items, ${totalSubmissions} submissions`,
    });

    return {
      coursesSynced: courses.length,
      courseworkSynced: totalCoursework,
      submissionsSynced: totalSubmissions,
    };
  }

  async syncCourses(
    userId: mongoose.Types.ObjectId | string,
    classroom: classroom_v1.Classroom,
    teacherEmail?: string
  ) {
    const syncedCourses = [];
    let pageToken: string | undefined;

    do {
      const res = await classroom.courses.list({
        teacherId: 'me',
        courseStates: ['ACTIVE'],
        pageSize: 50,
        pageToken,
      });

      for (const c of res.data.courses ?? []) {
        if (!c.id) continue;
        const doc = await CourseModel.findOneAndUpdate(
          { userId, googleCourseId: c.id },
          {
            $set: {
              name: c.name || 'Untitled Course',
              section: c.section ?? undefined,
              courseState: c.courseState || 'ACTIVE',
              ownerId: c.ownerId ?? undefined,
              teacherEmail,
              lastSyncedAt: new Date(),
            },
          },
          { upsert: true, new: true }
        );
        syncedCourses.push(doc);
      }

      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);

    return syncedCourses;
  }

  async syncCourseStudents(
    userId: mongoose.Types.ObjectId | string,
    classroom: classroom_v1.Classroom,
    courseId: mongoose.Types.ObjectId,
    googleCourseId: string
  ): Promise<number> {
    let count = 0;
    let pageToken: string | undefined;
    const activeStudentIds: string[] = [];

    do {
      const res = await classroom.courses.students.list({
        courseId: googleCourseId,
        pageSize: 100,
        pageToken,
      });

      for (const s of res.data.students ?? []) {
        if (!s.userId) continue;
        activeStudentIds.push(s.userId);
        const fullName = s.profile?.name?.fullName || s.profile?.emailAddress || 'Student';
        const email = s.profile?.emailAddress?.toLowerCase();

        await StudentModel.findOneAndUpdate(
          { userId, googleCourseId, googleStudentId: s.userId },
          {
            $set: {
              courseId,
              email,
              fullName,
              photoUrl: s.profile?.photoUrl ?? undefined,
              isRemovedFromCourse: false,
              lastSyncedAt: new Date(),
            },
          },
          { upsert: true }
        );
        count++;
      }

      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);

    if (activeStudentIds.length > 0) {
      await StudentModel.updateMany(
        {
          userId,
          googleCourseId,
          googleStudentId: { $nin: activeStudentIds },
        },
        { $set: { isRemovedFromCourse: true, lastSyncedAt: new Date() } }
      );
    }

    await CourseModel.updateOne({ _id: courseId }, { $set: { studentCount: count } });
    return count;
  }

  async syncCourseWork(
    userId: mongoose.Types.ObjectId | string,
    classroom: classroom_v1.Classroom,
    courseId: mongoose.Types.ObjectId,
    googleCourseId: string
  ): Promise<number> {
    let count = 0;
    let pageToken: string | undefined;

    do {
      const res = await classroom.courses.courseWork.list({
        courseId: googleCourseId,
        courseWorkStates: ['PUBLISHED'],
        pageSize: 100,
        pageToken,
      });

      for (const cw of res.data.courseWork ?? []) {
        if (!cw.id) continue;
        const { kind, formId, formUrl } = classifyCourseworkKind(cw);
        const associatedWithDeveloper = Boolean(cw.associatedWithDeveloper);

        const compatibilityStatus =
          kind === CourseworkKind.ASSIGNMENT
            ? associatedWithDeveloper
              ? CompatibilityStatus.COMPATIBLE
              : CompatibilityStatus.UNSUPPORTED_PERMISSION_DENIED
            : CompatibilityStatus.COMPATIBLE;

        const compatibilityReason =
          kind === CourseworkKind.ASSIGNMENT && !associatedWithDeveloper
            ? 'Coursework was not created by this Google Cloud developer project (associatedWithDeveloper=false). Google Classroom API restricts grade updates on external coursework.'
            : undefined;

        await CourseworkModel.findOneAndUpdate(
          { userId, googleCourseId, googleCourseWorkId: cw.id },
          {
            $set: {
              courseId,
              title: cw.title || 'Untitled Assignment',
              description: cw.description ?? undefined,
              workType: cw.workType || 'ASSIGNMENT',
              kind,
              state: cw.state || 'PUBLISHED',
              maxPoints: cw.maxPoints ?? 0,
              dueDate: parseDueDate(cw),
              associatedWithDeveloper,
              compatibilityStatus,
              compatibilityReason,
              compatibilityCheckedAt: new Date(),
              linkedFormId: formId,
              linkedFormUrl: formUrl,
              lastSyncedAt: new Date(),
            },
          },
          { upsert: true }
        );
        count++;
      }

      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);

    return count;
  }

  async syncSubmissionsForCourse(
    userId: mongoose.Types.ObjectId | string,
    classroom: classroom_v1.Classroom,
    courseId: mongoose.Types.ObjectId,
    googleCourseId: string
  ): Promise<number> {
    const courseworks = await CourseworkModel.find({ userId, courseId });
    const students = await StudentModel.find({ userId, courseId }).lean();
    const studentMap = new Map(students.map((s) => [s.googleStudentId, s]));

    let total = 0;

    for (const cw of courseworks) {
      const existingSubs = await SubmissionModel.find({
        userId,
        courseworkId: cw._id,
      })
        .select('googleSubmissionId classroomUpdateTime teacherApproved teacherOverridden obtainedPoints')
        .lean();
      const existingBySubId = new Map(existingSubs.map((e) => [e.googleSubmissionId, e]));

      let pageToken: string | undefined;
      do {
        const res = await classroom.courses.courseWork.studentSubmissions.list({
          courseId: googleCourseId,
          courseWorkId: cw.googleCourseWorkId,
          pageSize: 100,
          pageToken,
        });

        for (const sub of res.data.studentSubmissions ?? []) {
          if (!sub.id || !sub.userId) continue;
          const student = studentMap.get(sub.userId);
          const state = (sub.state as SubmissionState) || SubmissionState.NEW;
          const isTurnedInOrReturned =
            state === SubmissionState.TURNED_IN || state === SubmissionState.RETURNED;
          const updateDate = sub.updateTime ? new Date(sub.updateTime) : undefined;

          const existing = existingBySubId.get(sub.id);
          // Incremental data-integrity guard: never overwrite newer DB state with older API data
          if (
            existing?.classroomUpdateTime &&
            updateDate &&
            existing.classroomUpdateTime.getTime() > updateDate.getTime()
          ) {
            continue;
          }

          const extractedAttachments = (sub.assignmentSubmission?.attachments ?? []).map((att) => {
            if (att.driveFile) {
              return {
                kind: 'DRIVE_FILE' as const,
                driveFileId: att.driveFile.id ?? undefined,
                title: att.driveFile.title ?? 'Google Drive File',
                url: att.driveFile.alternateLink ?? undefined,
                thumbnailUrl: att.driveFile.thumbnailUrl ?? undefined,
              };
            }
            if (att.youTubeVideo) {
              return {
                kind: 'YOUTUBE_VIDEO' as const,
                title: att.youTubeVideo.title ?? 'YouTube Video',
                url: att.youTubeVideo.alternateLink ?? undefined,
                thumbnailUrl: att.youTubeVideo.thumbnailUrl ?? undefined,
              };
            }
            return {
              kind: 'LINK' as const,
              title: att.link?.title ?? att.link?.url ?? 'Submitted Link',
              url: att.link?.url ?? undefined,
              thumbnailUrl: att.link?.thumbnailUrl ?? undefined,
            };
          });

          const shortAnswerText = sub.shortAnswerSubmission?.answer ?? undefined;

          await SubmissionModel.findOneAndUpdate(
            {
              userId,
              googleCourseId,
              googleCourseWorkId: cw.googleCourseWorkId,
              googleSubmissionId: sub.id,
            },
            {
              $set: {
                courseId,
                courseworkId: cw._id,
                studentId: sub.userId,
                studentEmail: student?.email,
                studentName: student?.fullName,
                submissionState: state,
                late: Boolean(sub.late),
                maxPoints: cw.maxPoints,
                assignedGrade: sub.assignedGrade ?? undefined,
                draftGrade: sub.draftGrade ?? undefined,
                attachments: extractedAttachments,
                shortAnswerText,
                submittedAttachmentTitle: extractedAttachments[0]?.title,
                submittedAttachmentUrl: extractedAttachments[0]?.url,
                classroomUpdateTime: updateDate,
                ...(isTurnedInOrReturned && updateDate ? { submittedAt: updateDate } : {}),
              },
            },
            { upsert: true }
          );

          if (isTurnedInOrReturned && updateDate) {
            await StudentModel.updateOne(
              { userId, googleCourseId, googleStudentId: sub.userId },
              { $max: { lastActivityAt: updateDate } }
            );
          }
          total++;
        }

        pageToken = res.data.nextPageToken ?? undefined;
      } while (pageToken);
    }

    return total;
  }
}

export const classroomSyncService = new ClassroomSyncService();
