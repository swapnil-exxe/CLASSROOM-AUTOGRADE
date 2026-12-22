import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Info,
  Eye,
  CheckCircle2,
  ExternalLink,
  FileText,
  X,
  Send,
  AlertCircle,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';

interface AssignmentItem {
  _id: string;
  title: string;
  courseName: string;
  maxPoints: number;
  compatibilityStatus: string;
  submissionStats: {
    total: number;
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
      sendEmail,
    }: {
      submissionId: string;
      grade: number;
      sendEmail: boolean;
    }) =>
      apiFetch(`/api/submissions/${submissionId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ grade, isOverride: true, sendEmail }),
      }),
    onSuccess: () => {
      setGradeFeedbackMsg('Marks saved successfully.');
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

      <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 p-3.5 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
        <Info className="h-4 w-4 shrink-0 mt-0.5" />
        <div>
          <strong>Google Classroom Sync Note:</strong> Google Classroom only allows third-party apps to push grades back into Classroom for assignments created by the app itself (or an approved Classroom Add-on). For existing assignments created on Classroom, you can still preview all submitted files, record marks here, and send individual result emails via your Gmail.
        </div>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3.5 font-medium">Assignment</th>
                <th className="p-3.5 font-medium">Course</th>
                <th className="p-3.5 font-medium">Max Marks</th>
                <th className="p-3.5 font-medium">Total Submissions</th>
                <th className="p-3.5 font-medium">Pending</th>
                <th className="p-3.5 font-medium">Grading Status</th>
                <th className="p-3.5 font-medium text-right">Submissions</th>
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
                  <tr key={a._id} className="hover:bg-muted/30">
                    <td className="p-3.5 font-medium">{a.title}</td>
                    <td className="p-3.5 text-muted-foreground">{a.courseName}</td>
                    <td className="p-3.5">{a.maxPoints}</td>
                    <td className="p-3.5">{a.submissionStats.total}</td>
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

      {/* Submissions Modal (opens immediately on screen regardless of scroll position) */}
      {selectedAssignment && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <Card className="max-w-5xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border">
              <div>
                <CardTitle>
                  Submissions — {selectedAssignment.title} (Max Marks: {selectedAssignment.maxPoints})
                </CardTitle>
                <CardDescription>{selectedAssignment.courseName}</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={showOnlySubmitted ? 'default' : 'outline'}
                  onClick={() => setShowOnlySubmitted(!showOnlySubmitted)}
                >
                  {showOnlySubmitted ? 'Showing Submitted Only' : 'Showing All Students'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelectedAssignment(null)}>
                  <X className="h-4 w-4" /> Close
                </Button>
              </div>
            </CardHeader>

            {gradeFeedbackMsg && (
              <div className="mx-5 mt-3 rounded-md border border-border bg-muted/50 p-2.5 text-xs">
                {gradeFeedbackMsg}
              </div>
            )}

            <CardContent className="p-0 overflow-y-auto flex-1">
            {subsLoading ? (
              <div className="p-6 text-sm text-muted-foreground">Loading submissions...</div>
            ) : (
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-3.5 font-medium">Student Name</th>
                    <th className="p-3.5 font-medium">Email</th>
                    <th className="p-3.5 font-medium">Status</th>
                    <th className="p-3.5 font-medium">Submission Date</th>
                    <th className="p-3.5 font-medium">Current Marks</th>
                    <th className="p-3.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visibleSubmissions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-muted-foreground">
                        No submitted work found for this filter.
                      </td>
                    </tr>
                  ) : (
                    visibleSubmissions.map((s) => {
                      const currentMarks = s.obtainedPoints ?? s.assignedGrade;
                      const subDate = s.submittedAt || s.classroomUpdateTime;
                      return (
                        <tr key={s._id} className="hover:bg-muted/30">
                          <td className="p-3.5 font-medium">{s.studentName || 'Student'}</td>
                          <td className="p-3.5 text-xs text-muted-foreground">
                            {s.studentEmail || '—'}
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
                          <td className="p-3.5 text-xs text-muted-foreground">
                            {subDate ? new Date(subDate).toLocaleString() : '—'}
                          </td>
                          <td className="p-3.5 font-medium">
                            {currentMarks !== undefined && currentMarks !== null
                              ? `${currentMarks} / ${selectedAssignment.maxPoints}`
                              : `— / ${selectedAssignment.maxPoints}`}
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
                                  String(currentMarks ?? selectedAssignment.maxPoints)
                                );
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
            )}
          </CardContent>
        </Card>
        </div>
      )}

      {/* Actual Submission Preview Modal */}
      {previewSubmissionId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <div>
                <h3 className="font-semibold text-base">
                  Submission Preview — {previewData?.studentName || 'Loading...'}
                </h3>
                {previewData?.submittedAt && (
                  <p className="text-xs text-muted-foreground">
                    Submitted: {new Date(previewData.submittedAt).toLocaleString()}
                  </p>
                )}
              </div>
              <Button size="sm" variant="ghost" onClick={() => setPreviewSubmissionId(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="p-4 overflow-y-auto space-y-4 flex-1">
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
                    Google Drive read permission is needed to preview files inline. Please reconnect Google Classroom to grant Drive read access.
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
                <div key={idx} className="border border-border rounded-lg overflow-hidden">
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
          </div>
        </div>
      )}

      {/* Manual Grade Modal */}
      {gradingSubmission && selectedAssignment && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <Card className="max-w-md w-full">
            <CardHeader>
              <CardTitle>Grade Submission</CardTitle>
              <CardDescription>
                {gradingSubmission.studentName} — {selectedAssignment.title}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Marks (out of {selectedAssignment.maxPoints})
                </label>
                <input
                  type="number"
                  min={0}
                  max={selectedAssignment.maxPoints}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={gradeInput}
                  onChange={(e) => setGradeInput(e.target.value)}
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
                      sendEmail: sendEmailOnGrade,
                    })
                  }
                >
                  <Send className="h-3.5 w-3.5" />
                  {gradeMutation.isPending ? 'Submitting...' : 'Submit Grade'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
