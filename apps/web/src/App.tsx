import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { apiFetch } from './lib/api';

const CoursesPage = lazy(() => import('./pages/CoursesPage').then((m) => ({ default: m.CoursesPage })));
const AssignmentsPage = lazy(() => import('./pages/AssignmentsPage').then((m) => ({ default: m.AssignmentsPage })));
const QuizzesPage = lazy(() => import('./pages/QuizzesPage').then((m) => ({ default: m.QuizzesPage })));
const StudentsPage = lazy(() => import('./pages/StudentsPage').then((m) => ({ default: m.StudentsPage })));
const StudentProfilePage = lazy(() => import('./pages/StudentProfilePage').then((m) => ({ default: m.StudentProfilePage })));
const MonthlyReportsPage = lazy(() => import('./pages/MonthlyReportsPage').then((m) => ({ default: m.MonthlyReportsPage })));
const EmailsPage = lazy(() => import('./pages/EmailsPage').then((m) => ({ default: m.EmailsPage })));
const GradingHistoryPage = lazy(() => import('./pages/GradingHistoryPage').then((m) => ({ default: m.GradingHistoryPage })));
const AutomationPage = lazy(() => import('./pages/AutomationPage').then((m) => ({ default: m.AutomationPage })));
const ConnectionsPage = lazy(() => import('./pages/ConnectionsPage').then((m) => ({ default: m.ConnectionsPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
  },
});

interface MeResponse {
  authenticated: boolean;
  user: {
    id: string;
    email: string;
    name: string;
    picture?: string;
    role: string;
    themePreference?: 'light' | 'dark';
  } | null;
}

function AppRoutes() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch<MeResponse>('/api/auth/me'),
  });

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
        Loading Classroom AutoGrade...
      </div>
    );
  }

  if (!data?.authenticated || !data.user) {
    return (
      <Routes>
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
          Loading view...
        </div>
      }
    >
      <Routes>
        <Route
          element={
            <Layout
              user={data.user}
              onLogout={() => {
                qc.invalidateQueries({ queryKey: ['auth-me'] });
              }}
            />
          }
        >
          <Route path="/" element={<OverviewPage />} />
          <Route path="/courses" element={<CoursesPage />} />
          <Route path="/assignments" element={<AssignmentsPage />} />
          <Route path="/quizzes" element={<QuizzesPage />} />
          <Route path="/students" element={<StudentsPage />} />
          <Route path="/students/:studentId" element={<StudentProfilePage />} />
          <Route path="/monthly-reports" element={<MonthlyReportsPage />} />
          <Route path="/emails" element={<EmailsPage />} />
          <Route path="/grading-history" element={<GradingHistoryPage />} />
          <Route path="/automation" element={<AutomationPage />} />
          <Route path="/connections" element={<ConnectionsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </QueryClientProvider>
    </MotionConfig>
  );
}

export default App;
