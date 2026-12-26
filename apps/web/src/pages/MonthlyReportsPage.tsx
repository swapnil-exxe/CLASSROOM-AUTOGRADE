import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FileText,
  Download,
  FileSpreadsheet,
  Users,
  Mail,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Search,
  Eye,
  TrendingUp,
  TrendingDown,
  Calendar,
  Sparkles,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Modal } from '@/components/ui/modal';
import { apiFetch, cn } from '@/lib/api';

const MONTHS = [
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
];

function getDefaultPreviousPeriodIST(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === 'year')?.value ?? new Date().getFullYear());
  const m = Number(parts.find((p) => p.type === 'month')?.value ?? new Date().getMonth() + 1);
  if (m === 1) return { year: y - 1, month: 12 };
  return { year: y, month: m - 1 };
}

interface StudentBrief {
  studentKey: string;
  studentName: string;
  studentEmail?: string;
  courseNames: string[];
  assignmentsAssigned: number;
  assignmentsSubmitted: number;
  assignmentsCompleted: number;
  assignmentsMissing: number;
  assignmentsUngraded: number;
  assignmentCompletionPercentage: number;
  quizzesConducted: number;
  quizzesAttempted: number;
  quizAveragePercentage: number | null;
  trend: 'IMPROVED' | 'DECLINED' | 'STABLE' | 'UNAVAILABLE';
  needsAttention: boolean;
  emailStatus: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
}

interface OverallResponse {
  year: number;
  month: number;
  periodKey: string;
  periodLabel: string;
  timezone: string;
  nextScheduledReportDate: string;
  run: {
    _id: string;
    periodKey: string;
    periodLabel: string;
    status: string;
    generatedAt?: string;
    teacherEmailStatus: string;
    teacherEmailRecipients: string[];
    teacherEmailSentAt?: string;
    teacherEmailError?: string;
    studentEmailStats: {
      total: number;
      sent: number;
      failed: number;
      pending: number;
      skipped: number;
    };
    overallSnapshot?: {
      totalStudents: number;
      totalAssignments: number;
      totalSubmissions: number;
      completedAssignments: number;
      missingAssignments: number;
      ungradedAssignments: number;
      totalQuizzes: number;
      quizAttempts: number;
      averageQuizPercentage: number | null;
      assignmentCompletionPercentage: number;
      previousMonthComparison: {
        available: boolean;
        previousPeriodKey?: string;
        assignmentCompletionDelta?: number;
        quizAverageDelta?: number;
      };
      yearToDate: {
        assignmentCompletionPercentage: number;
        averageQuizPercentage: number | null;
        monthsIncluded: number;
      };
      monthlyTrends: Array<{
        periodKey: string;
        label: string;
        assignmentCompletionPercentage: number;
        averageQuizPercentage: number | null;
      }>;
      studentsImproved: Array<{ studentKey: string; studentName: string; delta: number }>;
      studentsDeclined: Array<{ studentKey: string; studentName: string; delta: number }>;
      studentsNeedingAttention: Array<{
        studentKey: string;
        studentName: string;
        studentEmail?: string;
        reason: string;
        assignmentCompletionPercentage: number;
        quizAveragePercentage: number | null;
      }>;
      studentSummaries: StudentBrief[];
    };
  } | null;
  history: Array<{
    _id: string;
    periodKey: string;
    periodLabel: string;
    status: string;
    trigger: string;
    generatedAt?: string;
    teacherEmailStatus: string;
    studentEmailStats: { total: number; sent: number; failed: number; pending: number; skipped: number };
  }>;
  settings: {
    monthlyStudentEmailsEnabled: boolean;
    monthlyTeacherEmailsEnabled: boolean;
    monthlyTeacherRecipients: string[];
    lastMonthlyReportPeriodKey?: string;
    lastMonthlyReportSentAt?: string;
  };
}

