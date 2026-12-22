import { google, forms_v1 } from 'googleapis';
import mongoose from 'mongoose';
import {
  CourseworkKind,
  EmailStatus,
  GoogleServiceRole,
  ProcessingState,
  SubmissionState,
} from '@autograde/shared';
import {
  AutomationSettingsModel,
  CourseworkModel,
  GradingLogModel,
  QuizResponseModel,
  StudentModel,
  SubmissionModel,
  SystemLogModel,
} from '../models';
import { getAuthorizedOAuthClient } from './googleAuthService';
import { logger } from '../utils/logger';

export interface QuizSyncSummary {
  processed: number;
  scoresFetched: number;
  skippedUngraded: number;
  skippedAmbiguous: number;
  failed: number;
}

export class QuizAutomationService {
  async processQuizzes(
    userId: mongoose.Types.ObjectId | string,
    formsClientOverride?: forms_v1.Forms
  ): Promise<QuizSyncSummary> {
    const settings = await AutomationSettingsModel.findOne({ userId });
    if (!settings || settings.isPaused || !settings.quizzesEnabled) {
      return {
        processed: 0,
        scoresFetched: 0,
        skippedUngraded: 0,
        skippedAmbiguous: 0,
        failed: 0,
      };
    }

    const quizzes = await CourseworkModel.find({
      userId,
      kind: { $in: [CourseworkKind.QUIZ_ASSIGNMENT, CourseworkKind.GOOGLE_FORMS_QUIZ] },
      state: 'PUBLISHED',
    });

    const summary: QuizSyncSummary = {
      processed: 0,
      scoresFetched: 0,
      skippedUngraded: 0,
      skippedAmbiguous: 0,
      failed: 0,
    };

    let formsClient = formsClientOverride;

    for (const quiz of quizzes) {
      const students = await StudentModel.find({
        userId,
        courseId: quiz.courseId,
      }).lean();
      const studentById = new Map(students.map((s) => [s.googleStudentId, s]));
      const studentByEmail = new Map(
        students
          .filter((s) => s.email)
          .map((s) => [s.email!.toLowerCase(), s])
      );

      if (quiz.kind === CourseworkKind.GOOGLE_FORMS_QUIZ && quiz.linkedFormId) {
        try {
          if (!formsClient) {
            const { client } = await getAuthorizedOAuthClient(
              userId,
              GoogleServiceRole.CLASSROOM
            );
            formsClient = google.forms({ version: 'v1', auth: client });
          }

          await this.syncGoogleFormQuiz(
            userId,
            quiz,
            formsClient,
            studentByEmail,
            summary
          );
          continue;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : '';
          logger.error({ err, courseworkId: quiz._id }, 'Google Forms API fetch failed; checking Classroom submission fallback');
          summary.failed++;
          if (msg.includes('invalid_grant') || msg.includes('No active')) {
            break;
          }
        }
      }

      // Classroom Quiz Assignment (or fallback if Forms API unavailable)
      const submissions = await SubmissionModel.find({
        userId,
        courseworkId: quiz._id,
      });

      for (const sub of submissions) {
        summary.processed++;

        const isSubmitted =
          sub.submissionState === SubmissionState.TURNED_IN ||
          sub.submissionState === SubmissionState.RETURNED;

        if (!isSubmitted) {
          continue;
        }

        const score =
          sub.assignedGrade !== undefined && sub.assignedGrade !== null
            ? sub.assignedGrade
            : settings.sendDraftQuizGrades &&
                sub.draftGrade !== undefined &&
                sub.draftGrade !== null
              ? sub.draftGrade
              : undefined;

        if (score === undefined) {
          sub.processingState = ProcessingState.SKIPPED_UNGRADED_QUIZ;
          await sub.save();
          summary.skippedUngraded++;
          continue;
        }

        const scoreSource =
          sub.assignedGrade !== undefined && sub.assignedGrade !== null
            ? 'CLASSROOM_ASSIGNED_GRADE'
            : 'CLASSROOM_DRAFT_GRADE';

        const student = studentById.get(sub.studentId);
        const maxPoints = quiz.maxPoints > 0 ? quiz.maxPoints : 100;
        const pct = Number(((score / maxPoints) * 100).toFixed(2));

        await QuizResponseModel.findOneAndUpdate(
          {
            userId,
            googleCourseId: quiz.googleCourseId,
            googleCourseWorkId: quiz.googleCourseWorkId,
            studentId: sub.studentId,
          },
          {
            $set: {
              courseId: quiz.courseId,
              courseworkId: quiz._id,
              studentEmail: sub.studentEmail ?? student?.email,
              studentName: sub.studentName ?? student?.fullName,
              obtainedPoints: score,
              maxPoints,
              percentage: pct,
              scoreSource,
              retrievedAt: new Date(),
              identityMatchConfidence: 'CLASSROOM_USER_ID',
              isFinal: scoreSource === 'CLASSROOM_ASSIGNED_GRADE',
            },
            $setOnInsert: { emailStatus: EmailStatus.PENDING },
          },
          { upsert: true }
        );

        sub.obtainedPoints = score;
        sub.processingState = ProcessingState.QUIZ_SCORE_FETCHED;
        sub.lastProcessedAt = new Date();
        await sub.save();

        await GradingLogModel.create({
          userId,
          courseId: quiz.courseId,
          courseworkId: quiz._id,
          submissionId: sub._id,
          googleCourseId: quiz.googleCourseId,
          googleCourseWorkId: quiz.googleCourseWorkId,
          googleSubmissionId: sub.googleSubmissionId,
          studentId: sub.studentId,
          studentEmail: sub.studentEmail ?? student?.email,
          studentName: sub.studentName ?? student?.fullName,
          action: 'QUIZ_SCORE_FETCHED',
          newGrade: score,
          maxPoints,
          returnedInClassroom: sub.submissionState === SubmissionState.RETURNED,
          verifiedAfterUpdate: true,
          metadata: { scoreSource },
        });

        summary.scoresFetched++;
      }
    }

    await SystemLogModel.create({
      userId,
      level: summary.failed > 0 ? 'WARN' : 'INFO',
      category: 'QUIZ_SYNC',
      message: `Quiz sync complete: ${summary.scoresFetched} scores fetched, ${summary.skippedUngraded} ungraded, ${summary.skippedAmbiguous} ambiguous`,
      details: summary as unknown as Record<string, unknown>,
    });

    return summary;
  }

