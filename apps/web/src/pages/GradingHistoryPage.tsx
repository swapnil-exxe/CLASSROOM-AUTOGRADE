import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';

interface GradingLogItem {
  _id: string;
  courseName: string;
  courseworkTitle: string;
  studentName?: string;
  studentEmail?: string;
  action: string;
  newGrade?: number;
  maxPoints: number;
  returnedInClassroom: boolean;
  verifiedAfterUpdate: boolean;
  errorMessage?: string;
  createdAt: string;
}

export function GradingHistoryPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['grading-logs'],
    queryFn: () => apiFetch<{ logs: GradingLogItem[] }>('/api/grading-logs'),
  });

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading grading history...</div>;
  if (error) return <div className="text-sm text-destructive">{error.message}</div>;

  const logs = data?.logs ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Grading History</h1>
        <p className="text-sm text-muted-foreground">
          Audit log of all grade updates, Classroom returns, compatibility checks, and skipped operations.
        </p>
      </div>

      <Card className="hidden md:block">
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3.5 font-medium">Time</th>
                <th className="p-3.5 font-medium">Course</th>
                <th className="p-3.5 font-medium">Assessment</th>
                <th className="p-3.5 font-medium">Student</th>
                <th className="p-3.5 font-medium">Action</th>
                <th className="p-3.5 font-medium">Marks</th>
                <th className="p-3.5 font-medium">Returned</th>
                <th className="p-3.5 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted-foreground">
                    No grading operations logged yet.
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l._id} className="hover:bg-muted/30">
                    <td className="p-3.5 text-xs text-muted-foreground">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="p-3.5 text-muted-foreground">{l.courseName}</td>
                    <td className="p-3.5 font-medium">{l.courseworkTitle}</td>
                    <td className="p-3.5">{l.studentName || l.studentEmail || 'System'}</td>
                    <td className="p-3.5">
                      <Badge
                        variant={
                          l.action === 'GRADE_UPDATED' || l.action === 'QUIZ_SCORE_FETCHED'
                            ? 'success'
                            : l.action === 'FAILED'
                              ? 'destructive'
                              : 'outline'
                        }
                      >
                        {l.action}
                      </Badge>
                    </td>
                    <td className="p-3.5">
                      {l.newGrade !== undefined ? `${l.newGrade}/${l.maxPoints}` : `—/${l.maxPoints}`}
                    </td>
                    <td className="p-3.5">{l.returnedInClassroom ? 'Yes' : 'No'}</td>
                    <td className="p-3.5 text-xs text-destructive max-w-xs truncate">
                      {l.errorMessage || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <div className="md:hidden space-y-3">
        {logs.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              No grading operations logged yet.
            </CardContent>
          </Card>
        ) : (
          logs.map((l) => (
            <Card key={l._id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">
                      {l.studentName || l.studentEmail || 'System'}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">{l.courseworkTitle}</div>
                  </div>
                  <Badge
                    variant={
                      l.action === 'GRADE_UPDATED' || l.action === 'QUIZ_SCORE_FETCHED'
                        ? 'success'
                        : l.action === 'FAILED'
                          ? 'destructive'
                          : 'outline'
                    }
                  >
                    {l.action}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    Marks:{' '}
                    <strong className="text-foreground">
                      {l.newGrade !== undefined ? `${l.newGrade}/${l.maxPoints}` : `—/${l.maxPoints}`}
                    </strong>
                  </span>
                  <span>{new Date(l.createdAt).toLocaleDateString()}</span>
                </div>
                {l.errorMessage && (
                  <div className="text-xs text-destructive">{l.errorMessage}</div>
                )}
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
