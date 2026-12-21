import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import {
  CompatibilityStatus,
  CourseworkKind,
  EmailStatus,
  GoogleServiceRole,
  ProcessingState,
  SubmissionState,
} from '@autograde/shared';
import { encryptSecret, decryptSecret } from '../utils/crypto';
import {
  AutomationSettingsModel,
  CourseModel,
  CourseworkModel,
  EmailLogModel,
  GoogleConnectionModel,
  QuizResponseModel,
  StudentModel,
  SubmissionModel,
  UserModel,
} from '../models';
import { buildAuthorizationUrl, upsertGoogleConnection } from '../services/googleAuthService';
import { classroomSyncService } from '../services/classroomSyncService';
import { assignmentGradingService } from '../services/assignmentGradingService';
import { quizAutomationService } from '../services/quizAutomationService';
import { gmailService } from '../services/gmailService';
import { pubsubService } from '../services/pubsubService';

let mongoServer: MongoMemoryServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
});

describe('Security & Token Encryption', () => {
  it('encrypts and decrypts OAuth refresh tokens with AES-256-GCM', () => {
    const token = '1//0gMockRefreshTokenForTesting';
    const encrypted = encryptSecret(token);
    expect(encrypted).not.toContain(token);
    expect(encrypted.split(':')).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(token);
  });

  it('generates offline OAuth URLs and stores encrypted connections', async () => {
    const url = buildAuthorizationUrl('CLASSROOM', 'state-123');
    expect(url).toContain('access_type=offline');
    expect(url).toContain('prompt=consent');
    expect(url).toContain('state=state-123');

    const user = await UserModel.create({ email: 'teacher@school.edu', name: 'Prof. Ada' });
    const conn = await upsertGoogleConnection({
      userId: user._id,
      serviceRole: GoogleServiceRole.CLASSROOM,
      email: 'teacher@school.edu',
      name: 'Prof. Ada',
      subjectId: 'sub-1',
      refreshToken: 'refresh-xyz',
      scopes: ['https://www.googleapis.com/auth/classroom.courses.readonly'],
    });

    expect(conn.encryptedRefreshToken).not.toBe('refresh-xyz');
    expect(decryptSecret(conn.encryptedRefreshToken)).toBe('refresh-xyz');

    const stored = await GoogleConnectionModel.findById(conn._id).lean();
    expect(stored?.health).toBe('HEALTHY');
  });
});

