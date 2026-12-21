import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Pause, Play, RefreshCw, Radio, Eye, Save } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';

interface SettingsDoc {
  assignmentsEnabled: boolean;
  quizzesEnabled: boolean;
  emailsEnabled: boolean;
  isPaused: boolean;
  assignmentGradingMode: 'AUTO_FULL_MARKS' | 'CONTENT_BASED' | 'MANUAL';
  requireApprovalBeforePublish: boolean;
  defaultGradingCriteria: string;
  fullMarksPolicyEnabled: boolean;
  lateSubmissionPolicy: 'AWARD_FULL_MARKS' | 'SKIP_LATE';
  resubmissionPolicy: 'REGRADE_IF_SAME_OR_HIGHER' | 'SKIP_ALREADY_GRADED';
  allowEmailOnlyFallbackForUnsupported: boolean;
  sendDraftQuizGrades: boolean;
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
    mutationFn: (payload: Partial<SettingsDoc>) =>
      apiFetch<{ settings: SettingsDoc }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setForm(res.settings);
      setStatusMsg('Automation settings saved.');
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
    },
  });

  const syncMutation = useMutation({
    mutationFn: () => apiFetch('/api/automation/sync', { method: 'POST' }),
    onSuccess: () => {
      setStatusMsg('Manual synchronization completed.');
      queryClient.invalidateQueries();
    },
  });

  const pubsubMutation = useMutation({
    mutationFn: () => apiFetch('/api/automation/register-pubsub', { method: 'POST' }),
    onSuccess: () => setStatusMsg('Classroom Pub/Sub push notifications registered.'),
    onError: (err: Error) => setStatusMsg(err.message),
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
    return <div className="text-sm text-muted-foreground">Loading automation controls...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Automation Controls</h1>
          <p className="text-sm text-muted-foreground">
            Configure background grading policies, polling intervals, Pub/Sub watches, and email templates.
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
          <Button variant="outline" onClick={() => pubsubMutation.mutate()} disabled={pubsubMutation.isPending}>
            <Radio className="h-4 w-4" />
            Register Pub/Sub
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
            <CardTitle>Workflow Switches &amp; Policies</CardTitle>
            <CardDescription>Control how assignments, quizzes, and emails are processed.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {[
              { key: 'assignmentsEnabled', label: 'Enable Assignment Full-Marks Automation' },
              { key: 'quizzesEnabled', label: 'Enable Quiz Score Synchronization' },
              { key: 'emailsEnabled', label: 'Enable Automatic Student Gmail Delivery' },
              {
                key: 'requireApprovalBeforePublish',
                label: 'Require Teacher Approval Before Publishing Mode B Grades',
              },
              {
                key: 'allowEmailOnlyFallbackForUnsupported',
                label: 'Allow Email-Only Fallback for Unsupported External Assignments',
              },
              {
                key: 'sendDraftQuizGrades',
                label: 'Allow Sending Draft Quiz Grades (default off)',
              },
            ].map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-4 cursor-pointer">
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-primary"
                  checked={Boolean(form[item.key as keyof SettingsDoc])}
                  onChange={(e) => setForm({ ...form, [item.key]: e.target.checked })}
                />
              </label>
            ))}

            <div className="pt-2 space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Default Assignment Grading Mode</label>
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={form.assignmentGradingMode || 'AUTO_FULL_MARKS'}
                onChange={(e) =>
                  setForm({
                    ...form,
                    assignmentGradingMode: e.target.value as
                      | 'AUTO_FULL_MARKS'
                      | 'CONTENT_BASED'
                      | 'MANUAL',
                  })
                }
              >
                <option value="AUTO_FULL_MARKS">Mode A — Automatic Full Marks</option>
                <option value="CONTENT_BASED">Mode B — Automatic Content-Based Grading</option>
                <option value="MANUAL">Manual Grading Only</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Default Mode B Grading Criteria
              </label>
              <textarea
                rows={2}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                value={form.defaultGradingCriteria || ''}
                onChange={(e) => setForm({ ...form, defaultGradingCriteria: e.target.value })}
              />
            </div>

            <div className="pt-2 space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Late Submission Policy</label>
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={form.lateSubmissionPolicy}
                onChange={(e) =>
                  setForm({
                    ...form,
                    lateSubmissionPolicy: e.target.value as 'AWARD_FULL_MARKS' | 'SKIP_LATE',
                  })
                }
              >
                <option value="AWARD_FULL_MARKS">Award Full Marks to Late Submissions</option>
                <option value="SKIP_LATE">Skip Late Submissions</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Resubmission Policy</label>
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={form.resubmissionPolicy}
                onChange={(e) =>
                  setForm({
                    ...form,
                    resubmissionPolicy: e.target.value as
                      | 'REGRADE_IF_SAME_OR_HIGHER'
                      | 'SKIP_ALREADY_GRADED',
                  })
                }
              >
                <option value="SKIP_ALREADY_GRADED">Skip Already Graded Submissions</option>
                <option value="REGRADE_IF_SAME_OR_HIGHER">Reprocess Resubmissions</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Reconciliation Polling Interval (Minutes)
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

            <Button onClick={() => saveMutation.mutate(form)} disabled={saveMutation.isPending}>
              <Save className="h-4 w-4" /> Save Settings
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Email Templates &amp; Preview</CardTitle>
            <CardDescription>Customize student result emails before activation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-muted-foreground">
                  Assignment Subject Template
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
                  Quiz Subject Template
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
