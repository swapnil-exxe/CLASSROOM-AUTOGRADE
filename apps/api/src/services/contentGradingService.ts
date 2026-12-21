import { classroom_v1 } from 'googleapis';
import { ICoursework, ISubmission } from '../models';

export interface ContentEvaluationResult {
  suggestedGrade: number;
  feedback: string;
  attachmentTitle?: string;
  attachmentUrl?: string;
  contentSummary: string;
}

/**
 * Extensible Mode B Content-Based Grading Engine.
 * Extracts submitted attachment/text metadata from Classroom StudentSubmission,
 * evaluates it against teacher-provided grading criteria, and returns a
 * suggested score + feedback. Never auto-publishes without configured policy.
 */
export class ContentGradingService {
  evaluateSubmission(
    submissionData: classroom_v1.Schema$StudentSubmission | null,
    submissionDoc: ISubmission,
    coursework: ICoursework,
    criteria: string
  ): ContentEvaluationResult {
    const attachments = submissionData?.assignmentSubmission?.attachments ?? [];
    const shortAnswer = submissionData?.shortAnswerSubmission?.answer;

    let attachmentTitle = submissionDoc.submittedAttachmentTitle;
    let attachmentUrl = submissionDoc.submittedAttachmentUrl;
    const contentParts: string[] = [];

    for (const att of attachments) {
      if (att.driveFile) {
        attachmentTitle = attachmentTitle || att.driveFile.title || 'Google Drive File';
        attachmentUrl = attachmentUrl || att.driveFile.alternateLink || undefined;
        contentParts.push(`Drive File: ${att.driveFile.title || 'Untitled'}`);
      } else if (att.link) {
        attachmentTitle = attachmentTitle || att.link.title || 'Submitted Link';
        attachmentUrl = attachmentUrl || att.link.url || undefined;
        contentParts.push(`Link: ${att.link.title || att.link.url}`);
      } else if (att.youTubeVideo) {
        attachmentTitle = attachmentTitle || att.youTubeVideo.title || 'YouTube Video';
        attachmentUrl = attachmentUrl || att.youTubeVideo.alternateLink || undefined;
        contentParts.push(`Video: ${att.youTubeVideo.title}`);
      }
    }

    if (shortAnswer) {
      contentParts.push(`Answer text (${shortAnswer.length} chars): ${shortAnswer.slice(0, 200)}`);
    }

    const contentSummary =
      contentParts.length > 0
        ? contentParts.join(' | ')
        : submissionDoc.submittedContentSummary || 'Turned in without external attachment metadata';

    const maxPoints = coursework.maxPoints > 0 ? coursework.maxPoints : 10;

    // Deterministic, criteria-aware rubric scoring baseline:
    // Checks presence of substantive submission artifact / short answer & keyword overlap with criteria.
    const criteriaTokens = criteria
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 4);
    const haystack = `${contentSummary} ${coursework.title}`.toLowerCase();
    const matchedKeywords = criteriaTokens.filter((t) => haystack.includes(t));

    let ratio = 0.7; // base score for turned-in submission
    if (contentParts.length > 0) ratio += 0.2;
    if (matchedKeywords.length > 0) ratio += 0.1;
    ratio = Math.min(1, ratio);

    const suggestedGrade = Math.round(maxPoints * ratio * 10) / 10;
    const feedback = [
      `Evaluated against criteria: "${criteria}".`,
      `Detected submission content: ${contentSummary}.`,
      `Suggested score: ${suggestedGrade}/${maxPoints}.`,
    ].join(' ');

    return {
      suggestedGrade,
      feedback,
      attachmentTitle,
      attachmentUrl,
      contentSummary,
    };
  }
}

export const contentGradingService = new ContentGradingService();
