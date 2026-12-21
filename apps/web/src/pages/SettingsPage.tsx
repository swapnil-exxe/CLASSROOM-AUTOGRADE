import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';

interface SystemLogItem {
  _id: string;
  level: string;
  category: string;
  message: string;
  createdAt: string;
}

export function SettingsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['system-logs'],
    queryFn: () => apiFetch<{ logs: SystemLogItem[] }>('/api/system-logs'),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings &amp; System Logs</h1>
        <p className="text-sm text-muted-foreground">
          Security posture, token encryption status, and recent backend audit logs.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Security &amp; Compliance</CardTitle>
          <CardDescription>Active production safeguards</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border border-border p-3">
            <div className="font-semibold">OAuth Refresh Tokens</div>
            <div className="text-muted-foreground mt-1">Encrypted at rest with AES-256-GCM</div>
          </div>
          <div className="rounded-lg border border-border p-3">
            <div className="font-semibold">Session &amp; CSRF</div>
            <div className="text-muted-foreground mt-1">HttpOnly cookies + XSRF token validation</div>
          </div>
          <div className="rounded-lg border border-border p-3">
            <div className="font-semibold">Secret Management</div>
            <div className="text-muted-foreground mt-1">Google Secret Manager ready for Cloud Run</div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>System Audit Logs</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {isLoading ? (
            <div className="p-5 text-sm text-muted-foreground">Loading logs...</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-3 font-medium">Timestamp</th>
                  <th className="p-3 font-medium">Level</th>
                  <th className="p-3 font-medium">Category</th>
                  <th className="p-3 font-medium">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data?.logs ?? []).map((log) => (
                  <tr key={log._id} className="hover:bg-muted/30">
                    <td className="p-3 text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="p-3">
                      <Badge
                        variant={
                          log.level === 'ERROR'
                            ? 'destructive'
                            : log.level === 'WARN'
                              ? 'warning'
                              : 'outline'
                        }
                      >
                        {log.level}
                      </Badge>
                    </td>
                    <td className="p-3 text-xs font-mono">{log.category}</td>
                    <td className="p-3 text-xs">{log.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
