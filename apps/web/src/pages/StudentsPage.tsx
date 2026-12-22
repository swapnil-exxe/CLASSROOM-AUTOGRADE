import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Search,
  Download,
  RefreshCw,
  UserCheck,
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Users,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';

interface StudentSummaryRow {
  studentId: string;
  googleStudentId: string;
  fullName: string;
  email?: string;
  courseId: string;
  courseName: string;
  totalAssignments: number;
  assignmentsSubmitted: number;
  assignmentsMissing: number;
  totalQuizzes: number;
  quizzesSubmitted: number;
  quizzesMissing: number;
  totalMarksObtained: number;
  totalPossibleGradedMarks: number;
  overallCompletionPct: number;
  overallGradedPct: number | null;
  lastActivityAt?: string;
}

interface StudentsResponse {
  students: StudentSummaryRow[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

interface AnalyticsOverview {
  totalStudents: number;
  submittedAllAssignments: number;
  withMissingAssignments: number;
  completedAllQuizzes: number;
  withMissingQuizzes: number;
  avgAssignmentPct: number | null;
  avgQuizPct: number | null;
}

interface CourseItem {
  _id: string;
  name: string;
}

export function StudentsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [courseId, setCourseId] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [sort, setSort] = useState('highest_completion');
  const [page, setPage] = useState(1);

  const { data: coursesData } = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiFetch<{ courses: CourseItem[] }>('/api/courses'),
  });

  const { data: analytics } = useQuery({
    queryKey: ['students-analytics', courseId],
    queryFn: () =>
      apiFetch<AnalyticsOverview>(
        `/api/students/analytics/overview${courseId ? `?courseId=${courseId}` : ''}`
      ),
  });

  const queryParams = new URLSearchParams({
    page: String(page),
    limit: '25',
    filter,
    sort,
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(courseId ? { courseId } : {}),
  }).toString();

  const { data, isLoading, error } = useQuery({
    queryKey: ['students', queryParams],
    queryFn: () => apiFetch<StudentsResponse>(`/api/students?${queryParams}`),
  });

  const syncMutation = useMutation({
    mutationFn: () => apiFetch('/api/students/sync', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['students-analytics'] });
    },
  });

  const triggerExport = (format: 'csv' | 'excel') => {
    const params = new URLSearchParams({
      format,
      ...(courseId ? { courseId } : {}),
    }).toString();
    window.open(`/api/students/export?${params}`, '_blank');
  };

  const students = data?.students ?? [];
  const pagination = data?.pagination;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Students</h1>
          <p className="text-sm text-muted-foreground">
            Real-time student-wise assignment &amp; quiz completion, marks, and academic tracking.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => triggerExport('csv')}>
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => triggerExport('excel')}>
            <Download className="h-3.5 w-3.5" /> Export Excel
          </Button>
          <Button size="sm" onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending}>
            <RefreshCw className={`h-3.5 w-3.5 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
            {syncMutation.isPending ? 'Syncing...' : 'Sync Students'}
          </Button>
        </div>
      </div>

      {/* Clickable Teacher Analytics Overview Cards */}
      {analytics && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <Card
            className="cursor-pointer hover:border-primary/50 transition-colors"
            onClick={() => {
              setFilter('ALL');
              setPage(1);
            }}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Total Enrolled</span>
                <Users className="h-3.5 w-3.5" />
              </div>
              <div className="text-2xl font-bold mt-1">{analytics.totalStudents}</div>
            </CardContent>
          </Card>

          <Card
            className="cursor-pointer hover:border-primary/50 transition-colors"
            onClick={() => {
              setFilter('FULLY_COMPLETED');
              setPage(1);
            }}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>All Assignments Done</span>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              </div>
              <div className="text-2xl font-bold mt-1">{analytics.submittedAllAssignments}</div>
            </CardContent>
          </Card>

          <Card
            className="cursor-pointer hover:border-primary/50 transition-colors"
            onClick={() => {
              setFilter('MISSING_ASSIGNMENTS');
              setPage(1);
            }}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Missing Assignments</span>
                <AlertCircle className="h-3.5 w-3.5 text-red-500" />
              </div>
              <div className="text-2xl font-bold mt-1">{analytics.withMissingAssignments}</div>
            </CardContent>
          </Card>

          <Card
            className="cursor-pointer hover:border-primary/50 transition-colors"
            onClick={() => {
              setFilter('MISSING_QUIZZES');
              setPage(1);
            }}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Missing Quizzes</span>
                <ClipboardCheck className="h-3.5 w-3.5 text-amber-500" />
              </div>
              <div className="text-2xl font-bold mt-1">{analytics.withMissingQuizzes}</div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Avg Assignment %</span>
                <UserCheck className="h-3.5 w-3.5" />
              </div>
              <div className="text-2xl font-bold mt-1">
                {analytics.avgAssignmentPct !== null ? `${analytics.avgAssignmentPct}%` : '—'}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Avg Quiz %</span>
                <UserCheck className="h-3.5 w-3.5" />
              </div>
              <div className="text-2xl font-bold mt-1">
                {analytics.avgQuizPct !== null ? `${analytics.avgQuizPct}%` : '—'}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Search, Filter & Sort Controls */}
      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search name, email, or student ID..."
              className="w-full rounded-md border border-input bg-background pl-9 pr-3 py-2 text-sm"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <select
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={courseId}
            onChange={(e) => {
              setCourseId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Courses</option>
            {(coursesData?.courses ?? []).map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="ALL">All Students</option>
            <option value="FULLY_COMPLETED">100% Completed</option>
            <option value="PARTIAL">Partially Completed</option>
            <option value="MISSING_ASSIGNMENTS">With Missing Assignments</option>
            <option value="MISSING_QUIZZES">With Missing Quizzes</option>
            <option value="PENDING_GRADING">With Pending Grading</option>
            <option value="LATE_SUBMISSIONS">With Late Submissions</option>
          </select>

          <select
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="highest_completion">Sort: Highest Completion %</option>
            <option value="lowest_completion">Sort: Lowest Completion %</option>
            <option value="highest_marks">Sort: Highest Marks</option>
            <option value="lowest_marks">Sort: Lowest Marks</option>
            <option value="most_submissions">Sort: Most Submissions</option>
            <option value="least_submissions">Sort: Least Submissions</option>
            <option value="recent_activity">Sort: Recently Active</option>
          </select>
        </CardContent>
      </Card>

      {/* Mobile Students Cards */}
      <div className="md:hidden space-y-3">
        {isLoading ? (
          <div className="text-center text-sm text-muted-foreground py-6">Loading students...</div>
        ) : students.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              No students match your current search or filter.
            </CardContent>
          </Card>
        ) : (
          students.map((s) => (
            <Card
              key={s.studentId}
              className="cursor-pointer active:scale-[0.99] transition-transform duration-100"
              onClick={() => navigate(`/students/${s.studentId}`)}
            >
              <CardContent className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">{s.fullName}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {s.email || s.googleStudentId}
                    </div>
                  </div>
                  <Badge
                    variant={
                      s.overallCompletionPct === 100
                        ? 'success'
                        : s.overallCompletionPct >= 50
                          ? 'warning'
                          : 'destructive'
                    }
                  >
                    {s.overallCompletionPct}%
                  </Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs text-muted-foreground pt-1">
                  <div>
                    Assign: <strong className="text-foreground">{s.assignmentsSubmitted}/{s.totalAssignments}</strong>
                  </div>
                  <div>
                    Quiz: <strong className="text-foreground">{s.quizzesSubmitted}/{s.totalQuizzes}</strong>
                  </div>
                  <div>
                    Marks: <strong className="text-foreground">{s.totalMarksObtained}</strong>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {/* Desktop Students Table */}
      <Card className="hidden md:block">
        <CardContent className="p-0 overflow-x-auto">
          {isLoading ? (
            <div className="p-8 text-center text-sm text-muted-foreground">Loading students...</div>
          ) : error ? (
            <div className="p-8 text-center text-sm text-destructive">{error.message}</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-3.5 font-medium">Student</th>
                  <th className="p-3.5 font-medium">Course</th>
                  <th className="p-3.5 font-medium">Assignments (Sub / Miss)</th>
                  <th className="p-3.5 font-medium">Quizzes (Sub / Miss)</th>
                  <th className="p-3.5 font-medium">Marks Obtained</th>
                  <th className="p-3.5 font-medium">Completion</th>
                  <th className="p-3.5 font-medium">Last Activity</th>
                  <th className="p-3.5 font-medium text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {students.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-muted-foreground">
                      No students match your current search or filter.
                    </td>
                  </tr>
                ) : (
                  students.map((s) => (
                    <tr
                      key={s.studentId}
                      className="hover:bg-muted/30 cursor-pointer"
                      onClick={() => navigate(`/students/${s.studentId}`)}
                    >
                      <td className="p-3.5">
                        <div className="font-medium">{s.fullName}</div>
                        <div className="text-xs text-muted-foreground">
                          {s.email || s.googleStudentId}
                        </div>
                      </td>
                      <td className="p-3.5 text-muted-foreground text-xs">{s.courseName}</td>
                      <td className="p-3.5 text-xs">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {s.assignmentsSubmitted}
                        </span>
                        /{s.totalAssignments}
                        {s.assignmentsMissing > 0 && (
                          <span className="ml-1.5 text-red-500">({s.assignmentsMissing} missing)</span>
                        )}
                      </td>
                      <td className="p-3.5 text-xs">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {s.quizzesSubmitted}
                        </span>
                        /{s.totalQuizzes}
                        {s.quizzesMissing > 0 && (
                          <span className="ml-1.5 text-red-500">({s.quizzesMissing} missing)</span>
                        )}
                      </td>
                      <td className="p-3.5 text-xs font-medium">
                        {s.totalPossibleGradedMarks > 0
                          ? `${s.totalMarksObtained} / ${s.totalPossibleGradedMarks}`
                          : '—'}
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-2 rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full bg-primary"
                              style={{ width: `${s.overallCompletionPct}%` }}
                            />
                          </div>
                          <Badge
                            variant={
                              s.overallCompletionPct === 100
                                ? 'success'
                                : s.overallCompletionPct >= 50
                                  ? 'warning'
                                  : 'destructive'
                            }
                          >
                            {s.overallCompletionPct}%
                          </Badge>
                        </div>
                      </td>
                      <td className="p-3.5 text-xs text-muted-foreground">
                        {s.lastActivityAt ? new Date(s.lastActivityAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="p-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => navigate(`/students/${s.studentId}`)}
                        >
                          <Eye className="h-3.5 w-3.5" /> View Profile
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* Mobile Students Cards */}
      <div className="md:hidden space-y-3">
        {isLoading ? (
          <div className="text-center text-sm text-muted-foreground py-6">Loading students...</div>
        ) : students.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              No students match your current search or filter.
            </CardContent>
          </Card>
        ) : (
          students.map((s) => (
            <Card
              key={s.studentId}
              className="cursor-pointer active:scale-[0.99] transition-transform duration-100"
              onClick={() => navigate(`/students/${s.studentId}`)}
            >
              <CardContent className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">{s.fullName}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {s.email || s.googleStudentId}
                    </div>
                  </div>
                  <Badge
                    variant={
                      s.overallCompletionPct === 100
                        ? 'success'
                        : s.overallCompletionPct >= 50
                          ? 'warning'
                          : 'destructive'
                    }
                  >
                    {s.overallCompletionPct}%
                  </Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs text-muted-foreground pt-1">
                  <div>
                    Assign: <strong className="text-foreground">{s.assignmentsSubmitted}/{s.totalAssignments}</strong>
                  </div>
                  <div>
                    Quiz: <strong className="text-foreground">{s.quizzesSubmitted}/{s.totalQuizzes}</strong>
                  </div>
                  <div>
                    Marks: <strong className="text-foreground">{s.totalMarksObtained}</strong>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} students)
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
