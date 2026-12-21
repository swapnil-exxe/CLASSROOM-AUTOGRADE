import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';

interface QuizResultItem {
  _id: string;
  quizTitle: string;
  courseName: string;
  studentName?: string;
  studentEmail?: string;
  obtainedPoints?: number;
  maxPoints: number;
  percentage?: number;
  scoreSource: string;
  emailStatus: string;
  retrievedAt: string;
}

export function QuizzesPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['quizzes'],
    queryFn: () => apiFetch<{ quizResults: QuizResultItem[] }>('/api/quizzes'),
  });

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading quiz results...</div>;
  if (error) return <div className="text-sm text-destructive">{error.message}</div>;

  const items = data?.quizResults ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Quizzes</h1>
        <p className="text-sm text-muted-foreground">
          Actual quiz marks retrieved from Google Classroom and Google Forms API.
        </p>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3.5 font-medium">Quiz</th>
                <th className="p-3.5 font-medium">Course</th>
                <th className="p-3.5 font-medium">Student</th>
                <th className="p-3.5 font-medium">Marks Obtained</th>
                <th className="p-3.5 font-medium">Maximum Marks</th>
                <th className="p-3.5 font-medium">Percentage</th>
                <th className="p-3.5 font-medium">Source</th>
                <th className="p-3.5 font-medium">Email Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted-foreground">
                    No quiz results fetched yet.
                  </td>
                </tr>
              ) : (
                items.map((q) => (
                  <tr key={q._id} className="hover:bg-muted/30">
                    <td className="p-3.5 font-medium">{q.quizTitle}</td>
                    <td className="p-3.5 text-muted-foreground">{q.courseName}</td>
                    <td className="p-3.5">
                      <div>{q.studentName || 'Student'}</div>
                      <div className="text-xs text-muted-foreground">{q.studentEmail}</div>
                    </td>
                    <td className="p-3.5 font-semibold">{q.obtainedPoints ?? '—'}</td>
                    <td className="p-3.5">{q.maxPoints}</td>
                    <td className="p-3.5">{q.percentage !== undefined ? `${q.percentage}%` : '—'}</td>
                    <td className="p-3.5 text-xs text-muted-foreground">{q.scoreSource}</td>
                    <td className="p-3.5">
                      <Badge
                        variant={
                          q.emailStatus === 'SENT'
                            ? 'success'
                            : q.emailStatus === 'FAILED'
                              ? 'destructive'
                              : 'warning'
                        }
                      >
                        {q.emailStatus}
                      </Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
