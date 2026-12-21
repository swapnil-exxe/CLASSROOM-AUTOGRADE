import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  FileCheck2,
  ClipboardList,
  Users,
  Inbox,
  Clock,
  CheckCircle2,
  Mail,
  AlertTriangle,
  RefreshCw,
  Activity,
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
  const statCards = [
    { label: 'Total Courses', value: m.totalCourses, icon: BookOpen },
    { label: 'Total Assignments', value: m.totalAssignments, icon: FileCheck2 },
    { label: 'Total Quizzes', value: m.totalQuizzes, icon: ClipboardList },
    { label: 'Enrolled Students', value: m.totalStudents, icon: Users },
    { label: 'Total Submissions', value: m.totalSubmissions, icon: Inbox },
    { label: 'Awaiting Processing', value: m.awaitingProcessing, icon: Clock },
    { label: 'Graded & Returned', value: m.gradedSubmissions, icon: CheckCircle2 },
    { label: 'Quiz Results Fetched', value: m.quizResultsFetched, icon: ClipboardList },
    { label: 'Emails Sent', value: m.emailsSent, icon: Mail },
    { label: 'Failed Operations', value: m.failedOperations, icon: AlertTriangle },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Overview</h1>
          <p className="text-sm text-muted-foreground">
            Real-time status of Google Classroom synchronization, grading, and Gmail delivery.
          </p>
        </div>
        <Button onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending}>
          <RefreshCw className={`h-4 w-4 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
          {syncMutation.isPending ? 'Syncing...' : 'Run Sync Now'}
        </Button>
      </div>

      {/* Health Banners */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>Google Connection Health</span>
              <Activity className="h-4 w-4 text-muted-foreground" />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Google Classroom</span>
              <div className="flex items-center gap-2">
                {data.connectionHealth.classroomEmail && (
                  <span className="text-xs text-muted-foreground">{data.connectionHealth.classroomEmail}</span>
                )}
                <Badge variant={healthVariant(data.connectionHealth.classroom)}>
                  {data.connectionHealth.classroom}
                </Badge>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Teacher Gmail</span>
              <div className="flex items-center gap-2">
                {data.connectionHealth.gmailEmail && (
                  <span className="text-xs text-muted-foreground">{data.connectionHealth.gmailEmail}</span>
                )}
                <Badge variant={healthVariant(data.connectionHealth.gmail)}>
                  {data.connectionHealth.gmail}
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>Background Worker Health</span>
              <Badge variant={data.workerHealth.isPaused ? 'warning' : healthVariant(data.workerHealth.lastWorkerStatus)}>
                {data.workerHealth.isPaused ? 'PAUSED' : data.workerHealth.lastWorkerStatus}
              </Badge>
            </CardTitle>
            <CardDescription>
              Reconciliation every {data.workerHealth.pollingIntervalMinutes} minutes + Pub/Sub push
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Last Run</span>
              <span>
                {data.workerHealth.lastWorkerRunAt
                  ? new Date(data.workerHealth.lastWorkerRunAt).toLocaleString()
                  : 'Never'}
              </span>
            </div>
            {data.workerHealth.lastWorkerError && (
              <p className="text-xs text-destructive pt-1">{data.workerHealth.lastWorkerError}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {statCards.map((s) => (
          <Card key={s.label}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-muted-foreground mb-2">
                <span className="text-xs font-medium">{s.label}</span>
                <s.icon className="h-4 w-4" />
              </div>
              <div className="text-2xl font-bold">{s.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