interface StudentMonthlyReport {
  _id: string;
  studentKey: string;
  studentName: string;
  studentEmail?: string;
  courseNames: string[];
  periodKey: string;
  periodLabel: string;
  assignments: {
    totalAssigned: number;
    submitted: number;
    graded: number;
    missing: number;
    submittedNotGraded: number;
    returned: number;
    resubmissionRequired: number;
    completionPercentage: number;
    totalObtainedMarks: number;
    totalPossibleMarks: number;
    averagePercentage: number | null;
    items: Array<{
      courseworkId: string;
      title: string;
      courseName: string;
      status: string;
      late: boolean;
      obtainedMarks?: number;
      maxMarks: number;
      submittedAt?: string;
    }>;
  };
  quizzes: {
    totalConducted: number;
    attempted: number;
    totalObtainedMarks: number;
    totalPossibleMarks: number;
    averagePercentage: number | null;
    items: Array<{
      courseworkId: string;
      title: string;
      courseName: string;
      status: string;
      obtainedMarks?: number;
      maxMarks: number;
      percentage?: number;
    }>;
  };
  previousMonthComparison: {
    available: boolean;
    previousPeriodKey?: string;
    assignmentCompletionDelta?: number;
    quizAverageDelta?: number;
    trend: string;
  };
  yearToDate: {
    assignmentsAssigned: number;
    assignmentsCompleted: number;
    assignmentCompletionPercentage: number;
    quizzesAttempted: number;
    quizAveragePercentage: number | null;
  };
  summaryText: string;
  emailStatus: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
  emailSentAt?: string;
  emailError?: string;
}

function EmailBadge({ status }: { status: string }) {
  if (status === 'SENT') return <Badge variant="success">SENT</Badge>;
  if (status === 'FAILED') return <Badge variant="destructive">FAILED</Badge>;
  if (status === 'SKIPPED') return <Badge variant="outline">SKIPPED</Badge>;
  return <Badge variant="warning">PENDING</Badge>;
}

function AssignmentStatusBadge({ status }: { status: string }) {
  if (status === 'GRADED' || status === 'RETURNED') return <Badge variant="success">{status}</Badge>;
  if (status === 'SUBMITTED_UNGRADED') return <Badge variant="warning">SUBMITTED (UNGRADED)</Badge>;
  if (status === 'RESUBMISSION_REQUIRED') return <Badge variant="warning">RESUBMISSION</Badge>;
  return <Badge variant="destructive">NOT SUBMITTED</Badge>;
}

