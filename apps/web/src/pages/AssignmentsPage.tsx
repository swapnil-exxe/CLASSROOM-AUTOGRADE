import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Info,
  Eye,
  CheckCircle2,
  ExternalLink,
  FileText,
  Send,
  AlertCircle,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { apiFetch } from '@/lib/api';

interface AssignmentItem {
  _id: string;
  title: string;
  courseName: string;
  maxPoints: number;
  compatibilityStatus: string;
  submissionStats: {
    total: number;
    submitted?: number;
    pending: number;
    graded: number;
    unsupported: number;
  };
  emailStats: { sent: number; failed: number };
}

interface SubmissionItem {
  _id: string;
  studentName?: string;
  studentEmail?: string;
  submissionState: string;
  processingState: string;
  maxPoints: number;
  assignedGrade?: number;
  obtainedPoints?: number;
  gradingFeedback?: string;
  submittedAt?: string;
  classroomUpdateTime?: string;
  emailStatus: string;
}

interface PreviewResponse {
  submissionId: string;
  studentName: string;
  studentEmail?: string;
  submissionState: string;
  submittedAt?: string;
  shortAnswerText?: string;
  needsDriveReauth: boolean;
  attachments: Array<{
    kind: string;
    driveFileId?: string;
    title: string;
    mimeType?: string;
    previewType: 'PDF' | 'IMAGE' | 'GOOGLE_DOC' | 'LINK' | 'UNSUPPORTED' | 'ERROR';
    previewUrl?: string;
    externalUrl?: string;
    errorReason?: string;
  }>;
}