  private async syncGoogleFormQuiz(
    userId: mongoose.Types.ObjectId | string,
    quiz: InstanceType<typeof CourseworkModel>,
    forms: forms_v1.Forms,
    studentByEmail: Map<string, { googleStudentId: string; email?: string; fullName: string }>,
    summary: QuizSyncSummary
  ) {
    if (!quiz.linkedFormId) return;

    let pageToken: string | undefined;
    const responses: forms_v1.Schema$FormResponse[] = [];

    do {
      const res = await forms.forms.responses.list({
        formId: quiz.linkedFormId,
        pageSize: 100,
        pageToken,
      });
      responses.push(...(res.data.responses ?? []));
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);

    // Detect duplicate respondent emails to avoid ambiguous matching
    const emailCounts = new Map<string, number>();
    for (const r of responses) {
      if (r.respondentEmail) {
        const email = r.respondentEmail.toLowerCase().trim();
        emailCounts.set(email, (emailCounts.get(email) ?? 0) + 1);
      }
    }

    // Fetch Form structure once to support answer-key fallback when totalScore is absent
    let formSchema: forms_v1.Schema$Form | null = null;
    try {
      const formRes = await forms.forms.get({ formId: quiz.linkedFormId });
      formSchema = formRes.data;
    } catch {
      formSchema = null;
    }

    // Build questionId -> { pointValue, correctValues } map from Form grading schema
    // and compute the actual total maximum marks from the Google Form itself.
    const answerKey = new Map<string, { pointValue: number; correctValues: string[] }>();
    let formTotalPoints = 0;

    for (const item of formSchema?.items ?? []) {
      const q = item.questionItem?.question;
      if (q?.grading?.pointValue) {
        formTotalPoints += q.grading.pointValue;
        if (q.questionId && q.grading.correctAnswers?.answers) {
          answerKey.set(q.questionId, {
            pointValue: q.grading.pointValue,
            correctValues: q.grading.correctAnswers.answers
              .map((a) => a.value ?? '')
              .filter(Boolean),
          });
        }
      }
      for (const gq of item.questionGroupItem?.questions ?? []) {
        if (gq.grading?.pointValue) {
          formTotalPoints += gq.grading.pointValue;
          if (gq.questionId && gq.grading.correctAnswers?.answers) {
            answerKey.set(gq.questionId, {
              pointValue: gq.grading.pointValue,
              correctValues: gq.grading.correctAnswers.answers
                .map((a) => a.value ?? '')
                .filter(Boolean),
            });
          }
        }
      }
    }

    const effectiveMaxPoints =
      formTotalPoints > 0 ? formTotalPoints : quiz.maxPoints > 0 ? quiz.maxPoints : 100;

    if (formTotalPoints > 0 && quiz.maxPoints !== formTotalPoints) {
      quiz.maxPoints = formTotalPoints;
      await quiz.save();
    }

    for (const resp of responses) {
      summary.processed++;

      const email = resp.respondentEmail?.toLowerCase().trim();
      if (!email) {
        summary.skippedAmbiguous++;
        continue;
      }

      if ((emailCounts.get(email) ?? 0) > 1) {
        summary.skippedAmbiguous++;
        continue;
      }

      const student = studentByEmail.get(email);
      if (!student) {
        summary.skippedAmbiguous++;
        continue;
      }

      let finalScore: number | undefined =
        resp.totalScore !== undefined && resp.totalScore !== null ? resp.totalScore : undefined;
      let scoreSource: 'GOOGLE_FORMS_API' | 'CALCULATED_FROM_ANSWER_KEY' = 'GOOGLE_FORMS_API';

      if (finalScore === undefined && answerKey.size > 0 && resp.answers) {
        let calculated = 0;
        let gradedAny = false;
        for (const [qId, ans] of Object.entries(resp.answers)) {
          const key = answerKey.get(qId);
          if (!key) continue;
          gradedAny = true;
          const submittedValues = (ans.textAnswers?.answers ?? [])
            .map((a) => (a.value ?? '').trim().toLowerCase())
            .filter(Boolean);
          const expectedValues = key.correctValues.map((v) => v.trim().toLowerCase());
          if (
            submittedValues.length === expectedValues.length &&
            expectedValues.every((v) => submittedValues.includes(v))
          ) {
            calculated += key.pointValue;
          }
        }
        if (gradedAny) {
          finalScore = calculated;
          scoreSource = 'CALCULATED_FROM_ANSWER_KEY';
        }
      }

      if (finalScore === undefined) {
        summary.skippedUngraded++;
        continue;
      }

      const maxPoints = effectiveMaxPoints;
      const pct = Number(((finalScore / maxPoints) * 100).toFixed(2));

      await QuizResponseModel.findOneAndUpdate(
        {
          userId,
          googleCourseId: quiz.googleCourseId,
          googleCourseWorkId: quiz.googleCourseWorkId,
          studentId: student.googleStudentId,
        },
        {
          $set: {
            courseId: quiz.courseId,
            courseworkId: quiz._id,
            googleFormId: quiz.linkedFormId,
            googleResponseId: resp.responseId ?? undefined,
            studentEmail: email,
            studentName: student.fullName,
            obtainedPoints: finalScore,
            maxPoints,
            percentage: pct,
            scoreSource,
            retrievedAt: new Date(),
            identityMatchConfidence: 'EXACT_EMAIL',
            isFinal: true,
          },
          $setOnInsert: { emailStatus: EmailStatus.PENDING },
        },
        { upsert: true }
      );

      await SubmissionModel.updateOne(
        {
          userId,
          courseworkId: quiz._id,
          studentId: student.googleStudentId,
        },
        {
          $set: {
            obtainedPoints: finalScore,
            processingState: ProcessingState.QUIZ_SCORE_FETCHED,
            lastProcessedAt: new Date(),
          },
        }
      );

      summary.scoresFetched++;
    }
  }
}

export const quizAutomationService = new QuizAutomationService();
