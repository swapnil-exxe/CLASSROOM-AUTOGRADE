import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  FileCheck2,
  ClipboardList,
  Users,
  Clock,
  CheckCircle2,
  Mail,
  AlertTriangle,
  RefreshCw,
  Activity,
  Award,
  ArrowRight,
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
    quizResultsFetched: number;
    emailsSent: number;
    failedOperations: number;
    averageStudentPerformance?: number | null;
  };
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

function healthVariant(status: string) {
  if (status === 'HEALTHY' || status === 'OK') return 'success';
  if (status === 'DISCONNECTED' || status === 'EXPIRING_SOON') return 'warning';
  return 'destructive';
}

export function OverviewPage() {
  const queryClient = useQueryClient();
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
  const primaryCards = [
    { label: 'Total Students', value: m.totalStudents, icon: Users, to: '/students' },
    { label: 'Total Assignments', value: m.totalAssignments, icon: FileCheck2, to: '/assignments' },
    { label: 'Pending Submissions', value: m.awaitingProcessing, icon: Clock, to: '/assignments' },
    { label: 'Completed Quizzes', value: m.quizResultsFetched, icon: ClipboardList, to: '/quizzes' },
    {
      label: 'Avg Student Performance',
      value:
        m.averageStudentPerformance !== null && m.averageStudentPerformance !== undefined
          ? `${m.averageStudentPerformance}%`
          : '—',
      icon: Award,
      to: '/students',
    },
  ];

  const totalSubBase = Math.max(1, m.totalSubmissions);
  const gradedPct = Math.round((m.gradedSubmissions / totalSubBase) * 100);
  const pendingPct = Math.round((m.awaitingProcessing / totalSubBase) * 100);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Overview</h1>
          <p className="text-sm text-muted-foreground">
            Live Google Classroom synchronization, student performance, and Gmail delivery status.
          </p>
        </div>
        <Button onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending}>
          <RefreshCw className={`h-4 w-4 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
          {syncMutation.isPending ? 'Syncing...' : 'Sync Now'}
        </Button>
      </div>

      {/* Primary Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {primaryCards.map((s) => (
          <Link key={s.label} to={s.to} className="group">
            <Card className="h-full hover:border-primary/40 transition-colors">
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-muted-foreground mb-2">
                  <span className="text-xs font-medium">{s.label}</span>
                  <s.icon className="h-4 w-4 group-hover:text-primary transition-colors" />
                </div>
                <div className="text-2xl font-bold tabular-nums">{s.value}</div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      {/* Real Submission & Activity Breakdown + Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>Classroom Activity</span>
              <BookOpen className="h-4 w-4 text-muted-foreground" />
            </CardTitle>
            <CardDescription>
              {m.totalCourses} active course{m.totalCourses === 1 ? '' : 's'} • {m.totalQuizzes} quizzes
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Graded &amp; Returned ({m.gradedSubmissions})</span>
                <span className="font-medium tabular-nums">{gradedPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div className="h-full bg-emerald-500" style={{ width: `${gradedPct}%` }} />
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Awaiting Processing ({m.awaitingProcessing})</span>
                <span className="font-medium tabular-nums">{pendingPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div className="h-full bg-amber-500" style={{ width: `${pendingPct}%` }} />
              </div>
            </div>
            <div className="pt-2 border-t border-border flex items-center justify-between">
              <span className="text-muted-foreground flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5" /> Emails Sent: <strong className="text-foreground tabular-nums">{m.emailsSent}</strong>
              </span>
              <span className="text-muted-foreground flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" /> Failed: <strong className="text-foreground tabular-nums">{m.failedOperations}</strong>
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>Google Connection Health</span>
              <Activity className="h-4 w-4 text-muted-foreground" />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Google Classroom</span>
              <div className="flex items-center gap-2 min-w-0">
                {data.connectionHealth.classroomEmail && (
                  <span className="text-xs text-muted-foreground truncate">{data.connectionHealth.classroomEmail}</span>
                )}
                <Badge variant={healthVariant(data.connectionHealth.classroom)}>
                  {data.connectionHealth.classroom}
                </Badge>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Teacher Gmail</span>
              <div className="flex items-center gap-2 min-w-0">
                {data.connectionHealth.gmailEmail && (
                  <span className="text-xs text-muted-foreground truncate">{data.connectionHealth.gmailEmail}</span>
                )}
                <Badge variant={healthVariant(data.connectionHealth.gmail)}>
                  {data.connectionHealth.gmail}
                </Badge>
              </div>
            </div>
            <div className="pt-1">
              <Link to="/connections" className="text-xs text-primary inline-flex items-center gap-1 hover:underline">
                Manage connections <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>Background Worker</span>
              <Badge variant={data.workerHealth.isPaused ? 'warning' : healthVariant(data.workerHealth.lastWorkerStatus)}>
                {data.workerHealth.isPaused ? 'PAUSED' : data.workerHealth.lastWorkerStatus}
              </Badge>
            </CardTitle>
            <CardDescription>
              Syncs every {data.workerHealth.pollingIntervalMinutes} minutes
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Last Run</span>
              <span className="text-xs tabular-nums">
                {data.workerHealth.lastWorkerRunAt
                  ? new Date(data.workerHealth.lastWorkerRunAt).toLocaleString()
                  : 'Never'}
              </span>
            </div>
            {data.workerHealth.lastWorkerError && (
              <p className="text-xs text-destructive">{data.workerHealth.lastWorkerError}</p>
            )}
            <div className="pt-1">
              <Link to="/automation" className="text-xs text-primary inline-flex items-center gap-1 hover:underline">
                Configure automation <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
