import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ShieldCheck, RefreshCw } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';

interface AssignmentItem {
  _id: string;
  title: string;
  courseName: string;
  maxPoints: number;
  compatibilityStatus: string;
  compatibilityReason?: string;
  submissionStats: { total: number; graded: number; unsupported: number };
  emailStats: { sent: number; failed: number };
}

export function AssignmentsPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ['assignments'],
    queryFn: () => apiFetch<{ assignments: AssignmentItem[] }>('/api/assignments'),
  });

  const diagMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/assignments/${id}/compatibility`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['assignments'] }),
  });

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading assignments...</div>;
  if (error) return <div className="text-sm text-destructive">{error.message}</div>;

  const assignments = data?.assignments ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Assignments</h1>
        <p className="text-sm text-muted-foreground">
          Full-marks automation status and Google Classroom API grading compatibility.
        </p>
      </div>

      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
        <div>
          <strong>Google Classroom API Restriction:</strong> Google only permits grade modifications on coursework created by this developer project (<code>associatedWithDeveloper=true</code>) or via an eligible Classroom Add-on. Existing assignments created directly in Classroom UI are flagged as <strong>UNSUPPORTED / PERMISSION DENIED</strong> and will not be faked.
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
                <th className="p-3.5 font-medium">Submissions</th>
                <th className="p-3.5 font-medium">Compatibility</th>
                <th className="p-3.5 font-medium">Processing</th>
                <th className="p-3.5 font-medium">Email Status</th>
                <th className="p-3.5 font-medium text-right">Diagnostic</th>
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
                      <td className="p-3.5">{a.submissionStats.total}</td>
                      <td className="p-3.5">
                        {isCompatible ? (
                          <Badge variant="success">
                            <ShieldCheck className="h-3 w-3 mr-1" /> COMPATIBLE
                          </Badge>
                        ) : (
                          <Badge variant="destructive" title={a.compatibilityReason}>
                            UNSUPPORTED / DENIED
                          </Badge>
                        )}
                      </td>
                      <td className="p-3.5 text-xs">
                        {a.submissionStats.graded}/{a.submissionStats.total} graded
                      </td>
                      <td className="p-3.5 text-xs">
                        {a.emailStats.sent} sent
                        {a.emailStats.failed > 0 && (
                          <span className="text-destructive ml-1">({a.emailStats.failed} failed)</span>
                        )}
                      </td>
                      <td className="p-3.5 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => diagMutation.mutate(a._id)}
                          disabled={diagMutation.isPending}
                        >
                          <RefreshCw className="h-3 w-3" /> Check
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
    </div>
  );
}
