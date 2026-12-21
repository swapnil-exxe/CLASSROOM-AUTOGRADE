import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent } from '@/components/ui/card';
import { apiFetch } from '@/lib/api';

interface StudentItem {
  _id: string;
  fullName: string;
  email?: string;
  courseName: string;
  googleStudentId: string;
}

export function StudentsPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['students'],
    queryFn: () => apiFetch<{ students: StudentItem[] }>('/api/students'),
  });

  if (isLoading) return <div className="text-sm text-muted-foreground">Loading students...</div>;
  if (error) return <div className="text-sm text-destructive">{error.message}</div>;

  const students = data?.students ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Students</h1>
        <p className="text-sm text-muted-foreground">
          Enrolled students synchronized from Google Classroom rosters.
        </p>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3.5 font-medium">Student Name</th>
                <th className="p-3.5 font-medium">Email</th>
                <th className="p-3.5 font-medium">Course</th>
                <th className="p-3.5 font-medium">Google ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {students.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-muted-foreground">
                    No students synchronized yet.
                  </td>
                </tr>
              ) : (
                students.map((s) => (
                  <tr key={s._id} className="hover:bg-muted/30">
                    <td className="p-3.5 font-medium">{s.fullName}</td>
                    <td className="p-3.5 text-muted-foreground">{s.email || 'Not available'}</td>
                    <td className="p-3.5">{s.courseName}</td>
                    <td className="p-3.5 text-xs font-mono text-muted-foreground">{s.googleStudentId}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
