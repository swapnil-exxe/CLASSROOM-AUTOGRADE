import React from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Download, Clock, CheckCircle2, XCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';

interface AssessmentItem {
  courseworkId: string;
  title: string;
  kind: string;
  maxPoints: number;
  isSubmitted: boolean;
  isGraded: boolean;
  isLate: boolean;
  obtainedMarks?: number;
  statusLabel: string;
  statusColor: 'GREEN' | 'RED' | 'YELLOW' | 'BLUE' | 'ORANGE';
  submittedAt?: string;
}

interface StudentDetailResponse {
  student: {
    _id: string;
    fullName: string;
    email?: string;
    googleStudentId: string;
    courseName: string;
  };
  summary: {
    totalAssignments: number;
    assignmentsSubmitted: number;
    assignmentsMissing: number;
    assignmentsGraded: number;
    totalQuizzes: number;
    quizzesSubmitted: number;
    quizzesMissing: number;
    quizzesGraded: number;
    assignmentMarksObtained: number;
    assignmentPossibleGradedMarks: number;
    quizMarksObtained: number;
    quizPossibleGradedMarks: number;
    totalMarksObtained: number;
    totalPossibleGradedMarks: number;
    assignmentCompletionPct: number;
    quizCompletionPct: number;
    overallCompletionPct: number;
    assignmentAveragePct: number | null;
    quizAveragePct: number | null;
    overallGradedPct: number | null;
  };
  assignments: AssessmentItem[];
  quizzes: AssessmentItem[];
  timeline: Array<{
    timestamp: string;
    type: string;
    title: string;
    description: string;
  }>;
}

function statusBadgeVariant(color: AssessmentItem['statusColor']) {
  if (color === 'GREEN' || color === 'BLUE') return 'success';
  if (color === 'YELLOW' || color === 'ORANGE') return 'warning';
  return 'destructive';
}

