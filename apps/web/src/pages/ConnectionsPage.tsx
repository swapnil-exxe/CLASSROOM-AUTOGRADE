import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link2, RefreshCw, Unplug, ShieldCheck, AlertCircle, UserCog, GraduationCap, Code2, AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';

interface ConnectionInfo {
  connected?: boolean;
  accountRole?: 'DEVELOPER' | 'OPERATOR' | 'TEACHER';
  serviceRole: 'CLASSROOM' | 'GMAIL';
  googleAccountEmail?: string;
  email?: string;
  scopes: string[];
  hasGmailScope?: boolean;
  health: string;
  lastCheckedAt?: string;
  lastRefreshedAt?: string;
  lastError?: string;
}

interface ConnectionsResponse {
  classroom: ConnectionInfo;
  gmail: ConnectionInfo;
  accounts?: {
    developer: { classroom: ConnectionInfo };
    operator: { classroom: ConnectionInfo };
    teacher: ConnectionInfo;
  };
}

export function ConnectionsPage() {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['connections'],
    queryFn: () => apiFetch<ConnectionsResponse>('/api/auth/connections'),
  });

  const healthMutation = useMutation({
    mutationFn: ({ role, accountRole }: { role: 'CLASSROOM' | 'GMAIL'; accountRole: string }) =>
      apiFetch(`/api/auth/connections/${role}/health?accountRole=${accountRole}`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['connections'] }),
  });

  const disconnectMutation = useMutation({
    mutationFn: ({ role, accountRole }: { role: 'CLASSROOM' | 'GMAIL'; accountRole: string }) =>
      apiFetch(`/api/auth/connections/${role}?accountRole=${accountRole}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['connections'] }),
  });

  const startOAuth = async (accountRole: 'DEVELOPER' | 'OPERATOR' | 'TEACHER') => {
    setActionError(null);
    try {
      const { url } = await apiFetch<{ url: string }>(
        `/api/auth/google/classroom/start?accountRole=${accountRole}`
      );
      window.location.href = url;
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Unable to start OAuth flow');
    }
  };

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading Google connections...</div>;

  const renderCard = (
    title: string,
    description: string,
    accountRole: 'DEVELOPER' | 'OPERATOR' | 'TEACHER',
    permissionLabel: string,
    conn?: ConnectionInfo,
    icon?: React.ReactNode
  ) => {
    const email = conn?.googleAccountEmail || conn?.email;
    const isConnected = Boolean(email) && conn?.health !== 'DISCONNECTED';
    const serviceRole = conn?.serviceRole ?? 'CLASSROOM';
    const missingGmailOnTeacher =
      accountRole === 'TEACHER' && isConnected && conn?.hasGmailScope === false;

    return (
      <Card key={accountRole}>
        <CardHeader>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {icon}
              <div>
                <CardTitle>{title}</CardTitle>
                <CardDescription>{description}</CardDescription>
              </div>
            </div>
            <Badge
              variant={
                conn?.health === 'HEALTHY'
                  ? 'success'
                  : conn?.health === 'DISCONNECTED' || !conn?.health
                    ? 'warning'
                    : 'destructive'
              }
            >
              {conn?.health || 'DISCONNECTED'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="rounded-xl bg-muted/50 p-3 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Connected Account</span>
              <span className="font-medium">{email || 'Not connected'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Permission Type</span>
              <span className="font-mono text-xs">{permissionLabel}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Last Token Check</span>
              <span>
                {conn?.lastCheckedAt ? new Date(conn.lastCheckedAt).toLocaleString() : '—'}
              </span>
            </div>
          </div>

          {missingGmailOnTeacher && (
            <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30 p-2.5 rounded-xl">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Gmail sending permission is not yet authorized on this Teacher token. Click{' '}
                <strong>Reconnect</strong> to authorize Classroom + Gmail together.
              </span>
            </div>
          )}

          {conn?.lastError && (
            <div className="text-xs text-destructive bg-destructive/10 p-2.5 rounded-xl">
              {conn.lastError}
            </div>
          )}

          {conn?.scopes && conn.scopes.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" /> Granted Permissions ({conn.scopes.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {conn.scopes.map((s) => (
                  <span
                    key={s}
                    className="text-[11px] px-2 py-0.5 rounded-lg bg-secondary text-secondary-foreground font-mono"
                  >
                    {s.replace('https://www.googleapis.com/auth/', '')}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            <Button onClick={() => startOAuth(accountRole)}>
              <Link2 className="h-4 w-4" />
              {isConnected ? 'Reconnect' : 'Connect Google'}
            </Button>
            {isConnected && (
              <>
                <Button
                  variant="outline"
                  onClick={() => healthMutation.mutate({ role: serviceRole, accountRole })}
                  disabled={healthMutation.isPending}
                >
                  <RefreshCw className="h-4 w-4" /> Check Health
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => disconnectMutation.mutate({ role: serviceRole, accountRole })}
                  disabled={disconnectMutation.isPending}
                >
                  <Unplug className="h-4 w-4" /> Disconnect
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Google Connections</h1>
        <p className="text-sm text-muted-foreground">
          Three independent OAuth 2.0 authorizations: Teacher (Google Classroom + Gmail), Operator (Google Classroom), and Developer (Google Classroom).
        </p>
      </div>

      {actionError && (
        <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          <AlertCircle className="h-4 w-4" /> {actionError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {renderCard(
          'Teacher Account — Google Classroom + Gmail',
          'Course owner account for Classroom sync, grading, quizzes, Drive previews, and student result emails.',
          'TEACHER',
          'CLASSROOM + GMAIL',
          data?.accounts?.teacher ?? data?.classroom,
          <GraduationCap className="h-5 w-5 text-[#AF6EFF]" />
        )}
        {renderCard(
          'Operator Account — Google Classroom',
          'Co-teacher personal Gmail account for Classroom integration & monitoring.',
          'OPERATOR',
          'CLASSROOM',
          data?.accounts?.operator.classroom,
          <UserCog className="h-5 w-5 text-[#AF6EFF]" />
        )}
        {renderCard(
          'Developer Account — Google Classroom',
          'Cloud project owner account for initial integration & diagnostics.',
          'DEVELOPER',
          'CLASSROOM',
          data?.accounts?.developer.classroom,
          <Code2 className="h-5 w-5 text-[#AF6EFF]" />
        )}
      </div>
    </div>
  );
}
