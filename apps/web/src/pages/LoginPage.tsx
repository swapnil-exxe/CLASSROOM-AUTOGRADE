import React, { useState } from 'react';
import { ShieldCheck, Mail, Bot, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api';

export function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startGoogleLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      const { url } = await apiFetch<{ url: string }>('/api/auth/google/login/start');
      window.location.href = url;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to start Google Sign-In');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="max-w-md w-full">
        <CardHeader className="text-center space-y-3">
          <div className="mx-auto h-16 w-16 aspect-square shrink-0 rounded-2xl overflow-hidden bg-white border border-border shadow-sm flex items-center justify-center">
            <img
              src="/logo.jpg"
              alt="Classroom AutoGrade"
              className="h-full w-full object-cover scale-[1.38]"
            />
          </div>
          <CardTitle className="text-2xl">Classroom AutoGrade</CardTitle>
          <CardDescription>
            Production Google Classroom &amp; Gmail automation for teachers. Sign in with your Google account to manage courses, grading, and student result emails.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-2.5 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
              <span>OAuth 2.0 Web Server Flow — never asks for Google passwords</span>
            </div>
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-primary shrink-0" />
              <span>Continuous cloud grading &amp; quiz score synchronization</span>
            </div>
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-primary shrink-0" />
              <span>Sends individual results from the teacher&apos;s own Gmail</span>
            </div>
          </div>

          <Button className="w-full" size="lg" onClick={startGoogleLogin} disabled={loading}>
            {loading ? 'Redirecting to Google...' : 'Sign in with Google'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
