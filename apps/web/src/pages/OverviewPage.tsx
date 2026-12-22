import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Users,
  RefreshCw,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Award,
  FileCheck2,
  ClipboardList,
  Mail,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';

interface OverviewResponse {
  metrics: {
    totalCourses: number;
    totalAssignments: number;
    totalQuizzes: number;
    totalStudents: number;
    totalSubmissions: number;
    awaitingProcessing: number;
    gradedSubmissions: number;
    missingSubmissions?: number;
    quizResultsFetched: number;
    emailsSent: number;
    failedOperations: number;
    averageStudentPerformance?: number | null;
  };
  courseBreakdown?: Array<{
    _id: string;
    name: string;
    section?: string;
    studentCount: number;
    courseworkCount: number;
    completionPct: number;
  }>;
  performanceSeries?: Array<{ label: string; value: number }>;
  recentActivity?: Array<{
    id: string;
    studentName: string;
    studentEmail?: string;
    courseName: string;
    assessmentTitle: string;
    maxPoints: number;
    obtainedPoints?: number;
    submissionState: string;
    processingState: string;
    emailStatus: string;
    updatedAt: string;
  }>;
  connectionHealth: {
    classroom: string;
    classroomEmail?: string;
    gmail: string;
    gmailEmail?: string;
  };
  workerHealth: {
    isPaused: boolean;
    lastWorkerRunAt?: string;
    lastWorkerStatus: string;
    lastWorkerError?: string;
    pollingIntervalMinutes: number;
  };
}

function AmberGauge({ value, max }: { value: number; max: number }) {
  const ratio = max > 0 ? Math.min(1, value / max) : 0;
  const radius = 54;
  const circumference = Math.PI * radius;
  const offset = circumference * (1 - ratio);

  return (
    <div className="flex flex-col items-center justify-center pt-2">
      <svg viewBox="0 0 140 82" className="w-40 h-24 overflow-visible">
        <path
          d="M 16 70 A 54 54 0 0 1 124 70"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.12"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d="M 16 70 A 54 54 0 0 1 124 70"
          fill="none"
          stroke="#FFC46D"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="-mt-7 text-3xl font-bold tracking-tight tabular-nums">{value}</div>
      <div className="text-[11px] text-muted-foreground mt-0.5">Pending Submissions</div>
    </div>
  );
}