function ProgressBar({ label, value, colorClass = 'bg-primary' }: { label: string; value: number | null; colorClass?: string }) {
  const pct = value ?? 0;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-semibold">{value !== null ? `${value}%` : 'No graded items yet'}</span>
      </div>
      <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
        <div className={`h-full ${colorClass} transition-all`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function StudentProfilePage() {
  const { studentId } = useParams<{ studentId: string }>();

  const { data, isLoading, error } = useQuery({
    queryKey: ['student-detail', studentId],
    queryFn: () => apiFetch<StudentDetailResponse>(`/api/students/${studentId}`),
    enabled: Boolean(studentId),
  });

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading student profile...</div>;
  if (error) return <div className="text-sm text-destructive">{error.message}</div>;
  if (!data) return null;

  const { student, summary, assignments, quizzes, timeline } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/students"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Students
          </Link>
          <h1 className="text-2xl font-bold tracking-tight">{student.fullName}</h1>
          <p className="text-sm text-muted-foreground">
            {student.email || 'No email'} • {student.courseName}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open(`/api/students/${student._id}/export?format=csv`, '_blank')}
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open(`/api/students/${student._id}/export?format=excel`, '_blank')}
          >
            <Download className="h-3.5 w-3.5" /> Export Excel
          </Button>
        </div>
      </div>

      {/* A. Performance Overview Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Assignments</div>
            <div className="text-2xl font-bold mt-1">
              {summary.assignmentsSubmitted}/{summary.totalAssignments}
            </div>
            <div className="text-xs text-red-500 mt-0.5">{summary.assignmentsMissing} missing</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Assignments Graded</div>
            <div className="text-2xl font-bold mt-1">{summary.assignmentsGraded}</div>
            <div className="text-xs text-muted-foreground mt-0.5">
              {summary.assignmentMarksObtained}/{summary.assignmentPossibleGradedMarks} marks
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Quizzes</div>
            <div className="text-2xl font-bold mt-1">
              {summary.quizzesSubmitted}/{summary.totalQuizzes}
            </div>
            <div className="text-xs text-red-500 mt-0.5">{summary.quizzesMissing} missing</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Total Marks Obtained</div>
            <div className="text-2xl font-bold mt-1">
              {summary.totalPossibleGradedMarks > 0
                ? `${summary.totalMarksObtained}/${summary.totalPossibleGradedMarks}`
                : '—'}
            </div>
            <div className="text-xs text-muted-foreground mt-0.5">
              Graded Avg: {summary.overallGradedPct !== null ? `${summary.overallGradedPct}%` : '—'}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Overall Completion</div>
            <div className="text-2xl font-bold mt-1">{summary.overallCompletionPct}%</div>
            <div className="text-xs text-muted-foreground mt-0.5">Submitted vs assigned</div>
          </CardContent>
        </Card>
      </div>

      {/* Academic Performance Analytics */}
      <Card>
        <CardHeader>
          <CardTitle>Academic Performance &amp; Completion Analytics</CardTitle>
          <CardDescription>
            Submission completion is tracked separately from graded marks percentage (ungraded work is not counted as zero).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-4">
            <ProgressBar label="Assignment Completion %" value={summary.assignmentCompletionPct} />
            <ProgressBar label="Quiz Completion %" value={summary.quizCompletionPct} />
            <ProgressBar label="Overall Submission Completion %" value={summary.overallCompletionPct} />
          </div>
          <div className="space-y-4">
            <ProgressBar
              label="Assignment Graded Average %"
              value={summary.assignmentAveragePct}
              colorClass="bg-emerald-500"
            />
            <ProgressBar
              label="Quiz Graded Average %"
              value={summary.quizAveragePct}
              colorClass="bg-emerald-500"
            />
            <ProgressBar
              label="Overall Graded Marks %"
              value={summary.overallGradedPct}
              colorClass="bg-emerald-600"
            />
          </div>
        </CardContent>
      </Card>

      {/* B. Assignment Tracking */}
      <Card>
        <CardHeader>
          <CardTitle>Assignment Tracking ({assignments.length})</CardTitle>
          <CardDescription>
            Every assignment in {student.courseName} — ungraded submissions still count as submitted.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3.5 font-medium">No.</th>
                <th className="p-3.5 font-medium">Assignment</th>
                <th className="p-3.5 font-medium">Status</th>
                <th className="p-3.5 font-medium">Marks</th>
                <th className="p-3.5 font-medium">Submission Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {assignments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-muted-foreground">
                    No assignments in this course.
                  </td>
                </tr>
              ) : (
                assignments.map((a, idx) => (
                  <tr key={a.courseworkId} className="hover:bg-muted/30">
                    <td className="p-3.5 text-muted-foreground">{idx + 1}</td>
                    <td className="p-3.5 font-medium flex items-center gap-2">
                      {a.isSubmitted ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                      ) : (
                        <XCircle className="h-4 w-4 text-red-500 shrink-0" />
                      )}
                      {a.title}
                    </td>
                    <td className="p-3.5">
                      <Badge variant={statusBadgeVariant(a.statusColor)}>{a.statusLabel}</Badge>
                    </td>
                    <td className="p-3.5 font-medium">
                      {a.isGraded ? `${a.obtainedMarks}/${a.maxPoints}` : `—/${a.maxPoints}`}
                    </td>
                    <td className="p-3.5 text-xs text-muted-foreground">
                      {a.submittedAt ? new Date(a.submittedAt).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* C. Quiz Tracking */}
      <Card>
        <CardHeader>
          <CardTitle>Quiz Performance ({quizzes.length})</CardTitle>
          <CardDescription>
            Assigned: {summary.totalQuizzes} • Submitted: {summary.quizzesSubmitted} • Missing:{' '}
            {summary.quizzesMissing} • Graded: {summary.quizzesGraded} • Total Marks:{' '}
            {summary.quizMarksObtained}/{summary.quizPossibleGradedMarks}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3.5 font-medium">No.</th>
                <th className="p-3.5 font-medium">Quiz</th>
                <th className="p-3.5 font-medium">Status</th>
                <th className="p-3.5 font-medium">Marks</th>
                <th className="p-3.5 font-medium">Submission Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {quizzes.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-muted-foreground">
                    No quizzes in this course.
                  </td>
                </tr>
              ) : (
                quizzes.map((q, idx) => (
                  <tr key={q.courseworkId} className="hover:bg-muted/30">
                    <td className="p-3.5 text-muted-foreground">{idx + 1}</td>
                    <td className="p-3.5 font-medium">{q.title}</td>
                    <td className="p-3.5">
                      <Badge variant={statusBadgeVariant(q.statusColor)}>{q.statusLabel}</Badge>
                    </td>
                    <td className="p-3.5 font-medium">
                      {q.isGraded ? `${q.obtainedMarks}/${q.maxPoints}` : `—/${q.maxPoints}`}
                    </td>
                    <td className="p-3.5 text-xs text-muted-foreground">
                      {q.submittedAt ? new Date(q.submittedAt).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Student Activity Timeline */}
      <Card>
        <CardHeader>
          <CardTitle>Student Activity Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          {timeline.length === 0 ? (
            <p className="text-sm text-muted-foreground">No recorded submission or grading events yet.</p>
          ) : (
            <div className="space-y-3">
              {timeline.map((ev, i) => (
                <div key={i} className="flex items-start gap-3 text-sm">
                  <Clock className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
                  <div>
                    <span className="font-medium">
                      {new Date(ev.timestamp).toLocaleDateString()} —{' '}
                    </span>
                    <span>{ev.description}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
