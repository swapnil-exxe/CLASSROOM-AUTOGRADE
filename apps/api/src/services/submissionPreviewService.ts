import { Response } from 'express';
import { google } from 'googleapis';
import { GoogleServiceRole } from '@autograde/shared';
import { ISubmissionAttachment, SubmissionModel } from '../models';
import { getAuthorizedOAuthClient } from './googleAuthService';

export interface PreviewAttachmentItem {
  kind: 'DRIVE_FILE' | 'LINK' | 'YOUTUBE_VIDEO';
  driveFileId?: string;
  title: string;
  mimeType?: string;
  previewType: 'PDF' | 'IMAGE' | 'GOOGLE_DOC' | 'LINK' | 'UNSUPPORTED' | 'ERROR';
  previewUrl?: string;
  externalUrl?: string;
  errorReason?: string;
}

const GOOGLE_EXPORTABLE_MIMES = new Set([
  'application/vnd.google-apps.document',
  'application/vnd.google-apps.presentation',
  'application/vnd.google-apps.spreadsheet',
]);

export class SubmissionPreviewService {
  async getSubmissionPreview(userId: string, submissionId: string) {
    const sub = await SubmissionModel.findOne({ _id: submissionId, userId });
    if (!sub) {
      throw new Error('Submission not found');
    }

    const { client } = await getAuthorizedOAuthClient(userId, GoogleServiceRole.CLASSROOM);
    const classroom = google.classroom({ version: 'v1', auth: client });
    const drive = google.drive({ version: 'v3', auth: client });

    // Refresh attachments from Classroom API if not yet stored
    let attachments: ISubmissionAttachment[] = sub.attachments ?? [];
    if (attachments.length === 0 && !sub.shortAnswerText) {
      try {
        const live = await classroom.courses.courseWork.studentSubmissions.get({
          courseId: sub.googleCourseId,
          courseWorkId: sub.googleCourseWorkId,
          id: sub.googleSubmissionId,
        });
        const liveAtts = live.data.assignmentSubmission?.attachments ?? [];
        attachments = liveAtts.map((att) => {
          if (att.driveFile) {
            return {
              kind: 'DRIVE_FILE',
              driveFileId: att.driveFile.id ?? undefined,
              title: att.driveFile.title ?? 'Google Drive File',
              url: att.driveFile.alternateLink ?? undefined,
              thumbnailUrl: att.driveFile.thumbnailUrl ?? undefined,
            };
          }
          if (att.youTubeVideo) {
            return {
              kind: 'YOUTUBE_VIDEO',
              title: att.youTubeVideo.title ?? 'YouTube Video',
              url: att.youTubeVideo.alternateLink ?? undefined,
              thumbnailUrl: att.youTubeVideo.thumbnailUrl ?? undefined,
            };
          }
          return {
            kind: 'LINK',
            title: att.link?.title ?? att.link?.url ?? 'Submitted Link',
            url: att.link?.url ?? undefined,
            thumbnailUrl: att.link?.thumbnailUrl ?? undefined,
          };
        });
        sub.attachments = attachments;
        sub.shortAnswerText = live.data.shortAnswerSubmission?.answer ?? sub.shortAnswerText;
        await sub.save();
      } catch {
        // Keep existing cached attachments if live fetch fails
      }
    }

    const items: PreviewAttachmentItem[] = [];
    let needsDriveReauth = false;

    for (const att of attachments) {
      if (att.kind !== 'DRIVE_FILE' || !att.driveFileId) {
        items.push({
          kind: att.kind,
          title: att.title || att.url || 'Attachment',
          previewType: 'LINK',
          externalUrl: att.url,
        });
        continue;
      }

      try {
        const meta = await drive.files.get({
          fileId: att.driveFileId,
          fields: 'id,name,mimeType,webViewLink',
          supportsAllDrives: true,
        });

        const mime = meta.data.mimeType || 'application/octet-stream';
        const title = meta.data.name || att.title || 'Drive File';
        const externalUrl = meta.data.webViewLink || att.url;

        if (mime === 'application/pdf') {
          items.push({
            kind: 'DRIVE_FILE',
            driveFileId: att.driveFileId,
            title,
            mimeType: mime,
            previewType: 'PDF',
            previewUrl: `/api/submissions/${sub._id}/file/${att.driveFileId}`,
            externalUrl,
          });
        } else if (mime.startsWith('image/')) {
          items.push({
            kind: 'DRIVE_FILE',
            driveFileId: att.driveFileId,
            title,
            mimeType: mime,
            previewType: 'IMAGE',
            previewUrl: `/api/submissions/${sub._id}/file/${att.driveFileId}`,
            externalUrl,
          });
        } else if (GOOGLE_EXPORTABLE_MIMES.has(mime)) {
          items.push({
            kind: 'DRIVE_FILE',
            driveFileId: att.driveFileId,
            title,
            mimeType: mime,
            previewType: 'GOOGLE_DOC',
            previewUrl: `/api/submissions/${sub._id}/file/${att.driveFileId}`,
            externalUrl,
          });
        } else {
          items.push({
            kind: 'DRIVE_FILE',
            driveFileId: att.driveFileId,
            title,
            mimeType: mime,
            previewType: 'UNSUPPORTED',
            externalUrl,
            errorReason: `File type (${mime}) cannot be rendered inline. Use "Open in Google Drive" to view it.`,
          });
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to access file in Google Drive';
        if (msg.includes('insufficient') || msg.includes('403') || msg.includes('scope')) {
          needsDriveReauth = true;
        }
        items.push({
          kind: 'DRIVE_FILE',
          driveFileId: att.driveFileId,
          title: att.title || 'Google Drive File',
          previewType: 'ERROR',
          externalUrl: att.url,
          errorReason: msg,
        });
      }
    }

    return {
      submissionId: String(sub._id),
      studentName: sub.studentName || 'Student',
      studentEmail: sub.studentEmail,
      submissionState: sub.submissionState,
      submittedAt: sub.submittedAt ?? sub.classroomUpdateTime,
      shortAnswerText: sub.shortAnswerText,
      needsDriveReauth,
      attachments: items,
    };
  }

  async streamDriveFile(userId: string, submissionId: string, fileId: string, res: Response) {
    const sub = await SubmissionModel.findOne({ _id: submissionId, userId }).lean();
    if (!sub) {
      res.status(404).json({ error: 'Submission not found' });
      return;
    }

    const { client } = await getAuthorizedOAuthClient(userId, GoogleServiceRole.CLASSROOM);
    const drive = google.drive({ version: 'v3', auth: client });

    const meta = await drive.files.get({
      fileId,
      fields: 'id,name,mimeType',
      supportsAllDrives: true,
    });

    const mime = meta.data.mimeType || 'application/octet-stream';
    const fileName = (meta.data.name || 'submission').replace(/[^a-zA-Z0-9._-]/g, '_');

    if (GOOGLE_EXPORTABLE_MIMES.has(mime)) {
      const exported = await drive.files.export(
        { fileId, mimeType: 'application/pdf' },
        { responseType: 'stream' }
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName}.pdf"`);
      exported.data.pipe(res);
      return;
    }

    const fileStream = await drive.files.get(
      { fileId, alt: 'media', supportsAllDrives: true },
      { responseType: 'stream' }
    );
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    fileStream.data.pipe(res);
  }
}

export const submissionPreviewService = new SubmissionPreviewService();
