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

const CATEGORY_LABELS: Record<string, string> = {
  CLASSROOM_SYNC: 'Classroom Sync',
  QUIZ_SYNC: 'Quiz Sync',
  ASSIGNMENT_GRADING: 'Assignment Grading',
  EMAIL: 'Email Notifications',
  WORKER: 'Background Sync',
  AUTH: 'Google Account',
  PUBSUB: 'Live Updates',
};

function formatCategory(category: string): string {
  return (
    CATEGORY_LABELS[category] ??
    category
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

function formatLevel(level: string): string {
  if (level === 'ERROR') return 'Error';
  if (level === 'WARN') return 'Warning';
  return 'Info';
}

export function SettingsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['system-logs'],
    queryFn: () => apiFetch<{ logs: SystemLogItem[] }>('/api/system-logs'),
  });

  const logs = data?.logs ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings &amp; Activity Logs</h1>
        <p className="text-sm text-muted-foreground">
          Recent classroom sync, quiz, grading, and email activity.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Activity Logs</CardTitle>
          <CardDescription>Automatic background updates and recent events</CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {isLoading ? (
            <div className="p-6 text-sm text-muted-foreground">Loading activity logs...</div>
          ) : logs.length === 0 ? (
            <div className="p-6 text-sm text-muted-foreground">No recent activity recorded yet.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-3 px-4 font-medium">Time</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Activity</th>
                  <th className="py-3 px-4 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.map((log) => (
                  <tr key={log._id} className="hover:bg-muted/30">
                    <td className="py-3.5 px-4 text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge
                        variant={
                          log.level === 'ERROR'
                            ? 'destructive'
                            : log.level === 'WARN'
                              ? 'warning'
                              : 'outline'
                        }
                      >
                        {formatLevel(log.level)}
                      </Badge>
                    </td>
                    <td className="py-3.5 px-4 text-sm font-medium whitespace-nowrap">
                      {formatCategory(log.category)}
                    </td>
                    <td className="py-3.5 px-4 text-sm text-muted-foreground leading-relaxed">
                      {log.message}
                    </td>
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
