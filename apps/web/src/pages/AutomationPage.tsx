import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Pause, Play, RefreshCw, Eye, Save } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';

interface SettingsDoc {
  assignmentsEnabled: boolean;
  quizzesEnabled: boolean;
  emailsEnabled: boolean;
  isPaused: boolean;
  pollingIntervalMinutes: number;
  assignmentEmailSubjectTemplate: string;
  assignmentEmailBodyTemplate: string;
  quizEmailSubjectTemplate: string;
  quizEmailBodyTemplate: string;
}

export function AutomationPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<{ settings: SettingsDoc }>('/api/settings'),
  });

  const [form, setForm] = useState<SettingsDoc | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (data?.settings && !form) {
      setForm(data.settings);
    }
  }, [data, form]);

  const saveMutation = useMutation({
    mutationFn: (payload: Partial<SettingsDoc> & { assignmentGradingMode?: string }) =>
      apiFetch<{ settings: SettingsDoc }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setForm(res.settings);
      setStatusMsg('Settings saved.');
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
    },
  });

  const syncMutation = useMutation({
    mutationFn: () => apiFetch('/api/automation/sync', { method: 'POST' }),
    onSuccess: () => {
      setStatusMsg('Synchronization completed.');
      queryClient.invalidateQueries();
    },
  });

  const previewTemplate = async (type: 'ASSIGNMENT' | 'QUIZ') => {
    if (!form) return;
    const res = await apiFetch<{ htmlBody: string }>('/api/emails/preview', {
      method: 'POST',
      body: JSON.stringify({
        type,
        subjectTemplate:
          type === 'ASSIGNMENT'
            ? form.assignmentEmailSubjectTemplate
            : form.quizEmailSubjectTemplate,
        bodyTemplate:
          type === 'ASSIGNMENT' ? form.assignmentEmailBodyTemplate : form.quizEmailBodyTemplate,
      }),
    });
    setPreviewHtml(res.htmlBody);
  };

  if (isLoading || !form) {
    return <div className="text-sm text-muted-foreground">Loading automation settings...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Automation</h1>
          <p className="text-sm text-muted-foreground">
            Simple controls for Automatic Full Marks, Quiz Score Sync, and Teacher Gmail notifications.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={form.isPaused ? 'default' : 'destructive'}
            onClick={() => saveMutation.mutate({ isPaused: !form.isPaused })}
          >
            {form.isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            {form.isPaused ? 'Resume Automation' : 'Pause Automation'}
          </Button>
          <Button variant="outline" onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending}>
            <RefreshCw className={`h-4 w-4 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
            Trigger Sync
          </Button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-border bg-card p-3 text-xs flex items-center justify-between">
          <span>{statusMsg}</span>
          <Badge variant={form.isPaused ? 'warning' : 'success'}>
            {form.isPaused ? 'PAUSED' : 'ACTIVE'}
          </Badge>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Grading &amp; Email Settings</CardTitle>
            <CardDescription>
              Turn Automatic Full Marks ON to award max marks automatically, or OFF for Manual Grading.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 text-sm">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-medium">Automatic Full Marks</div>
                <div className="text-xs text-muted-foreground">
                  Award maximum marks automatically when a student turns in an assignment.
                </div>
              </div>
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={form.assignmentsEnabled}
                onChange={(e) => setForm({ ...form, assignmentsEnabled: e.target.checked })}
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-medium">Quiz Score Sync</div>
                <div className="text-xs text-muted-foreground">
                  Automatically fetch quiz marks from Google Classroom and Google Forms.
                </div>
              </div>
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={form.quizzesEnabled}
                onChange={(e) => setForm({ ...form, quizzesEnabled: e.target.checked })}
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-medium">Send Student Result Emails</div>
                <div className="text-xs text-muted-foreground">
                  Email students their marks individually from the connected Teacher Gmail account.
                </div>
              </div>
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={form.emailsEnabled}
                onChange={(e) => setForm({ ...form, emailsEnabled: e.target.checked })}
              />
            </label>

            <div className="space-y-1.5 pt-2">
              <label className="text-xs font-medium text-muted-foreground">
                Background Sync Interval (Minutes)
              </label>
              <input
                type="number"
                min={1}
                max={1440}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={form.pollingIntervalMinutes}
                onChange={(e) =>
                  setForm({ ...form, pollingIntervalMinutes: Number(e.target.value) || 5 })
                }
              />
            </div>

            <Button
              onClick={() =>
                saveMutation.mutate({
                  ...form,
                  assignmentGradingMode: form.assignmentsEnabled ? 'AUTO_FULL_MARKS' : 'MANUAL',
                })
              }
              disabled={saveMutation.isPending}
            >
              <Save className="h-4 w-4" /> Save Settings
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Email Templates &amp; Preview</CardTitle>
            <CardDescription>Customize student result emails before sending.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-muted-foreground">
                  Assignment Email Template
                </label>
                <Button size="sm" variant="ghost" onClick={() => previewTemplate('ASSIGNMENT')}>
                  <Eye className="h-3.5 w-3.5" /> Preview
                </Button>
              </div>
              <input
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={form.assignmentEmailSubjectTemplate}
                onChange={(e) =>
                  setForm({ ...form, assignmentEmailSubjectTemplate: e.target.value })
                }
              />
              <textarea
                rows={5}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono"
                value={form.assignmentEmailBodyTemplate}
                onChange={(e) =>
                  setForm({ ...form, assignmentEmailBodyTemplate: e.target.value })
                }
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-muted-foreground">
                  Quiz Email Template
                </label>
                <Button size="sm" variant="ghost" onClick={() => previewTemplate('QUIZ')}>
                  <Eye className="h-3.5 w-3.5" /> Preview
                </Button>
              </div>
              <input
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={form.quizEmailSubjectTemplate}
                onChange={(e) => setForm({ ...form, quizEmailSubjectTemplate: e.target.value })}
              />
              <textarea
                rows={5}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono"
                value={form.quizEmailBodyTemplate}
                onChange={(e) => setForm({ ...form, quizEmailBodyTemplate: e.target.value })}
              />
            </div>

            {previewHtml && (
              <div className="border border-border rounded-lg overflow-hidden">
                <div className="bg-muted px-3 py-1.5 text-xs font-medium">Rendered Email Preview</div>
                <iframe
                  title="Email Preview"
                  srcDoc={previewHtml}
                  className="w-full h-64 bg-white"
                />
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
