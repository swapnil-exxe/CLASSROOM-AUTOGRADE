import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';

interface EmailItem {
  _id: string;
  recipientEmail: string;
  studentName: string;
  assessmentTitle: string;
  assessmentType: string;
  subject: string;
  status: string;
  gmailMessageId?: string;
  errorMessage?: string;
  sentAt?: string;
  createdAt: string;
}

export function EmailsPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['emails'],
    queryFn: () => apiFetch<{ emails: EmailItem[] }>('/api/emails'),
  });

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading email history...</div>;
  if (error) return <div className="text-sm text-destructive">{error.message}</div>;

  const emails = data?.emails ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Email History</h1>
        <p className="text-sm text-muted-foreground">
          Individual result emails sent via the teacher&apos;s connected Gmail account.
        </p>
      </div>

      <Card className="hidden md:block">
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3.5 font-medium">Recipient</th>
                <th className="p-3.5 font-medium">Student Name</th>
                <th className="p-3.5 font-medium">Assessment</th>
                <th className="p-3.5 font-medium">Subject</th>
                <th className="p-3.5 font-medium">Date</th>
                <th className="p-3.5 font-medium">Status</th>
                <th className="p-3.5 font-medium">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {emails.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground">
                    No emails dispatched yet.
                  </td>
                </tr>
              ) : (
                emails.map((e) => (
                  <tr key={e._id} className="hover:bg-muted/30">
                    <td className="p-3.5">{e.recipientEmail}</td>
                    <td className="p-3.5 font-medium">{e.studentName}</td>
                    <td className="p-3.5 text-muted-foreground">{e.assessmentTitle}</td>
                    <td className="p-3.5">{e.subject}</td>
                    <td className="p-3.5 text-xs text-muted-foreground">
                      {new Date(e.sentAt || e.createdAt).toLocaleString()}
                    </td>
                    <td className="p-3.5">
                      <Badge
                        variant={
                          e.status === 'SENT'
                            ? 'success'
                            : e.status === 'FAILED'
                              ? 'destructive'
                              : 'warning'
                        }
                      >
                        {e.status}
                      </Badge>
                    </td>
                    <td className="p-3.5 text-xs text-destructive max-w-xs truncate">
                      {e.errorMessage || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <div className="md:hidden space-y-3">
        {emails.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              No emails dispatched yet.
            </CardContent>
          </Card>
        ) : (
          emails.map((e) => (
            <Card key={e._id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">{e.studentName}</div>
                    <div className="text-xs text-muted-foreground truncate">{e.recipientEmail}</div>
                  </div>
                  <Badge
                    variant={
                      e.status === 'SENT'
                        ? 'success'
                        : e.status === 'FAILED'
                          ? 'destructive'
                          : 'warning'
                    }
                  >
                    {e.status}
                  </Badge>
                </div>
                <div className="text-xs font-medium truncate">{e.subject}</div>
                <div className="text-[11px] text-muted-foreground">
                  {new Date(e.sentAt || e.createdAt).toLocaleString()}
                </div>
                {e.errorMessage && (
                  <div className="text-xs text-destructive">{e.errorMessage}</div>
                )}
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
