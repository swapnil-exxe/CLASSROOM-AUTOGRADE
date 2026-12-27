import React, { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { apiFetch } from '@/lib/api';

function GoogleMark() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.14H1.03v3.14C3.04 21.14 7.21 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.03 14.01c-.25-.73-.39-1.52-.39-2.33s.14-1.6.39-2.33V6.21H1.03C.37 7.52 0 9 0 11.68s.37 4.16 1.03 5.47l4-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.04 2.86 1.03 7.01l4 3.14c.98-2.95 3.73-5.14 6.97-5.14Z"
      />
    </svg>
  );
}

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
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-white text-[#181A1A] dark:bg-[#131416] dark:text-[#F7F7F7]">
      {/* Left 50% — Clean editorial sign-in column */}
      <div className="flex flex-col justify-between px-7 py-8 sm:px-12 sm:py-12 lg:px-16 lg:py-14">
        {/* Top brand mark */}
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 aspect-square shrink-0 rounded-xl overflow-hidden bg-white border border-black/10 dark:border-white/15 flex items-center justify-center">
            <img
              src="/logo.jpg"
              alt="Classroom AutoGrade"
              className="h-full w-full object-cover scale-[1.38]"
            />
          </div>
          <span className="text-[15px] font-semibold tracking-tight">Classroom AutoGrade</span>
        </div>

        {/* Center editorial headline & short description */}
        <div className="my-12 lg:my-0 max-w-lg space-y-6">
          <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-[-0.03em] leading-[1.06]">
            Manage Your
            <br />
            Classroom.
            <br />
            Smarter.
          </h1>
          <p className="text-base sm:text-[17px] text-[#5C5E64] dark:text-[#B9B8C1] leading-relaxed max-w-md">
            A simple platform for teachers to manage assignments, track student performance and review academic progress — all in one place.
          </p>
        </div>

        {/* Bottom CTA */}
        <div className="space-y-4 max-w-sm">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            onClick={startGoogleLogin}
            disabled={loading}
            className="inline-flex items-center justify-center gap-3 rounded-full bg-[#181A1A] text-white px-7 py-3.5 text-sm font-medium transition-transform duration-150 hover:bg-[#181A1A]/90 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed dark:bg-white dark:text-[#181A1A] dark:hover:bg-white/90"
          >
            <GoogleMark />
            <span>{loading ? 'Redirecting to Google...' : 'Continue with Google'}</span>
          </button>
        </div>
      </div>

      {/* Right 50% — Full-height vertical editorial photograph */}
      <div className="relative h-64 sm:h-80 lg:h-auto lg:min-h-screen w-full overflow-hidden bg-[#F1F1F4] dark:bg-[#1D1E21]">
        <img
          src="/login-hero.jpg"
          alt="Sunlit modern academic workspace"
          className="h-full w-full object-cover object-center"
        />
      </div>
    </div>
  );
}