describe('Classroom Sync & Assignment Automation', () => {
  it('syncs 55 assignments via pagination, grades eligible submissions with dynamic maxPoints, and flags unsupported external coursework', async () => {
    const user = await UserModel.create({ email: 'teacher@school.edu', name: 'Prof. Ada' });
    await AutomationSettingsModel.create({ userId: user._id });

    const page1Coursework = Array.from({ length: 50 }, (_, i) => ({
      id: `cw-${i + 1}`,
      title: `Assignment ${i + 1}`,
      workType: 'ASSIGNMENT',
      state: 'PUBLISHED',
      maxPoints: i === 49 ? 10 : 25,
      associatedWithDeveloper: i === 0, // only cw-1 is associatedWithDeveloper
    }));

    const page2Coursework = Array.from({ length: 5 }, (_, i) => ({
      id: `cw-${51 + i}`,
      title: `Assignment ${51 + i}`,
      workType: 'ASSIGNMENT',
      state: 'PUBLISHED',
      maxPoints: 20,
      associatedWithDeveloper: true,
    }));

    const patchMock = vi.fn().mockResolvedValue({ data: {} });
    const returnMock = vi.fn().mockResolvedValue({ data: {} });
    const getSubmissionMock = vi.fn().mockResolvedValue({
      data: { id: 'sub-1', assignedGrade: 25, draftGrade: 25, state: 'RETURNED' },
    });

    const mockClassroom: any = {
      courses: {
        list: vi.fn().mockResolvedValue({
          data: { courses: [{ id: 'course-1', name: 'CS 101', courseState: 'ACTIVE' }] },
        }),
        students: {
          list: vi.fn().mockResolvedValue({
            data: {
              students: [
                {
                  userId: 'stu-1',
                  profile: { emailAddress: 'alice@school.edu', name: { fullName: 'Alice' } },
                },
                {
                  userId: 'stu-2',
                  profile: { emailAddress: 'bob@school.edu', name: { fullName: 'Bob' } },
                },
              ],
            },
          }),
        },
        courseWork: {
          list: vi
            .fn()
            .mockResolvedValueOnce({ data: { courseWork: page1Coursework, nextPageToken: 'p2' } })
            .mockResolvedValueOnce({ data: { courseWork: page2Coursework } }),
          studentSubmissions: {
            list: vi.fn().mockImplementation(({ courseWorkId }: { courseWorkId: string }) => {
              if (courseWorkId === 'cw-1') {
                return Promise.resolve({
                  data: {
                    studentSubmissions: [
                      { id: 'sub-1', userId: 'stu-1', state: 'TURNED_IN' },
                      { id: 'sub-2', userId: 'stu-2', state: 'CREATED' }, // missing submission
                    ],
                  },
                });
              }
              if (courseWorkId === 'cw-2') {
                return Promise.resolve({
                  data: {
                    studentSubmissions: [{ id: 'sub-3', userId: 'stu-1', state: 'TURNED_IN' }],
                  },
                });
              }
              return Promise.resolve({ data: { studentSubmissions: [] } });
            }),
            patch: patchMock,
            return: returnMock,
            get: getSubmissionMock,
          },
        },
      },
    };

    const syncRes = await classroomSyncService.syncAllForUser(user._id, mockClassroom);
    expect(syncRes.coursesSynced).toBe(1);
    expect(syncRes.courseworkSynced).toBe(55);

    const cw1 = await CourseworkModel.findOne({ googleCourseWorkId: 'cw-1' });
    const cw2 = await CourseworkModel.findOne({ googleCourseWorkId: 'cw-2' });
    expect(cw1?.compatibilityStatus).toBe(CompatibilityStatus.COMPATIBLE);
    expect(cw2?.compatibilityStatus).toBe(CompatibilityStatus.UNSUPPORTED_PERMISSION_DENIED);

    const gradeRes = await assignmentGradingService.processPendingAssignments(
      user._id,
      mockClassroom
    );

    expect(gradeRes.gradedAndReturned).toBe(1);
    expect(gradeRes.unsupported).toBe(1);
    expect(patchMock).toHaveBeenCalledTimes(1);
    expect(returnMock).toHaveBeenCalledTimes(1);

    const sub1 = await SubmissionModel.findOne({ googleSubmissionId: 'sub-1' });
    const sub2 = await SubmissionModel.findOne({ googleSubmissionId: 'sub-2' });
    const sub3 = await SubmissionModel.findOne({ googleSubmissionId: 'sub-3' });

    expect(sub1?.processingState).toBe(ProcessingState.GRADED_AND_RETURNED);
    expect(sub1?.assignedGrade).toBe(25);
    expect(sub2?.processingState).toBe(ProcessingState.SKIPPED_MISSING);
    expect(sub3?.processingState).toBe(ProcessingState.UNSUPPORTED_CLASSROOM_API);
  });

  it('preserves manually entered teacher grades without overwriting', async () => {
    const user = await UserModel.create({ email: 'teacher@school.edu', name: 'Prof. Ada' });
    await AutomationSettingsModel.create({ userId: user._id });
    const course = await CourseModel.create({ userId: user._id, googleCourseId: 'c1', name: 'Math' });
    const cw = await CourseworkModel.create({
      userId: user._id,
      courseId: course._id,
      googleCourseId: 'c1',
      googleCourseWorkId: 'cw1',
      title: 'Homework',
      kind: CourseworkKind.ASSIGNMENT,
      maxPoints: 10,
      associatedWithDeveloper: true,
      compatibilityStatus: CompatibilityStatus.COMPATIBLE,
    });
    await SubmissionModel.create({
      userId: user._id,
      courseId: course._id,
      courseworkId: cw._id,
      googleCourseId: 'c1',
      googleCourseWorkId: 'cw1',
      googleSubmissionId: 's1',
      studentId: 'stu-1',
      submissionState: SubmissionState.TURNED_IN,
      maxPoints: 10,
      assignedGrade: 7, // manual teacher grade
    });

    const patchMock = vi.fn();
    const mockClassroom: any = {
      courses: { courseWork: { studentSubmissions: { patch: patchMock } } },
    };

    const res = await assignmentGradingService.processPendingAssignments(user._id, mockClassroom);
    expect(res.skipped).toBe(1);
    expect(patchMock).not.toHaveBeenCalled();

    const updated = await SubmissionModel.findOne({ googleSubmissionId: 's1' });
    expect(updated?.processingState).toBe(ProcessingState.SKIPPED_MANUAL_GRADE);
  });
});

