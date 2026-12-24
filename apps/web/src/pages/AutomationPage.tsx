import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Pause, Play, RefreshCw, Eye, Save, Mail, CheckCircle2, ChevronDown, ChevronUp, Send } from 'lucide-react';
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

function ToggleSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
        checked ? 'bg-primary' : 'bg-muted-foreground/30'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function AutomationPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<{ settings: SettingsDoc }>('/api/settings'),
  });

  const [form, setForm] = useState<SettingsDoc | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [testEmail, setTestEmail] = useState('');
  const [testEmailType, setTestEmailType] = useState<'ASSIGNMENT' | 'QUIZ'>('ASSIGNMENT');
  const [testEmailStatus, setTestEmailStatus] = useState<string | null>(null);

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
      setStatusMsg('Your settings have been saved.');
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
    },
  });

  const syncMutation = useMutation({
    mutationFn: () => apiFetch('/api/automation/sync', { method: 'POST' }),
    onSuccess: () => {
      setStatusMsg('Sync completed.');
      queryClient.invalidateQueries();
    },
  });

  const testEmailMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ senderEmail: string; recipientEmail: string }>('/api/emails/test', {
        method: 'POST',
        body: JSON.stringify({
          recipientEmail: testEmail,
          type: testEmailType,
          subjectTemplate:
            testEmailType === 'ASSIGNMENT'
              ? form?.assignmentEmailSubjectTemplate
              : form?.quizEmailSubjectTemplate,
          bodyTemplate:
            testEmailType === 'ASSIGNMENT'
              ? form?.assignmentEmailBodyTemplate
              : form?.quizEmailBodyTemplate,
        }),
      }),
    onSuccess: (res) => {
      setTestEmailStatus(`Demo email sent from ${res.senderEmail} to ${res.recipientEmail}.`);
    },
    onError: (err: Error) => {
      setTestEmailStatus(err.message);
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
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Automation</h1>
        <p className="text-sm text-muted-foreground">
          Choose what Classroom AutoGrade does automatically in the background.
        </p>
      </div>

      {/* Clear Master Status Card */}
      <Card>
        <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-base">Background Automation</span>
              <Badge variant={form.isPaused ? 'warning' : 'success'}>
                {form.isPaused ? 'PAUSED' : 'RUNNING'}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {form.isPaused
                ? 'Paused — no grades are updated and no emails are sent automatically.'
                : `Running — checks Google Classroom every ${form.pollingIntervalMinutes} minutes.`}
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              variant={form.isPaused ? 'default' : 'destructive'}
              onClick={() => saveMutation.mutate({ isPaused: !form.isPaused })}
            >
              {form.isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              {form.isPaused ? 'Start Automation' : 'Pause Automation'}
            </Button>
            <Button
              variant="outline"
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isPending}
            >
              <RefreshCw className={`h-4 w-4 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
              Sync Now
            </Button>
          </div>
        </CardContent>
      </Card>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Simple 3-Switch Controls */}
      <Card>
        <CardHeader>
          <CardTitle>What should happen automatically?</CardTitle>
          <CardDescription>Turn each feature ON or OFF, then click Save.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-border">
            <div>
              <div className="font-medium">1. Auto-Grade Assignments (Full Marks)</div>
              <div className="text-xs text-muted-foreground">
                ON: Give full marks automatically when submitted. OFF: Grade manually.
              </div>
            </div>
            <ToggleSwitch
              checked={form.assignmentsEnabled}
              onChange={(val) => setForm({ ...form, assignmentsEnabled: val })}
            />
          </div>

          <div className="flex items-center justify-between gap-4 pb-4 border-b border-border">
            <div>
              <div className="font-medium">2. Auto-Fetch Quiz Marks</div>
              <div className="text-xs text-muted-foreground">
                Automatically collect student quiz scores from Google Forms &amp; Classroom.
              </div>
            </div>
            <ToggleSwitch
              checked={form.quizzesEnabled}
              onChange={(val) => setForm({ ...form, quizzesEnabled: val })}
            />
          </div>

          <div className="flex items-center justify-between gap-4 pb-4 border-b border-border">
            <div>
              <div className="font-medium">3. Auto-Send Result Emails</div>
              <div className="text-xs text-muted-foreground">
                Email each student their marks from the Teacher&apos;s Gmail account.
              </div>
            </div>
            <ToggleSwitch
              checked={form.emailsEnabled}
              onChange={(val) => setForm({ ...form, emailsEnabled: val })}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
            <div>
              <div className="font-medium">How often to check Google Classroom</div>
              <div className="text-xs text-muted-foreground">
                Automatic background check interval.
              </div>
            </div>
            <select
              className="rounded-md border border-input bg-background px-3 py-2 text-sm sm:w-48"
              value={form.pollingIntervalMinutes}
              onChange={(e) =>
                setForm({ ...form, pollingIntervalMinutes: Number(e.target.value) })
              }
            >
              <option value={2}>Every 2 minutes</option>
              <option value={5}>Every 5 minutes</option>
              <option value={15}>Every 15 minutes</option>
              <option value={30}>Every 30 minutes</option>
              <option value={60}>Every 1 hour</option>
            </select>
          </div>

          <div className="pt-2">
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
          </div>
        </CardContent>
      </Card>

      {/* Optional Collapsible Email Template Editor */}
      <Card>
        <CardHeader
          className="cursor-pointer select-none"
          onClick={() => setShowTemplates(!showTemplates)}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-primary" />
              <CardTitle className="text-base">Customize Email Templates (Optional)</CardTitle>
            </div>
            {showTemplates ? (
              <ChevronUp className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
          <CardDescription>
            Click to edit or preview the email message sent to students.
          </CardDescription>
        </CardHeader>

        {showTemplates && (
          <CardContent className="space-y-5 text-sm border-t border-border pt-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-muted-foreground">
                  Assignment Email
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
                rows={4}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono"
                value={form.assignmentEmailBodyTemplate}
                onChange={(e) =>
                  setForm({ ...form, assignmentEmailBodyTemplate: e.target.value })
                }
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-muted-foreground">Quiz Email</label>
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
                rows={4}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono"
                value={form.quizEmailBodyTemplate}
                onChange={(e) => setForm({ ...form, quizEmailBodyTemplate: e.target.value })}
              />
            </div>

            {previewHtml && (
              <div className="border border-border rounded-lg overflow-hidden">
                <div className="bg-muted px-3 py-1.5 text-xs font-medium">Rendered Email Preview</div>
                <iframe title="Email Preview" srcDoc={previewHtml} className="w-full h-64 bg-white" />
              </div>
            )}

            <Button
              size="sm"
              onClick={() => saveMutation.mutate(form)}
              disabled={saveMutation.isPending}
            >
              <Save className="h-3.5 w-3.5" /> Save Templates
            </Button>

            {/* Send Demo / Test Email to Any Personal Address */}
            <div className="pt-4 border-t border-border space-y-2.5">
              <div className="font-medium text-xs">Send a Demo Test Email (No Class / No Students)</div>
              <p className="text-[11px] text-muted-foreground">
                Send a sample result email to your own alternate email address to see how it looks in a real inbox.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  placeholder="your-other-email@gmail.com"
                  className="flex-1 rounded-xl border border-input bg-background px-3 py-2 text-xs"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                />
                <select
                  className="rounded-xl border border-input bg-background px-3 py-2 text-xs"
                  value={testEmailType}
                  onChange={(e) => setTestEmailType(e.target.value as 'ASSIGNMENT' | 'QUIZ')}
                >
                  <option value="ASSIGNMENT">Assignment Sample</option>
                  <option value="QUIZ">Quiz Sample</option>
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={testEmailMutation.isPending || !testEmail.trim()}
                  onClick={() => {
                    setTestEmailStatus(null);
                    testEmailMutation.mutate();
                  }}
                >
                  <Send className="h-3.5 w-3.5" />
                  {testEmailMutation.isPending ? 'Sending...' : 'Send Demo Email'}
                </Button>
              </div>
              {testEmailStatus && (
                <div className="text-xs text-muted-foreground pt-1">{testEmailStatus}</div>
              )}
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
