import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ShieldCheck, RefreshCw, Eye, Check } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';

interface AssignmentItem {
  _id: string;
  title: string;
  courseName: string;
  maxPoints: number;
  gradingMode?: 'AUTO_FULL_MARKS' | 'CONTENT_BASED' | 'MANUAL';
  compatibilityStatus: string;
  compatibilityReason?: string;
  submissionStats: { total: number; graded: number; unsupported: number };
  emailStats: { sent: number; failed: number };
}

interface SubmissionDetail {
  _id: string;
  studentName?: string;
  studentEmail?: string;
  submissionState: string;
  processingState: string;
  maxPoints: number;
  assignedGrade?: number;
  suggestedGrade?: number;
  gradingFeedback?: string;
  submittedAttachmentTitle?: string;
  submittedContentSummary?: string;
}

export function AssignmentsPage() {
  const queryClient = useQueryClient();
  const [selectedAssignment, setSelectedAssignment] = useState<AssignmentItem | null>(null);
  const [overrideGrades, setOverrideGrades] = useState<Record<string, string>>({});

  const { data, isLoading, error } = useQuery({
    queryKey: ['assignments'],
    queryFn: () => apiFetch<{ assignments: AssignmentItem[] }>('/api/assignments'),
  });

  const { data: subsData } = useQuery({
    queryKey: ['assignment-submissions', selectedAssignment?._id],
    queryFn: () =>
      apiFetch<{ submissions: SubmissionDetail[] }>(
        `/api/assignments/${selectedAssignment!._id}/submissions`
      ),
    enabled: Boolean(selectedAssignment?._id),
  });

  const diagMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/assignments/${id}/compatibility`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['assignments'] }),
  });

  const policyMutation = useMutation({
    mutationFn: ({ id, gradingMode }: { id: string; gradingMode: string }) =>
      apiFetch(`/api/assignments/${id}/policy`, {
        method: 'PATCH',
        body: JSON.stringify({ gradingMode }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['assignments'] }),
  });

  const approveMutation = useMutation({
    mutationFn: ({
      submissionId,
      grade,
      isOverride,
    }: {
      submissionId: string;
      grade: number;
      isOverride: boolean;
    }) =>
      apiFetch(`/api/submissions/${submissionId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ grade, isOverride }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['assignment-submissions', selectedAssignment?._id] });
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
    },
  });

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading assignments...</div>;
  if (error) return <div className="text-sm text-destructive">{error.message}</div>;

  const assignments = data?.assignments ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Assignments</h1>
        <p className="text-sm text-muted-foreground">
          Configure Mode A (Full Marks) or Mode B (Content-Based) grading and review student submissions.
        </p>
      </div>

      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
        <div>
          <strong>Google Classroom API Restriction:</strong> Google only permits grade updates on coursework created by this developer project (<code>associatedWithDeveloper=true</code>) or via an eligible Classroom Add-on.
        </div>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3.5 font-medium">Assignment</th>
                <th className="p-3.5 font-medium">Course</th>
                <th className="p-3.5 font-medium">Max</th>
                <th className="p-3.5 font-medium">Mode</th>
                <th className="p-3.5 font-medium">Compatibility</th>
                <th className="p-3.5 font-medium">Graded</th>
                <th className="p-3.5 font-medium">Emails</th>
                <th className="p-3.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {assignments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted-foreground">
                    No assignments synchronized yet.
                  </td>
                </tr>
              ) : (
                assignments.map((a) => {
                  const isCompatible = a.compatibilityStatus === 'COMPATIBLE';
                  return (
                    <tr key={a._id} className="hover:bg-muted/30">
                      <td className="p-3.5 font-medium">{a.title}</td>
                      <td className="p-3.5 text-muted-foreground">{a.courseName}</td>
                      <td className="p-3.5">{a.maxPoints}</td>
                      <td className="p-3.5">
                        <select
                          className="rounded border border-input bg-background px-2 py-1 text-xs"
                          value={a.gradingMode ?? 'AUTO_FULL_MARKS'}
                          onChange={(e) =>
                            policyMutation.mutate({ id: a._id, gradingMode: e.target.value })
                          }
                        >
                          <option value="AUTO_FULL_MARKS">Mode A: Full Marks</option>
                          <option value="CONTENT_BASED">Mode B: Content-Based</option>
                          <option value="MANUAL">Manual Only</option>
                        </select>
                      </td>
                      <td className="p-3.5">
                        {isCompatible ? (
                          <Badge variant="success">
                            <ShieldCheck className="h-3 w-3 mr-1" /> COMPATIBLE
                          </Badge>
                        ) : (
                          <Badge variant="destructive" title={a.compatibilityReason}>
                            UNSUPPORTED
                          </Badge>
                        )}
                      </td>
                      <td className="p-3.5 text-xs">
                        {a.submissionStats.graded}/{a.submissionStats.total}
                      </td>
                      <td className="p-3.5 text-xs">{a.emailStats.sent} sent</td>
                      <td className="p-3.5 text-right space-x-1.5 whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedAssignment(a)}
                        >
                          <Eye className="h-3 w-3" /> Submissions
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => diagMutation.mutate(a._id)}
                          disabled={diagMutation.isPending}
                        >
                          <RefreshCw className="h-3 w-3" />
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {selectedAssignment && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">
              Submissions — {selectedAssignment.title} (Max: {selectedAssignment.maxPoints})
            </CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setSelectedAssignment(null)}>
              Close
            </Button>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-3 font-medium">Student</th>
                  <th className="p-3 font-medium">State</th>
                  <th className="p-3 font-medium">Processing</th>
                  <th className="p-3 font-medium">Content / Feedback</th>
                  <th className="p-3 font-medium">Grade</th>
                  <th className="p-3 font-medium text-right">Approve / Override</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(subsData?.submissions ?? []).map((s) => {
                  const defaultVal =
                    overrideGrades[s._id] ??
                    String(s.suggestedGrade ?? s.assignedGrade ?? selectedAssignment.maxPoints);
                  return (
                    <tr key={s._id}>
                      <td className="p-3">
                        <div className="font-medium">{s.studentName || 'Student'}</div>
                        <div className="text-xs text-muted-foreground">{s.studentEmail}</div>
                      </td>
                      <td className="p-3 text-xs">{s.submissionState}</td>
                      <td className="p-3">
                        <Badge variant={s.processingState === 'GRADED_AND_RETURNED' ? 'success' : 'warning'}>
                          {s.processingState}
                        </Badge>
                      </td>
                      <td className="p-3 text-xs max-w-xs">
                        {s.submittedAttachmentTitle && (
                          <div className="font-medium">{s.submittedAttachmentTitle}</div>
                        )}
                        <div className="text-muted-foreground">{s.gradingFeedback || s.submittedContentSummary || '—'}</div>
                      </td>
                      <td className="p-3">
                        <input
                          type="number"
                          min={0}
                          max={selectedAssignment.maxPoints}
                          className="w-20 rounded border border-input bg-background px-2 py-1 text-xs"
                          value={defaultVal}
                          onChange={(e) =>
                            setOverrideGrades({ ...overrideGrades, [s._id]: e.target.value })
                          }
                        />
                      </td>
                      <td className="p-3 text-right">
                        <Button
                          size="sm"
                          onClick={() =>
                            approveMutation.mutate({
                              submissionId: s._id,
                              grade: Number(defaultVal),
                              isOverride: s.suggestedGrade !== Number(defaultVal),
                            })
                          }
                          disabled={approveMutation.isPending}
                        >
                          <Check className="h-3 w-3" /> Publish
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