describe('Quiz Automation, Gmail Delivery & Pub/Sub Idempotency', () => {
  it('fetches Google Forms quiz scores, matches student email, and sends idempotent Gmail', async () => {
    const user = await UserModel.create({ email: 'teacher@school.edu', name: 'Prof. Ada' });
    await AutomationSettingsModel.create({ userId: user._id });
    const course = await CourseModel.create({ userId: user._id, googleCourseId: 'c1', name: 'Biology' });
    await StudentModel.create({
      userId: user._id,
      courseId: course._id,
      googleCourseId: 'c1',
      googleStudentId: 'stu-1',
      email: 'alice@school.edu',
      fullName: 'Alice Student',
    });
    await CourseworkModel.create({
      userId: user._id,
      courseId: course._id,
      googleCourseId: 'c1',
      googleCourseWorkId: 'quiz-1',
      title: 'Cell Biology Quiz',
      kind: CourseworkKind.GOOGLE_FORMS_QUIZ,
      maxPoints: 20,
      linkedFormId: 'form-123',
    });

    const mockForms: any = {
      forms: {
        responses: {
          list: vi.fn().mockResolvedValue({
            data: {
              responses: [
                { responseId: 'r1', respondentEmail: 'alice@school.edu', totalScore: 17 },
                { responseId: 'r2', totalScore: 15 }, // missing email -> ambiguous
              ],
            },
          }),
        },
      },
    };

    const quizRes = await quizAutomationService.processQuizzes(user._id, mockForms);
    expect(quizRes.scoresFetched).toBe(1);
    expect(quizRes.skippedAmbiguous).toBe(1);

    const qr = await QuizResponseModel.findOne({ studentId: 'stu-1' });
    expect(qr?.obtainedPoints).toBe(17);
    expect(qr?.percentage).toBe(85);

    const sendMock = vi.fn().mockResolvedValue({ data: { id: 'gmail-msg-1', threadId: 't-1' } });
    const mockGmail: any = { users: { messages: { send: sendMock } } };

    const emailRes1 = await gmailService.dispatchPendingEmails(
      user._id,
      mockGmail,
      'teacher@school.edu'
    );
    expect(emailRes1.sent).toBe(1);
    expect(sendMock).toHaveBeenCalledTimes(1);

    // Second run must not send duplicate email
    const emailRes2 = await gmailService.dispatchPendingEmails(
      user._id,
      mockGmail,
      'teacher@school.edu'
    );
    expect(emailRes2.sent).toBe(0);
    expect(sendMock).toHaveBeenCalledTimes(1);

    const log = await EmailLogModel.findOne({ studentId: 'stu-1' });
    expect(log?.status).toBe(EmailStatus.SENT);
    expect(log?.gmailMessageId).toBe('gmail-msg-1');
  });

  it('deduplicates Pub/Sub notifications by messageId', async () => {
    const user = await UserModel.create({ email: 'teacher@school.edu', name: 'Prof. Ada' });
    await CourseModel.create({ userId: user._id, googleCourseId: 'c1', name: 'Bio' });

    const payload = Buffer.from(
      JSON.stringify({ eventType: 'CREATED', resourceId: { courseId: 'c1' } })
    ).toString('base64');

    const signalSpy = vi.fn().mockResolvedValue(undefined);
    const first = await pubsubService.ingestPushNotification(
      { message: { messageId: 'msg-unique-1', data: payload } },
      signalSpy
    );
    const second = await pubsubService.ingestPushNotification(
      { message: { messageId: 'msg-unique-1', data: payload } },
      signalSpy
    );

    expect(first.status).toBe('PROCESSED');
    expect(second.status).toBe('DUPLICATE');
    expect(signalSpy).toHaveBeenCalledTimes(1);
  });
});
