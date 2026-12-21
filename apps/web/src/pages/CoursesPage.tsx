import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';

interface CourseItem {
  _id: string;
  googleCourseId: string;
  name: string;
  section?: string;
  courseState: string;
  studentCount: number;
  assignmentCount: number;
  quizCount: number;
  pubsubExpiryTime?: string;
  lastSyncedAt?: string;
}

export function CoursesPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiFetch<{ courses: CourseItem[] }>('/api/courses'),
  });

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading courses...</div>;
  if (error) return <div className="text-sm text-destructive">{error.message}</div>;

  const courses = data?.courses ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Courses</h1>
        <p className="text-sm text-muted-foreground">
          Active Google Classroom courses synchronized for automatic grading.
        </p>
      </div>

      {courses.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            <BookOpen className="h-8 w-8 mx-auto mb-2 opacity-50" />
            No courses found yet. Connect Google Classroom and run a sync.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {courses.map((c) => (
            <Card key={c._id}>
              <CardContent className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-base">{c.name}</h3>
                    {c.section && <p className="text-xs text-muted-foreground">{c.section}</p>}
                  </div>
                  <Badge variant="success">{c.courseState}</Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border text-center">
                  <div>
                    <div className="text-lg font-bold">{c.studentCount}</div>
                    <div className="text-[11px] text-muted-foreground">Students</div>
                  </div>
                  <div>
                    <div className="text-lg font-bold">{c.assignmentCount}</div>
                    <div className="text-[11px] text-muted-foreground">Assignments</div>
                  </div>
                  <div>
                    <div className="text-lg font-bold">{c.quizCount}</div>
                    <div className="text-[11px] text-muted-foreground">Quizzes</div>
                  </div>
                </div>
                <div className="text-[11px] text-muted-foreground pt-1">
                  Pub/Sub Watch:{' '}
                  {c.pubsubExpiryTime
                    ? `Active until ${new Date(c.pubsubExpiryTime).toLocaleDateString()}`
                    : 'Not registered'}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