export function AssignmentsPage() {
  const queryClient = useQueryClient();
  const [selectedAssignment, setSelectedAssignment] = useState<AssignmentItem | null>(null);
  const [showOnlySubmitted, setShowOnlySubmitted] = useState(true);
  const [previewSubmissionId, setPreviewSubmissionId] = useState<string | null>(null);
  const [gradingSubmission, setGradingSubmission] = useState<SubmissionItem | null>(null);
  const [gradeInput, setGradeInput] = useState('');
  const [feedbackInput, setFeedbackInput] = useState('');
  const [sendEmailOnGrade, setSendEmailOnGrade] = useState(true);
  const [gradeFeedbackMsg, setGradeFeedbackMsg] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['assignments'],
    queryFn: () => apiFetch<{ assignments: AssignmentItem[] }>('/api/assignments'),
  });

  const { data: settingsData } = useQuery({
    queryKey: ['settings'],
    queryFn: () =>
      apiFetch<{ settings: { assignmentsEnabled: boolean; isPaused: boolean } }>('/api/settings'),
  });

  const { data: subsData, isLoading: subsLoading } = useQuery({
    queryKey: ['assignment-submissions', selectedAssignment?._id],
    queryFn: () =>
      apiFetch<{ submissions: SubmissionItem[] }>(
        `/api/assignments/${selectedAssignment!._id}/submissions`
      ),
    enabled: Boolean(selectedAssignment?._id),
  });

  const {
    data: previewData,
    isLoading: previewLoading,
    error: previewError,
  } = useQuery({
    queryKey: ['submission-preview', previewSubmissionId],
    queryFn: () => apiFetch<PreviewResponse>(`/api/submissions/${previewSubmissionId}/preview`),
    enabled: Boolean(previewSubmissionId),
  });

  const gradeMutation = useMutation({
    mutationFn: ({
      submissionId,
      grade,
      feedback,
      sendEmail,
    }: {
      submissionId: string;
      grade: number;
      feedback?: string;
      sendEmail: boolean;
    }) =>
      apiFetch(`/api/submissions/${submissionId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ grade, feedback, isOverride: true, sendEmail }),
      }),
    onSuccess: () => {
      setGradeFeedbackMsg('Marks published successfully.');
      setGradingSubmission(null);
      queryClient.invalidateQueries({ queryKey: ['assignment-submissions', selectedAssignment?._id] });
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
      queryClient.invalidateQueries({ queryKey: ['students'] });
    },
    onError: (err: Error) => setGradeFeedbackMsg(err.message),
  });

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading assignments...</div>;
  if (error) return <div className="text-sm text-destructive">{error.message}</div>;

  const assignments = data?.assignments ?? [];
  const autoFullMarksActive =
    Boolean(settingsData?.settings?.assignmentsEnabled) && !settingsData?.settings?.isPaused;

  const allSubmissions = subsData?.submissions ?? [];
  const visibleSubmissions = showOnlySubmitted
    ? allSubmissions.filter(
        (s) => s.submissionState === 'TURNED_IN' || s.submissionState === 'RETURNED'
      )
    : allSubmissions;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Assignments</h1>
        <p className="text-sm text-muted-foreground">
          View assignments, preview actual student submissions, and award full or manual marks.
        </p>
      </div>

      <div className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-3.5 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
        <Info className="h-4 w-4 shrink-0 mt-0.5" />
        <div>
          <strong>Google Classroom Sync Note:</strong> Google Classroom only allows third-party apps to push grades back into Classroom for assignments created by the app itself (or an approved Classroom Add-on). For existing assignments created on Classroom, you can preview all submitted files, record marks here, and send individual result emails via your Gmail.
        </div>
      </div>

      {/* Desktop Table */}
      <Card className="hidden md:block">
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3.5 font-medium">Assignment</th>
                <th className="p-3.5 font-medium">Course</th>
                <th className="p-3.5 font-medium">Max Marks</th>
                <th className="p-3.5 font-medium">Submitted</th>
                <th className="p-3.5 font-medium">Pending</th>
                <th className="p-3.5 font-medium">Grading Status</th>
                <th className="p-3.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {assignments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground">
                    No assignments synchronized yet.
                  </td>
                </tr>
              ) : (
                assignments.map((a) => (
                  <tr key={a._id} className="hover:bg-muted/30 transition-colors">
                    <td className="p-3.5 font-medium">{a.title}</td>
                    <td className="p-3.5 text-muted-foreground text-xs">{a.courseName}</td>
                    <td className="p-3.5 tabular-nums">{a.maxPoints}</td>
                    <td className="p-3.5 tabular-nums">
                      <span className="font-semibold">{a.submissionStats.submitted ?? 0}</span>
                      <span className="text-muted-foreground text-xs"> / {a.submissionStats.total}</span>
                    </td>
                    <td className="p-3.5">
                      {a.submissionStats.pending > 0 ? (
                        <Badge variant="warning">{a.submissionStats.pending} pending</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">0</span>
                      )}
                    </td>
                    <td className="p-3.5">
                      <Badge variant={autoFullMarksActive ? 'success' : 'outline'}>
                        {autoFullMarksActive ? 'Automatic Full Marks' : 'Manual Grading'}
                      </Badge>
                    </td>
                    <td className="p-3.5 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelectedAssignment(a);
                          setGradeFeedbackMsg(null);
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" /> View Submissions
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Mobile Cards */}
      <div className="md:hidden space-y-3">
        {assignments.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              No assignments synchronized yet.
            </CardContent>
          </Card>
        ) : (
          assignments.map((a) => (
            <Card key={a._id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm">{a.title}</div>
                    <div className="text-xs text-muted-foreground">{a.courseName}</div>
                  </div>
                  <Badge variant={autoFullMarksActive ? 'success' : 'outline'}>
                    {autoFullMarksActive ? 'Auto' : 'Manual'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Max: <strong className="text-foreground">{a.maxPoints}</strong></span>
                  <span>Submitted: <strong className="text-foreground">{a.submissionStats.submitted ?? 0}/{a.submissionStats.total}</strong></span>
                  <span>Pending: <strong className="text-foreground">{a.submissionStats.pending}</strong></span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    setSelectedAssignment(a);
                    setGradeFeedbackMsg(null);
                  }}
                >
                  <Eye className="h-3.5 w-3.5" /> View Submissions
                </Button>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {/* Submissions Modal */}
      <Modal
        open={Boolean(selectedAssignment)}
        onClose={() => setSelectedAssignment(null)}
        title={`Submissions — ${selectedAssignment?.title ?? ''}`}
        subtitle={`${selectedAssignment?.courseName ?? ''} • Max Marks: ${selectedAssignment?.maxPoints ?? 0}`}
        maxWidthClass="max-w-5xl"
        headerActions={
          <Button
            size="sm"
            variant={showOnlySubmitted ? 'default' : 'outline'}
            onClick={() => setShowOnlySubmitted(!showOnlySubmitted)}
          >
            {showOnlySubmitted ? 'Submitted Only' : 'All Students'}
          </Button>
        }
      >
        {gradeFeedbackMsg && (
          <div className="mx-5 mt-4 rounded-lg border border-border bg-muted/50 p-2.5 text-xs">
            {gradeFeedbackMsg}
          </div>
        )}

        {subsLoading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Loading submissions...</div>
        ) : (
          <>
            {/* Desktop Submissions Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-3.5 font-medium">Student</th>
                    <th className="p-3.5 font-medium">Status</th>
                    <th className="p-3.5 font-medium">Submission Date</th>
                    <th className="p-3.5 font-medium">Current Marks</th>
                    <th className="p-3.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visibleSubmissions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-muted-foreground">
                        No submitted work found for this filter.
                      </td>
                    </tr>
                  ) : (
                    visibleSubmissions.map((s) => {
                      const currentMarks = s.obtainedPoints ?? s.assignedGrade;
                      const subDate = s.submittedAt || s.classroomUpdateTime;
                      return (
                        <tr key={s._id} className="hover:bg-muted/30">
                          <td className="p-3.5">
                            <div className="font-medium">{s.studentName || 'Student'}</div>
                            <div className="text-xs text-muted-foreground">{s.studentEmail || '—'}</div>
                          </td>
                          <td className="p-3.5">
                            <Badge
                              variant={
                                s.submissionState === 'TURNED_IN' || s.submissionState === 'RETURNED'
                                  ? 'success'
                                  : 'outline'
                              }
                            >
                              {s.submissionState}
                            </Badge>
                          </td>
                          <td className="p-3.5 text-xs text-muted-foreground tabular-nums">
                            {subDate ? new Date(subDate).toLocaleString() : '—'}
                          </td>
                          <td className="p-3.5 font-medium tabular-nums">
                            {currentMarks !== undefined && currentMarks !== null
                              ? `${currentMarks} / ${selectedAssignment?.maxPoints}`
                              : `— / ${selectedAssignment?.maxPoints}`}
                          </td>
                          <td className="p-3.5 text-right space-x-2 whitespace-nowrap">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setPreviewSubmissionId(s._id)}
                            >
                              <FileText className="h-3.5 w-3.5" /> Preview
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => {
                                setGradingSubmission(s);
                                setGradeInput(
                                  String(currentMarks ?? selectedAssignment?.maxPoints ?? 100)
                                );
                                setFeedbackInput(s.gradingFeedback ?? '');
                              }}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Grade
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Submissions Cards */}
            <div className="md:hidden p-4 space-y-3">
              {visibleSubmissions.length === 0 ? (
                <div className="text-center text-sm text-muted-foreground py-6">
                  No submitted work found.
                </div>
              ) : (
                visibleSubmissions.map((s) => {
                  const currentMarks = s.obtainedPoints ?? s.assignedGrade;
                  return (
                    <div key={s._id} className="rounded-xl border border-border p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-medium text-sm">{s.studentName || 'Student'}</div>
                          <div className="text-xs text-muted-foreground">{s.studentEmail}</div>
                        </div>
                        <Badge variant="success">{s.submissionState}</Badge>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Marks:{' '}
                        <strong className="text-foreground">
                          {currentMarks ?? '—'} / {selectedAssignment?.maxPoints}
                        </strong>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          onClick={() => setPreviewSubmissionId(s._id)}
                        >
                          <FileText className="h-3.5 w-3.5" /> Preview
                        </Button>
                        <Button
                          size="sm"
                          className="flex-1"
                          onClick={() => {
                            setGradingSubmission(s);
                            setGradeInput(
                              String(currentMarks ?? selectedAssignment?.maxPoints ?? 100)
                            );
                            setFeedbackInput(s.gradingFeedback ?? '');
                          }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Grade
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </Modal>

      {/* Actual Submission Preview Modal */}
      <Modal
        open={Boolean(previewSubmissionId)}
        onClose={() => setPreviewSubmissionId(null)}
        title={`Submission Preview — ${previewData?.studentName || 'Loading...'}`}
        subtitle={
          previewData?.submittedAt
            ? `Submitted: ${new Date(previewData.submittedAt).toLocaleString()}`
            : undefined
        }
        maxWidthClass="max-w-4xl"
      >
        <div className="p-5 space-y-4">
          {previewLoading && (
            <div className="text-sm text-muted-foreground py-8 text-center">
              Loading actual submission files from Google Drive...
            </div>
          )}

          {previewError && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{previewError.message}</span>
            </div>
          )}

          {previewData?.needsDriveReauth && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
              <span>
                Google Drive read permission is needed to preview files inline. Reconnect Google Classroom to grant Drive read access.
              </span>
              <Link to="/connections">
                <Button size="sm" variant="outline">
                  Reconnect
                </Button>
              </Link>
            </div>
          )}

          {previewData?.shortAnswerText && (
            <div className="rounded-lg border border-border p-3 bg-muted/30">
              <div className="text-xs font-medium text-muted-foreground mb-1">
                Student Written Answer
              </div>
              <p className="text-sm whitespace-pre-wrap">{previewData.shortAnswerText}</p>
            </div>
          )}

          {previewData &&
            previewData.attachments.length === 0 &&
            !previewData.shortAnswerText && (
              <div className="text-sm text-muted-foreground py-6 text-center">
                This submission has no attached files or written text.
              </div>
            )}

          {previewData?.attachments.map((att, idx) => (
            <div key={idx} className="border border-border rounded-xl overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 bg-muted/50 border-b border-border text-xs">
                <span className="font-medium truncate">{att.title}</span>
                {att.externalUrl && (
                  <a
                    href={att.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-primary hover:underline shrink-0"
                  >
                    Open in Google Drive <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {(att.previewType === 'PDF' || att.previewType === 'GOOGLE_DOC') &&
                att.previewUrl && (
                  <iframe
                    title={att.title}
                    src={att.previewUrl}
                    className="w-full h-[55vh] bg-white"
                  />
                )}

              {att.previewType === 'IMAGE' && att.previewUrl && (
                <div className="p-4 flex justify-center bg-muted/20">
                  <img
                    src={att.previewUrl}
                    alt={att.title}
                    className="max-h-[55vh] object-contain rounded"
                  />
                </div>
              )}

              {att.previewType === 'LINK' && att.externalUrl && (
                <div className="p-4 text-xs">
                  <a
                    href={att.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline break-all"
                  >
                    {att.externalUrl}
                  </a>
                </div>
              )}

              {(att.previewType === 'UNSUPPORTED' || att.previewType === 'ERROR') && (
                <div className="p-4 text-xs text-destructive bg-destructive/5">
                  {att.errorReason || 'Unable to preview this file inline.'}
                </div>
              )}
            </div>
          ))}
        </div>
      </Modal>

      {/* Manual Grade Modal */}
      <Modal
        open={Boolean(gradingSubmission && selectedAssignment)}
        onClose={() => setGradingSubmission(null)}
        title="Publish Grade"
        subtitle={`${gradingSubmission?.studentName ?? ''} — ${selectedAssignment?.title ?? ''}`}
        maxWidthClass="max-w-md"
      >
        {gradingSubmission && selectedAssignment && (
          <div className="p-5 space-y-4 text-sm">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Marks (out of {selectedAssignment.maxPoints})
              </label>
              <input
                type="number"
                min={0}
                max={selectedAssignment.maxPoints}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
                value={gradeInput}
                onChange={(e) => setGradeInput(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Feedback (Optional)
              </label>
              <textarea
                rows={3}
                placeholder="Great work! Clear structure..."
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                value={feedbackInput}
                onChange={(e) => setFeedbackInput(e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={sendEmailOnGrade}
                onChange={(e) => setSendEmailOnGrade(e.target.checked)}
              />
              Send result email to {gradingSubmission.studentEmail || 'student'} via Teacher Gmail
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setGradingSubmission(null)}>
                Cancel
              </Button>
              <Button
                disabled={gradeMutation.isPending}
                onClick={() =>
                  gradeMutation.mutate({
                    submissionId: gradingSubmission._id,
                    grade: Number(gradeInput),
                    feedback: feedbackInput.trim() || undefined,
                    sendEmail: sendEmailOnGrade,
                  })
                }
              >
                <Send className="h-3.5 w-3.5" />
                {gradeMutation.isPending ? 'Publishing...' : 'Publish Grade'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
