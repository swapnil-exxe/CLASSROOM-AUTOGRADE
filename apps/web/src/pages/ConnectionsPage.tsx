import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link2, Mail, RefreshCw, Unplug, ShieldCheck, AlertCircle, UserCog, GraduationCap, Code2 } from 'lucide-react';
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
    teacher: { classroom: ConnectionInfo; gmail: ConnectionInfo };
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

  const startOAuth = async (purpose: 'CLASSROOM' | 'GMAIL', accountRole: 'DEVELOPER' | 'OPERATOR' | 'TEACHER') => {
    setActionError(null);
    try {
      const { url } = await apiFetch<{ url: string }>(
        `/api/auth/google/${purpose.toLowerCase()}/start?accountRole=${accountRole}`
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
    serviceRole: 'CLASSROOM' | 'GMAIL',
    conn?: ConnectionInfo,
    icon?: React.ReactNode
  ) => {
    const email = conn?.googleAccountEmail || conn?.email;
    const isConnected = Boolean(email) && conn?.health !== 'DISCONNECTED';

    return (
      <Card key={`${accountRole}-${serviceRole}`}>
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
          <div className="rounded-lg bg-muted/50 p-3 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Connected Account</span>
              <span className="font-medium">{email || 'Not connected'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Permission Type</span>
              <span className="font-mono text-xs">{serviceRole}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Last Token Check</span>
              <span>
                {conn?.lastCheckedAt ? new Date(conn.lastCheckedAt).toLocaleString() : '—'}
              </span>
            </div>
          </div>

          {conn?.lastError && (
            <div className="text-xs text-destructive bg-destructive/10 p-2.5 rounded-md">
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
                    className="text-[11px] px-2 py-0.5 rounded bg-secondary text-secondary-foreground font-mono"
                  >
                    {s.replace('https://www.googleapis.com/auth/', '')}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            <Button onClick={() => startOAuth(serviceRole, accountRole)}>
              <Link2 className="h-4 w-4" />
              {isConnected ? 'Reconnect' : 'Connect'}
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
          Independent OAuth 2.0 authorizations for Teacher (Classroom + Gmail), Operator (Classroom co-teacher), and Developer (admin/testing).
        </p>
      </div>

      {actionError && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          <AlertCircle className="h-4 w-4" /> {actionError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {renderCard(
          'Teacher — Google Classroom',
          'Course owner account for Classroom sync, grading, and Forms quiz retrieval.',
          'TEACHER',
          'CLASSROOM',
          data?.accounts?.teacher.classroom ?? data?.classroom,
          <GraduationCap className="h-5 w-5 text-primary" />
        )}
        {renderCard(
          'Teacher — Gmail Sender',
          'Official sender of all student assignment and quiz result emails.',
          'TEACHER',
          'GMAIL',
          data?.accounts?.teacher.gmail ?? data?.gmail,
          <Mail className="h-5 w-5 text-primary" />
        )}
        {renderCard(
          'Operator — Google Classroom',
          'Co-teacher personal Gmail account for Classroom integration & monitoring.',
          'OPERATOR',
          'CLASSROOM',
          data?.accounts?.operator.classroom,
          <UserCog className="h-5 w-5 text-primary" />
        )}
        {renderCard(
          'Developer — Google Classroom',
          'Cloud project owner account for initial integration & diagnostics.',
          'DEVELOPER',
          'CLASSROOM',
          data?.accounts?.developer.classroom,
          <Code2 className="h-5 w-5 text-primary" />
        )}
      </div>
    </div>
  );
}