export function MonthlyReportsPage() {
  const queryClient = useQueryClient();
  const def = getDefaultPreviousPeriodIST();
  const [year, setYear] = useState(def.year);
  const [month, setMonth] = useState(def.month);
  const [activeTab, setActiveTab] = useState<'overall' | 'students' | 'emails'>('overall');
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentKey, setSelectedStudentKey] = useState<string>('');
  const [emailStatusFilter, setEmailStatusFilter] = useState<string>('ALL');
  const [recipientsDraft, setRecipientsDraft] = useState<string | null>(null);
  const [previewStudentKey, setPreviewStudentKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data: overallData, isLoading } = useQuery({
    queryKey: ['monthly-reports-overall', year, month],
    queryFn: () =>
      apiFetch<OverallResponse>(`/api/monthly-reports/overall?year=${year}&month=${month}`),
  });

  const { data: studentsListData } = useQuery({
    queryKey: ['monthly-reports-students', year, month, studentSearch, emailStatusFilter],
    queryFn: () =>
      apiFetch<{ periodKey: string; reports: StudentMonthlyReport[] }>(
        `/api/monthly-reports/students?year=${year}&month=${month}&search=${encodeURIComponent(
          studentSearch
        )}&emailStatus=${encodeURIComponent(emailStatusFilter)}`
      ),
  });

  const studentReports = studentsListData?.reports ?? [];
  const activeStudentKey = selectedStudentKey || studentReports[0]?.studentKey || '';
  const activeStudent = studentReports.find((s) => s.studentKey === activeStudentKey) ?? null;

  const { data: previewData, isLoading: previewLoading } = useQuery({
    queryKey: ['monthly-email-preview', year, month, previewStudentKey],
    queryFn: () =>
      apiFetch<{
        recipientEmail: string | null;
        subject: string;
        textBody: string;
        htmlBody: string;
        emailStatus: string;
      }>(
        `/api/monthly-reports/students/${encodeURIComponent(
          previewStudentKey!
        )}/email-preview?year=${year}&month=${month}`
      ),
    enabled: Boolean(previewStudentKey),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['monthly-reports-overall'] });
    queryClient.invalidateQueries({ queryKey: ['monthly-reports-students'] });
  };

  const generateMutation = useMutation({
    mutationFn: (forceRegenerate: boolean) =>
      apiFetch('/api/monthly-reports/generate', {
        method: 'POST',
        body: JSON.stringify({ year, month, forceRegenerate }),
      }),
    onSuccess: () => {
      setBanner({ type: 'ok', text: `Monthly report snapshot generated for ${MONTHS[month - 1]?.label} ${year}.` });
      invalidateAll();
    },
    onError: (err: Error) => setBanner({ type: 'err', text: err.message }),
  });

  const dispatchMutation = useMutation({
    mutationFn: (onlyFailedStudents: boolean) =>
      apiFetch<{ studentSent?: number; studentFailed?: number }>(
        '/api/monthly-reports/emails/dispatch',
        {
          method: 'POST',
          body: JSON.stringify({ year, month, onlyFailedStudents }),
        }
      ),
    onSuccess: (res: { studentSent?: number; studentFailed?: number }) => {
      setBanner({
        type: 'ok',
        text: `Monthly email dispatch complete: ${res.studentSent ?? 0} sent, ${res.studentFailed ?? 0} failed.`,
      });
      invalidateAll();
    },
    onError: (err: Error) => setBanner({ type: 'err', text: err.message }),
  });

  const sendSingleMutation = useMutation({
    mutationFn: ({ studentKey, forceResend }: { studentKey: string; forceResend: boolean }) =>
      apiFetch(`/api/monthly-reports/students/${encodeURIComponent(studentKey)}/send`, {
        method: 'POST',
        body: JSON.stringify({ year, month, forceResend }),
      }),
    onSuccess: () => {
      setBanner({ type: 'ok', text: 'Individual student monthly report email sent.' });
      invalidateAll();
    },
    onError: (err: Error) => setBanner({ type: 'err', text: err.message }),
  });

  const sendTeacherMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/monthly-reports/teacher-email/send', {
        method: 'POST',
        body: JSON.stringify({ year, month, forceResend: true }),
      }),
    onSuccess: () => {
      setBanner({ type: 'ok', text: 'Teacher monthly summary email sent.' });
      invalidateAll();
    },
    onError: (err: Error) => setBanner({ type: 'err', text: err.message }),
  });

  const settingsMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiFetch('/api/monthly-reports/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setBanner({ type: 'ok', text: 'Monthly report email settings updated.' });
      invalidateAll();
    },
    onError: (err: Error) => setBanner({ type: 'err', text: err.message }),
  });

  const run = overallData?.run ?? null;
  const snap = run?.overallSnapshot ?? null;
  const settings = overallData?.settings;

  const yearOptions = [def.year - 1, def.year, def.year + 1];

  return (
    <div className="space-y-6">
      {/* Header & Period Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Monthly Academic Reports</h2>
          <p className="text-sm text-muted-foreground">
            Automated on the 1st of every month (Asia/Kolkata) for the previous calendar month. Admin &amp; Teacher only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="h-9 rounded-lg border border-input bg-card px-3 text-sm"
            aria-label="Reporting month"
          >
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="h-9 rounded-lg border border-input bg-card px-3 text-sm"
            aria-label="Reporting year"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <Button
            onClick={() => generateMutation.mutate(Boolean(run))}
            disabled={generateMutation.isPending}
          >
            <RefreshCw className={cn('h-4 w-4', generateMutation.isPending && 'animate-spin')} />
            {run ? 'Recalculate Snapshot' : 'Generate Report'}
          </Button>
        </div>
      </div>

      {banner && (
        <div
          className={cn(
            'rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3',
            banner.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          )}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="inline-flex rounded-xl border border-border bg-card p-1 gap-1">
        {[
          { id: 'overall' as const, label: 'Overall Report', icon: FileText },
          { id: 'students' as const, label: 'Individual Student Reports', icon: Users },
          { id: 'emails' as const, label: 'Email Reports', icon: Mail },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors',
                active
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              )}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1 — OVERALL REPORT */}
      {activeTab === 'overall' && (
        <div className="space-y-6">
          {isLoading ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                Loading monthly report...
              </CardContent>
            </Card>
          ) : !run || !snap ? (
            <Card>
              <CardContent className="py-12 text-center space-y-3">
                <Calendar className="h-10 w-10 mx-auto text-muted-foreground" />
                <div className="font-semibold">
                  No report generated yet for {MONTHS[month - 1]?.label} {year}
                </div>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">
                  Scheduled reports run automatically on the 1st of each month (Asia/Kolkata). You can also generate this period&apos;s snapshot right now.
                </p>
                <Button onClick={() => generateMutation.mutate(false)} disabled={generateMutation.isPending}>
                  Generate {MONTHS[month - 1]?.label} {year} Report
                </Button>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Export Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="success">{run.status}</Badge>
                  <span>
                    Snapshot generated:{' '}
                    {run.generatedAt ? new Date(run.generatedAt).toLocaleString() : '—'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/monthly-reports/overall/pdf?year=${year}&month=${month}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button variant="outline" size="sm">
                      <Download className="h-4 w-4" />
                      Download Overall PDF
                    </Button>
                  </a>
                  <a
                    href={`/api/monthly-reports/overall/csv?year=${year}&month=${month}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button variant="outline" size="sm">
                      <FileSpreadsheet className="h-4 w-4" />
                      Export Student-Wise CSV
                    </Button>
                  </a>
                </div>
              </div>

              {/* Overview Stat Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Enrolled Students</CardDescription>
                    <CardTitle className="text-2xl">{snap.totalStudents}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {snap.studentsNeedingAttention.length} student(s) need attention
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Assignment Completion</CardDescription>
                    <CardTitle className="text-2xl">{snap.assignmentCompletionPercentage}%</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {snap.totalSubmissions} submitted / {snap.missingAssignments} missing ({snap.ungradedAssignments} ungraded)
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Quiz Average Score</CardDescription>
                    <CardTitle className="text-2xl">
                      {snap.averageQuizPercentage !== null ? `${snap.averageQuizPercentage}%` : 'N/A'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {snap.quizAttempts} attempt(s) across {snap.totalQuizzes} quiz(zes)
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Year-to-Date ({snap.yearToDate.monthsIncluded} mo)</CardDescription>
                    <CardTitle className="text-2xl">{snap.yearToDate.assignmentCompletionPercentage}%</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {snap.previousMonthComparison.available ? (
                      <span>
                        vs {snap.previousMonthComparison.previousPeriodKey}:{' '}
                        {(snap.previousMonthComparison.assignmentCompletionDelta ?? 0) >= 0 ? '+' : ''}
                        {snap.previousMonthComparison.assignmentCompletionDelta ?? 0}%
                      </span>
                    ) : (
                      <span>Previous month comparison unavailable</span>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Trends + Attention */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Monthly Performance Trends</CardTitle>
                    <CardDescription>Assignment completion &amp; quiz average across recorded months</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {snap.monthlyTrends.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No historical months recorded yet.</p>
                    ) : (
                      snap.monthlyTrends.map((t) => (
                        <div key={t.periodKey} className="space-y-1">
                          <div className="flex justify-between text-xs font-medium">
                            <span>{t.label}</span>
                            <span>
                              Assignments: {t.assignmentCompletionPercentage}% • Quiz Avg:{' '}
                              {t.averageQuizPercentage !== null ? `${t.averageQuizPercentage}%` : 'N/A'}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full bg-primary rounded-full"
                              style={{ width: `${Math.min(100, t.assignmentCompletionPercentage)}%` }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Students Needing Attention</CardTitle>
                    <CardDescription>
                      {snap.studentsImproved.length} improved • {snap.studentsDeclined.length} declined
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2 max-h-64 overflow-y-auto">
                    {snap.studentsNeedingAttention.length === 0 ? (
                      <p className="text-sm text-muted-foreground">All students are on track this month.</p>
                    ) : (
                      snap.studentsNeedingAttention.map((st) => (
                        <div
                          key={st.studentKey}
                          className="flex items-center justify-between gap-3 rounded-lg border border-border p-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{st.studentName}</div>
                            <div className="text-xs text-muted-foreground truncate">{st.reason}</div>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setSelectedStudentKey(st.studentKey);
                              setActiveTab('students');
                            }}
                          >
                            View
                          </Button>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Student-wise Performance Table */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Student-Wise Performance ({snap.studentSummaries.length})</CardTitle>
                  <CardDescription>Click any student to open their detailed individual monthly report.</CardDescription>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-muted-foreground">
                        <th className="pb-2.5 pr-4">Student</th>
                        <th className="pb-2.5 pr-4">Assignments</th>
                        <th className="pb-2.5 pr-4">Missing</th>
                        <th className="pb-2.5 pr-4">Completion</th>
                        <th className="pb-2.5 pr-4">Quiz Avg</th>
                        <th className="pb-2.5 pr-4">Trend</th>
                        <th className="pb-2.5">Email</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {snap.studentSummaries.map((s) => (
                        <tr
                          key={s.studentKey}
                          className="hover:bg-muted/40 cursor-pointer"
                          onClick={() => {
                            setSelectedStudentKey(s.studentKey);
                            setActiveTab('students');
                          }}
                        >
                          <td className="py-2.5 pr-4">
                            <div className="font-medium">{s.studentName}</div>
                            <div className="text-xs text-muted-foreground">{s.studentEmail ?? 'No email'}</div>
                          </td>
                          <td className="py-2.5 pr-4">
                            {s.assignmentsSubmitted}/{s.assignmentsAssigned}
                          </td>
                          <td className="py-2.5 pr-4">{s.assignmentsMissing}</td>
                          <td className="py-2.5 pr-4 font-medium">{s.assignmentCompletionPercentage}%</td>
                          <td className="py-2.5 pr-4">
                            {s.quizAveragePercentage !== null ? `${s.quizAveragePercentage}%` : '—'}
                          </td>
                          <td className="py-2.5 pr-4">
                            {s.trend === 'IMPROVED' && (
                              <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                                <TrendingUp className="h-3.5 w-3.5" /> Improved
                              </span>
                            )}
                            {s.trend === 'DECLINED' && (
                              <span className="inline-flex items-center gap-1 text-xs text-destructive">
                                <TrendingDown className="h-3.5 w-3.5" /> Declined
                              </span>
                            )}
                            {(s.trend === 'STABLE' || s.trend === 'UNAVAILABLE') && (
                              <span className="text-xs text-muted-foreground">{s.trend}</span>
                            )}
                          </td>
                          <td className="py-2.5">
                            <EmailBadge status={s.emailStatus} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>

              {/* Report Generation History */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Report Generation History</CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-muted-foreground">
                        <th className="pb-2 pr-4">Period</th>
                        <th className="pb-2 pr-4">Trigger</th>
                        <th className="pb-2 pr-4">Status</th>
                        <th className="pb-2 pr-4">Teacher Email</th>
                        <th className="pb-2 pr-4">Student Emails</th>
                        <th className="pb-2">Generated At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {(overallData?.history ?? []).map((h) => (
                        <tr key={h._id}>
                          <td className="py-2 pr-4 font-medium">{h.periodLabel}</td>
                          <td className="py-2 pr-4 text-xs">{h.trigger}</td>
                          <td className="py-2 pr-4">
                            <Badge variant={h.status === 'COMPLETED' ? 'success' : 'warning'}>{h.status}</Badge>
                          </td>
                          <td className="py-2 pr-4">
                            <EmailBadge status={h.teacherEmailStatus} />
                          </td>
                          <td className="py-2 pr-4 text-xs">
                            {h.studentEmailStats?.sent ?? 0} sent / {h.studentEmailStats?.failed ?? 0} failed /{' '}
                            {h.studentEmailStats?.pending ?? 0} pending
                          </td>
                          <td className="py-2 text-xs text-muted-foreground">
                            {h.generatedAt ? new Date(h.generatedAt).toLocaleString() : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {/* TAB 2 — INDIVIDUAL STUDENT REPORTS */}
      {activeTab === 'students' && (
        <div className="space-y-6">
          <Card>
            <CardContent className="pt-6 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search student by name or email..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-input bg-background text-sm"
                />
              </div>
              <select
                value={activeStudentKey}
                onChange={(e) => setSelectedStudentKey(e.target.value)}
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm min-w-[240px]"
                aria-label="Select student"
              >
                {studentReports.map((s) => (
                  <option key={s.studentKey} value={s.studentKey}>
                    {s.studentName} ({s.studentEmail ?? 'No email'})
                  </option>
                ))}
              </select>
            </CardContent>
          </Card>

          {!activeStudent ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                No individual student reports found for {MONTHS[month - 1]?.label} {year}. Generate the monthly report first.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-5">
              <Card>
                <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <CardTitle>{activeStudent.studentName}</CardTitle>
                    <CardDescription>
                      {activeStudent.studentEmail ?? 'No email'} • {activeStudent.courseNames.join(', ')} •{' '}
                      {activeStudent.periodLabel}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <EmailBadge status={activeStudent.emailStatus} />
                    <a
                      href={`/api/monthly-reports/students/${encodeURIComponent(
                        activeStudent.studentKey
                      )}/pdf?year=${year}&month=${month}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Button variant="outline" size="sm">
                        <Download className="h-4 w-4" />
                        Download Individual PDF
                      </Button>
                    </a>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl border border-border p-3">
                      <div className="text-xs text-muted-foreground">Assignment Completion</div>
                      <div className="text-xl font-bold mt-1">{activeStudent.assignments.completionPercentage}%</div>
                      <div className="text-xs text-muted-foreground">
                        {activeStudent.assignments.submitted}/{activeStudent.assignments.totalAssigned} submitted
                      </div>
                    </div>
                    <div className="rounded-xl border border-border p-3">
                      <div className="text-xs text-muted-foreground">Missing / Ungraded</div>
                      <div className="text-xl font-bold mt-1">
                        {activeStudent.assignments.missing} / {activeStudent.assignments.submittedNotGraded}
                      </div>
                      <div className="text-xs text-muted-foreground">Missing / Awaiting grade</div>
                    </div>
                    <div className="rounded-xl border border-border p-3">
                      <div className="text-xs text-muted-foreground">Quiz Average</div>
                      <div className="text-xl font-bold mt-1">
                        {activeStudent.quizzes.averagePercentage !== null
                          ? `${activeStudent.quizzes.averagePercentage}%`
                          : 'N/A'}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {activeStudent.quizzes.attempted}/{activeStudent.quizzes.totalConducted} attempted
                      </div>
                    </div>
                    <div className="rounded-xl border border-border p-3">
                      <div className="text-xs text-muted-foreground">Year-to-Date</div>
                      <div className="text-xl font-bold mt-1">
                        {activeStudent.yearToDate.assignmentCompletionPercentage}%
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {activeStudent.yearToDate.assignmentsCompleted}/{activeStudent.yearToDate.assignmentsAssigned} total
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl bg-muted/50 border border-border p-3.5 text-sm flex items-start gap-2.5">
                    <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                    <div>
                      <span className="font-medium">Summary: </span>
                      {activeStudent.summaryText}
                    </div>
                  </div>
                </CardContent>
              </Card>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Assignment Details ({activeStudent.assignments.items.length})</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 max-h-96 overflow-y-auto">
                    {activeStudent.assignments.items.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No assignments in this period.</p>
                    ) : (
                      activeStudent.assignments.items.map((a) => (
                        <div
                          key={a.courseworkId}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{a.title}</div>
                            <div className="text-xs text-muted-foreground truncate">{a.courseName}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-medium">
                              {a.obtainedMarks !== undefined ? `${a.obtainedMarks}/${a.maxMarks}` : `—/${a.maxMarks}`}
                            </span>
                            <AssignmentStatusBadge status={a.status} />
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Quiz &amp; Test Scores ({activeStudent.quizzes.items.length})</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 max-h-96 overflow-y-auto">
                    {activeStudent.quizzes.items.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No quizzes in this period.</p>
                    ) : (
                      activeStudent.quizzes.items.map((q) => (
                        <div
                          key={q.courseworkId}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{q.title}</div>
                            <div className="text-xs text-muted-foreground truncate">{q.courseName}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {q.obtainedMarks !== undefined ? (
                              <Badge variant="success">
                                {q.obtainedMarks}/{q.maxMarks} ({q.percentage}%)
                              </Badge>
                            ) : (
                              <Badge variant={q.status === 'UNGRADED' ? 'warning' : 'destructive'}>
                                {q.status}
                              </Badge>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3 — EMAIL REPORTS */}
      {activeTab === 'emails' && (
        <div className="space-y-6">
          {/* Automation Settings & Schedule */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Monthly Email Automation Settings</CardTitle>
                <CardDescription>Enabled by default. Runs automatically on the 1st of every month (Asia/Kolkata).</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-sm font-medium">Automatic Student Monthly Emails</div>
                    <div className="text-xs text-muted-foreground">
                      Each student receives ONLY their own individual monthly report.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings?.monthlyStudentEmailsEnabled ?? true}
                    onChange={(e) =>
                      settingsMutation.mutate({ monthlyStudentEmailsEnabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-primary"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-sm font-medium">Teacher Monthly Summary Emails</div>
                    <div className="text-xs text-muted-foreground">
                      Sends class-wide summary to configured teacher/admin recipients.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings?.monthlyTeacherEmailsEnabled ?? true}
                    onChange={(e) =>
                      settingsMutation.mutate({ monthlyTeacherEmailsEnabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-primary"
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">
                    Teacher Summary Recipients (comma-separated, optional — defaults to your signed-in email)
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={
                        recipientsDraft ??
                        (settings?.monthlyTeacherRecipients ?? []).join(', ')
                      }
                      onChange={(e) => setRecipientsDraft(e.target.value)}
                      placeholder="teacher@school.edu, admin@school.edu"
                      className="flex-1 h-9 rounded-lg border border-input bg-background px-3 text-sm"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const raw =
                          recipientsDraft ??
                          (settings?.monthlyTeacherRecipients ?? []).join(', ');
                        settingsMutation.mutate({
                          monthlyTeacherRecipients: raw
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        });
                      }}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Schedule &amp; Dispatch Status</CardTitle>
                <CardDescription>
                  Period: {MONTHS[month - 1]?.label} {year}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg border border-border p-3">
                    <div className="text-xs text-muted-foreground flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Last Sent Date
                    </div>
                    <div className="font-medium mt-1">
                      {settings?.lastMonthlyReportSentAt
                        ? new Date(settings.lastMonthlyReportSentAt).toLocaleString()
                        : 'Not sent yet'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border p-3">
                    <div className="text-xs text-muted-foreground flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" /> Next Scheduled Report
                    </div>
                    <div className="font-medium mt-1">
                      {overallData?.nextScheduledReportDate
                        ? new Date(overallData.nextScheduledReportDate).toLocaleDateString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          }) + ' (IST)'
                        : '1st of next month'}
                    </div>
                  </div>
                </div>

                {run && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="success">Sent: {run.studentEmailStats?.sent ?? 0}</Badge>
                    <Badge variant="warning">Pending: {run.studentEmailStats?.pending ?? 0}</Badge>
                    <Badge variant="destructive">Failed: {run.studentEmailStats?.failed ?? 0}</Badge>
                    <Badge variant="outline">Teacher Email: {run.teacherEmailStatus}</Badge>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    size="sm"
                    onClick={() => dispatchMutation.mutate(false)}
                    disabled={!run || dispatchMutation.isPending}
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send Pending Student Emails
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => dispatchMutation.mutate(true)}
                    disabled={!run || dispatchMutation.isPending}
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Resend Failed Emails
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => sendTeacherMutation.mutate()}
                    disabled={!run || sendTeacherMutation.isPending}
                  >
                    Send Teacher Summary
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Student Email Delivery Table */}
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base">Student Email Delivery ({studentReports.length})</CardTitle>
                <CardDescription>Preview individual emails or manually send to a selected student.</CardDescription>
              </div>
              <select
                value={emailStatusFilter}
                onChange={(e) => setEmailStatusFilter(e.target.value)}
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                aria-label="Filter by email status"
              >
                <option value="ALL">All Statuses</option>
                <option value="SENT">Sent</option>
                <option value="PENDING">Pending</option>
                <option value="FAILED">Failed</option>
                <option value="SKIPPED">Skipped</option>
              </select>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="pb-2.5 pr-4">Student</th>
                    <th className="pb-2.5 pr-4">Status</th>
                    <th className="pb-2.5 pr-4">Sent At</th>
                    <th className="pb-2.5 pr-4">Error</th>
                    <th className="pb-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {studentReports.map((r) => (
                    <tr key={r.studentKey}>
                      <td className="py-2.5 pr-4">
                        <div className="font-medium">{r.studentName}</div>
                        <div className="text-xs text-muted-foreground">{r.studentEmail ?? 'No email'}</div>
                      </td>
                      <td className="py-2.5 pr-4">
                        <EmailBadge status={r.emailStatus} />
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-muted-foreground">
                        {r.emailSentAt ? new Date(r.emailSentAt).toLocaleString() : '—'}
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-destructive max-w-xs truncate">
                        {r.emailError ?? '—'}
                      </td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setPreviewStudentKey(r.studentKey)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Preview
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={!r.studentEmail || sendSingleMutation.isPending}
                            onClick={() =>
                              sendSingleMutation.mutate({
                                studentKey: r.studentKey,
                                forceResend: r.emailStatus === 'SENT' || r.emailStatus === 'FAILED',
                              })
                            }
                          >
                            <Send className="h-3.5 w-3.5" />
                            {r.emailStatus === 'SENT' ? 'Resend' : 'Send'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Email Preview Modal */}
      <Modal
        open={Boolean(previewStudentKey)}
        onClose={() => setPreviewStudentKey(null)}
        title="Student Monthly Email Preview"
        subtitle={previewData?.recipientEmail ? `To: ${previewData.recipientEmail}` : undefined}
        maxWidthClass="max-w-2xl"
      >
        {previewLoading ? (
          <div className="py-8 text-center text-sm text-muted-foreground">Loading preview...</div>
        ) : previewData ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
              <span className="font-semibold">Subject: </span>
              {previewData.subject}
            </div>
            <pre className="whitespace-pre-wrap font-sans text-sm rounded-lg border border-border bg-card p-4 max-h-96 overflow-y-auto">
              {previewData.textBody}
            </pre>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPreviewStudentKey(null)}>
                Close
              </Button>
              {previewStudentKey && previewData.recipientEmail && (
                <Button
                  onClick={() => {
                    sendSingleMutation.mutate({
                      studentKey: previewStudentKey,
                      forceResend: previewData.emailStatus === 'SENT',
                    });
                    setPreviewStudentKey(null);
                  }}
                >
                  <Send className="h-4 w-4" />
                  Send Now
                </Button>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