function VioletAreaChart({ points }: { points: Array<{ label: string; value: number }> }) {
  const data = points.length >= 2 ? points : [{ label: 'Start', value: 0 }, ...(points.length ? points : [{ label: 'Now', value: 0 }])];
  const width = 260;
  const height = 74;
  const padX = 6;
  const padY = 8;

  const coords = data.map((p, idx) => {
    const x = padX + (idx / Math.max(1, data.length - 1)) * (width - padX * 2);
    const y = height - padY - (Math.min(100, Math.max(0, p.value)) / 100) * (height - padY * 2);
    return { x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${height} L ${coords[0].x} ${height} Z`;
  const last = coords[coords.length - 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-20 overflow-visible">
      <defs>
        <linearGradient id="violetAreaFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#AF6EFF" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#AF6EFF" stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill="url(#violetAreaFill)" />
      <path d={linePath} fill="none" stroke="#AF6EFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r="4.5" fill="#FFFFFF" stroke="#AF6EFF" strokeWidth="2.5" />
    </svg>
  );
}

export function OverviewPage() {
  const queryClient = useQueryClient();
  const [activityTab, setActivityTab] = useState<'ALL' | 'PENDING' | 'GRADED'>('ALL');
  const [selectedCourseIdx, setSelectedCourseIdx] = useState(0);

  const { data, isLoading, error } = useQuery({
    queryKey: ['overview'],
    queryFn: () => apiFetch<OverviewResponse>('/api/overview'),
  });

  const syncMutation = useMutation({
    mutationFn: () => apiFetch('/api/automation/sync', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries(),
  });

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading overview...</div>;
  if (error) return <div className="text-sm text-destructive">Failed to load overview: {error.message}</div>;
  if (!data) return null;

  const m = data.metrics;
  const courses = data.courseBreakdown ?? [];
  const activeCourse = courses[selectedCourseIdx] ?? courses[0];
  const submittedTotal = m.totalSubmissions - (m.missingSubmissions ?? 0);
  const completionPct =
    m.totalSubmissions > 0 ? Math.round((submittedTotal / m.totalSubmissions) * 100) : 0;

  const recentList = (data.recentActivity ?? []).filter((item) => {
    if (activityTab === 'PENDING') return item.obtainedPoints === undefined || item.obtainedPoints === null;
    if (activityTab === 'GRADED') return item.obtainedPoints !== undefined && item.obtainedPoints !== null;
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Top Action Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard Overview</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Real-time Google Classroom submissions, quiz performance, and email automation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/assignments">
            <Button variant="outline" size="sm">
              View Submissions <ArrowUpRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
          <Button size="sm" onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending}>
            <RefreshCw className={`h-3.5 w-3.5 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
            {syncMutation.isPending ? 'Syncing...' : 'Sync Classroom'}
          </Button>
        </div>
      </div>

      {/* Moveon-Inspired Hero Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4">
        {/* 1. Featured Course Card (4 cols) */}
        <Card className="xl:col-span-4 flex flex-col justify-between">
          <CardContent className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                  Active Classroom Course
                </div>
                <h2 className="text-lg font-bold tracking-tight truncate mt-0.5">
                  {activeCourse?.name || 'No Course Synced'}
                </h2>
              </div>
              <Badge variant="success">ACTIVE</Badge>
            </div>

            {/* Violet Progress Track */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Submission Progress</span>
                <span className="font-semibold text-foreground tabular-nums">
                  {activeCourse ? `${activeCourse.completionPct}%` : `${completionPct}%`}
                </span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#AF6EFF]"
                  style={{ width: `${activeCourse ? activeCourse.completionPct : completionPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/60 text-xs">
              <div>
                <div className="text-muted-foreground">Students</div>
                <div className="text-base font-bold tabular-nums">{m.totalStudents}</div>
              </div>
              <div>
                <div className="text-muted-foreground">Assignments</div>
                <div className="text-base font-bold tabular-nums">{m.totalAssignments}</div>
              </div>
              <div>
                <div className="text-muted-foreground">Quizzes</div>
                <div className="text-base font-bold tabular-nums">{m.totalQuizzes}</div>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <Link to="/students" className="flex-1">
                <Button variant="outline" size="sm" className="w-full">
                  <Users className="h-3.5 w-3.5" /> Open Students
                </Button>
              </Link>
              <Link to="/grading-history" className="flex-1">
                <Button variant="outline" size="sm" className="w-full">
                  Grading History
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* 2. Green Submission Completion Card (2 cols) */}
        <Card className="xl:col-span-2 bg-gradient-to-b from-[#A1E688]/28 to-card dark:from-[#A1E688]/12 dark:to-card border-[#A1E688]/35">
          <CardContent className="p-5 h-full flex flex-col justify-between">
            <div className="h-9 w-9 rounded-xl bg-[#181A1A] text-white dark:bg-[#A1E688] dark:text-[#181A1A] flex items-center justify-center">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <div className="space-y-1 pt-4">
              <div className="text-xs font-medium text-muted-foreground">Completed</div>
              <div className="text-2xl font-bold tracking-tight tabular-nums">
                {submittedTotal}/{m.totalSubmissions}
              </div>
              <div className="text-xs font-semibold text-emerald-700 dark:text-[#A1E688] tabular-nums">
                {completionPct}% submitted
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 3. Amber Pending Gauge Card (3 cols) */}
        <Card className="xl:col-span-3">
          <CardHeader className="pb-0">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>Pending Review</span>
              <Clock className="h-4 w-4 text-[#FFC46D]" />
            </CardTitle>
            <CardDescription className="text-xs">
              Submitted work awaiting grading
            </CardDescription>
          </CardHeader>
          <CardContent className="pb-5">
            <AmberGauge value={m.awaitingProcessing} max={Math.max(1, submittedTotal)} />
          </CardContent>
        </Card>

        {/* 4. Violet Performance Area Chart Card (3 cols) */}
        <Card className="xl:col-span-3">
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between">
              <div>
                <CardDescription className="text-xs">Avg Performance</CardDescription>
                <div className="text-2xl font-bold tracking-tight tabular-nums mt-0.5">
                  {m.averageStudentPerformance !== null && m.averageStudentPerformance !== undefined
                    ? `${m.averageStudentPerformance}%`
                    : '—'}
                </div>
              </div>
              <Badge variant="default">
                <Award className="h-3 w-3 mr-1" /> {m.quizResultsFetched} quizzes
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="pb-3">
            <VioletAreaChart points={data.performanceSeries ?? []} />
          </CardContent>
        </Card>
      </div>

      {/* Horizontal Course Strip (Moveon-inspired selector) */}
      {courses.length > 0 && (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {courses.map((c, idx) => {
            const active = idx === selectedCourseIdx;
            return (
              <button
                key={c._id}
                type="button"
                onClick={() => setSelectedCourseIdx(idx)}
                className={`text-left shrink-0 min-w-[230px] rounded-2xl border p-3.5 transition-[border-color,background-color,transform] duration-100 active:scale-[0.98] ${
                  active
                    ? 'border-[#AF6EFF] bg-[#AF6EFF]/10 dark:bg-[#AF6EFF]/15'
                    : 'border-border bg-card hover:bg-muted/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-xs truncate max-w-[160px]">{c.name}</span>
                  <BookOpen className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#AF6EFF]' : 'text-muted-foreground'}`} />
                </div>
                <div className="text-[11px] text-muted-foreground mt-1.5 flex items-center justify-between tabular-nums">
                  <span>{c.studentCount} students • {c.courseworkCount} items</span>
                  <span className="font-semibold text-foreground">{c.completionPct}%</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Bottom Row: Submission Activity Summary + Recent Activity Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle className="text-sm">Submission &amp; Connection Summary</CardTitle>
            <CardDescription>Live workspace health &amp; delivery stats</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-border/60">
              <span className="text-muted-foreground flex items-center gap-2">
                <FileCheck2 className="h-3.5 w-3.5 text-emerald-500" /> Graded &amp; Returned
              </span>
              <span className="font-semibold tabular-nums">{m.gradedSubmissions}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-border/60">
              <span className="text-muted-foreground flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 text-amber-500" /> Missing / Not Turned In
              </span>
              <span className="font-semibold tabular-nums">{m.missingSubmissions ?? 0}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-border/60">
              <span className="text-muted-foreground flex items-center gap-2">
                <ClipboardList className="h-3.5 w-3.5 text-[#AF6EFF]" /> Quiz Scores Fetched
              </span>
              <span className="font-semibold tabular-nums">{m.quizResultsFetched}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-border/60">
              <span className="text-muted-foreground flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-primary" /> Result Emails Sent
              </span>
              <span className="font-semibold tabular-nums">{m.emailsSent}</span>
            </div>

            <div className="pt-2 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Classroom</span>
                <Badge variant={data.connectionHealth.classroom === 'HEALTHY' ? 'success' : 'warning'}>
                  {data.connectionHealth.classroom}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Teacher Gmail</span>
                <Badge variant={data.connectionHealth.gmail === 'HEALTHY' ? 'success' : 'warning'}>
                  {data.connectionHealth.gmail}
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-8">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <CardTitle className="text-sm">Recent Submissions &amp; Grading</CardTitle>
              <CardDescription>Latest student activity across your courses</CardDescription>
            </div>
            <div className="flex items-center gap-1 bg-muted p-1 rounded-xl">
              {(['ALL', 'PENDING', 'GRADED'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActivityTab(tab)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    activityTab === tab
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tab === 'ALL' ? 'All' : tab === 'PENDING' ? 'Pending' : 'Graded'}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-y border-border/60 bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-3.5 font-medium">Student</th>
                  <th className="p-3.5 font-medium">Assessment</th>
                  <th className="p-3.5 font-medium">Marks</th>
                  <th className="p-3.5 font-medium">Date</th>
                  <th className="p-3.5 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {recentList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-xs text-muted-foreground">
                      No submissions in this category yet.
                    </td>
                  </tr>
                ) : (
                  recentList.map((item) => {
                    const isGraded = item.obtainedPoints !== undefined && item.obtainedPoints !== null;
                    return (
                      <tr key={item.id} className="hover:bg-muted/30 transition-colors">
                        <td className="p-3.5">
                          <div className="font-medium text-xs sm:text-sm">{item.studentName}</div>
                          <div className="text-[11px] text-muted-foreground">{item.studentEmail}</div>
                        </td>
                        <td className="p-3.5 text-xs font-medium">{item.assessmentTitle}</td>
                        <td className="p-3.5 text-xs font-semibold tabular-nums">
                          {isGraded ? `${item.obtainedPoints}/${item.maxPoints}` : `—/${item.maxPoints}`}
                        </td>
                        <td className="p-3.5 text-xs text-muted-foreground tabular-nums">
                          {new Date(item.updatedAt).toLocaleDateString()}
                        </td>
                        <td className="p-3.5 text-right">
                          <Badge variant={isGraded ? 'success' : 'warning'}>
                            {isGraded ? 'Graded' : 'Pending'}
                          </Badge>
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
    </div>
  );
}
