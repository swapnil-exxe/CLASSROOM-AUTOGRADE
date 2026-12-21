import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { CourseworkKind, SubmissionState } from '@autograde/shared';
import {
  CourseModel,
  CourseworkModel,
  QuizResponseModel,
  StudentModel,
  SubmissionModel,
  UserModel,
} from '../models';
import { studentTrackingService } from '../services/studentTrackingService';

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

describe('Student-Wise Academic Tracking System', () => {
  it('distinguishes ungraded TURNED_IN submissions as submitted (not missing) and excludes ungraded/missing from graded %', async () => {
    const user = await UserModel.create({ email: 'teacher@school.edu', name: 'Pranav Sir' });
    const course = await CourseModel.create({
      userId: user._id,
      googleCourseId: 'c-1',
      name: 'Computer Engineering',
    });

    const rahul = await StudentModel.create({
      userId: user._id,
      courseId: course._id,
      googleCourseId: 'c-1',
      googleStudentId: 'stu-rahul',
      email: 'rahul@example.com',
      fullName: 'Rahul Sharma',
    });

    // 3 assignments: 1 graded (8/10), 1 ungraded TURNED_IN, 1 missing (CREATED)
    const a1 = await CourseworkModel.create({
      userId: user._id,
      courseId: course._id,
      googleCourseId: 'c-1',
      googleCourseWorkId: 'a-1',
      title: 'Assignment 1',
      kind: CourseworkKind.ASSIGNMENT,
      maxPoints: 10,
    });
    const a2 = await CourseworkModel.create({
      userId: user._id,
      courseId: course._id,
      googleCourseId: 'c-1',
      googleCourseWorkId: 'a-2',
      title: 'Assignment 2',
      kind: CourseworkKind.ASSIGNMENT,
      maxPoints: 10,
    });
    await CourseworkModel.create({
      userId: user._id,
      courseId: course._id,
      googleCourseId: 'c-1',
      googleCourseWorkId: 'a-3',
      title: 'Assignment 3',
      kind: CourseworkKind.ASSIGNMENT,
      maxPoints: 10,
    });

    await SubmissionModel.create({
      userId: user._id,
      courseId: course._id,
      courseworkId: a1._id,
      googleCourseId: 'c-1',
      googleCourseWorkId: 'a-1',
      googleSubmissionId: 's-1',
      studentId: 'stu-rahul',
      submissionState: SubmissionState.RETURNED,
      maxPoints: 10,
      assignedGrade: 8,
      obtainedPoints: 8,
      submittedAt: new Date('2026-12-10T10:00:00Z'),
    });

    // Ungraded TURNED_IN submission -> MUST count as submitted, NOT missing!
    await SubmissionModel.create({
      userId: user._id,
      courseId: course._id,
      courseworkId: a2._id,
      googleCourseId: 'c-1',
      googleCourseWorkId: 'a-2',
      googleSubmissionId: 's-2',
      studentId: 'stu-rahul',
      submissionState: SubmissionState.TURNED_IN,
      maxPoints: 10,
      late: true,
      submittedAt: new Date('2026-12-11T10:00:00Z'),
    });

    // 1 graded quiz (15/20)
    const q1 = await CourseworkModel.create({
      userId: user._id,
      courseId: course._id,
      googleCourseId: 'c-1',
      googleCourseWorkId: 'q-1',
      title: 'Quiz 1',
      kind: CourseworkKind.QUIZ_ASSIGNMENT,
      maxPoints: 20,
    });

    await QuizResponseModel.create({
      userId: user._id,
      courseId: course._id,
      courseworkId: q1._id,
      googleCourseId: 'c-1',
      googleCourseWorkId: 'q-1',
      studentId: 'stu-rahul',
      obtainedPoints: 15,
      maxPoints: 20,
      percentage: 75,
      scoreSource: 'CLASSROOM_ASSIGNED_GRADE',
      retrievedAt: new Date('2026-12-12T10:00:00Z'),
    });

    const detail = await studentTrackingService.getStudentDetail(user._id, String(rahul._id));
    expect(detail.summary.totalAssignments).toBe(3);
    expect(detail.summary.assignmentsSubmitted).toBe(2);
    expect(detail.summary.assignmentsMissing).toBe(1);
    expect(detail.summary.assignmentsGraded).toBe(1);
    expect(detail.summary.lateSubmissionsCount).toBe(1);

    // Graded average only uses graded work (8/10 = 80%, not 8/30)
    expect(detail.summary.assignmentAveragePct).toBe(80);
    expect(detail.summary.quizAveragePct).toBe(75);
    // Overall completion: 3 submitted / 4 total = 75%
    expect(detail.summary.overallCompletionPct).toBe(75);
    // Overall graded marks: (8 + 15) / (10 + 20) = 76.7%
    expect(detail.summary.overallGradedPct).toBe(76.7);

    // Timeline should include submission & quiz events
    expect(detail.timeline.length).toBeGreaterThanOrEqual(3);
  });

  it('supports independent multi-course enrollment, search, filters, sorting, and analytics overview', async () => {
    const user = await UserModel.create({ email: 'teacher@school.edu', name: 'Pranav Sir' });
    const c1 = await CourseModel.create({ userId: user._id, googleCourseId: 'c-1', name: 'AI 101' });
    const c2 = await CourseModel.create({ userId: user._id, googleCourseId: 'c-2', name: 'ML 201' });

    const aC1 = await CourseworkModel.create({
      userId: user._id,
      courseId: c1._id,
      googleCourseId: 'c-1',
      googleCourseWorkId: 'a-c1',
      title: 'AI Lab 1',
      kind: CourseworkKind.ASSIGNMENT,
      maxPoints: 10,
    });
    await CourseworkModel.create({
      userId: user._id,
      courseId: c2._id,
      googleCourseId: 'c-2',
      googleCourseWorkId: 'a-c2',
      title: 'ML Lab 1',
      kind: CourseworkKind.ASSIGNMENT,
      maxPoints: 10,
    });

    // Priya enrolled in both courses independently
    await StudentModel.create({
      userId: user._id,
      courseId: c1._id,
      googleCourseId: 'c-1',
      googleStudentId: 'stu-priya',
      email: 'priya@example.com',
      fullName: 'Priya Patel',
    });
    await StudentModel.create({
      userId: user._id,
      courseId: c2._id,
      googleCourseId: 'c-2',
      googleStudentId: 'stu-priya',
      email: 'priya@example.com',
      fullName: 'Priya Patel',
    });

    await SubmissionModel.create({
      userId: user._id,
      courseId: c1._id,
      courseworkId: aC1._id,
      googleCourseId: 'c-1',
      googleCourseWorkId: 'a-c1',
      googleSubmissionId: 's-p1',
      studentId: 'stu-priya',
      submissionState: SubmissionState.RETURNED,
      maxPoints: 10,
      assignedGrade: 10,
      obtainedPoints: 10,
    });

    const listAll = await studentTrackingService.listStudents(user._id, { search: 'Priya' });
    expect(listAll.students).toHaveLength(2);

    const completedOnly = await studentTrackingService.listStudents(user._id, {
      filter: 'FULLY_COMPLETED',
    });
    expect(completedOnly.students).toHaveLength(1);
    expect(completedOnly.students[0].courseName).toBe('AI 101');

    const missingOnly = await studentTrackingService.listStudents(user._id, {
      filter: 'MISSING_ASSIGNMENTS',
    });
    expect(missingOnly.students).toHaveLength(1);
    expect(missingOnly.students[0].courseName).toBe('ML 201');

    const overview = await studentTrackingService.getAnalyticsOverview(user._id);
    expect(overview.totalStudents).toBe(2);
    expect(overview.submittedAllAssignments).toBe(1);
    expect(overview.withMissingAssignments).toBe(1);
  });
});
