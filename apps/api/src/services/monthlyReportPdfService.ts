import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { IMonthlyReportRun, IStudentMonthlyReport } from '../models';

function findAcadlyMarkPath(): string | null {
  const candidates = [
    path.resolve(__dirname, '../../assets/acadly-mark.png'),
    path.resolve(process.cwd(), 'assets/acadly-mark.png'),
    path.resolve(process.cwd(), 'apps/api/assets/acadly-mark.png'),
    path.resolve(__dirname, '../../../web/public/acadly-mark.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function renderPdfHeader(doc: PDFKit.PDFDocument, title: string) {
  const logoPath = findAcadlyMarkPath();
  if (logoPath) {
    doc.image(logoPath, 44, 38, { width: 28, height: 28 });
    doc.fontSize(20).fillColor('#181A1A').text(title, 80, 42);
    doc.x = 44;
    doc.moveDown(0.4);
  } else {
    doc.fontSize(20).fillColor('#181A1A').text(title);
  }
}

function collectPdfBuffer(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

function escapeCsv(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateOverallReportCsv(run: IMonthlyReportRun): string {
  const snap = run.overallSnapshot;
  const headers = [
    'Period',
    'Student Name',
    'Student Email',
    'Courses',
    'Assignments Assigned',
    'Assignments Submitted',
    'Assignments Completed/Graded',
    'Assignments Missing',
    'Submitted Ungraded',
    'Assignment Completion %',
    'Quizzes Conducted',
    'Quizzes Attempted',
    'Quiz Average %',
    'Trend',
    'Needs Attention',
    'Email Delivery Status',
  ];

  const rows = (snap?.studentSummaries ?? []).map((s) => [
    run.periodLabel,
    s.studentName,
    s.studentEmail ?? '',
    s.courseNames.join('; '),
    s.assignmentsAssigned,
    s.assignmentsSubmitted,
    s.assignmentsCompleted,
    s.assignmentsMissing,
    s.assignmentsUngraded,
    `${s.assignmentCompletionPercentage}%`,
    s.quizzesConducted,
    s.quizzesAttempted,
    s.quizAveragePercentage !== null ? `${s.quizAveragePercentage}%` : 'N/A',
    s.trend,
    s.needsAttention ? 'Yes' : 'No',
    s.emailStatus,
  ]);

  return [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join(
    '\n'
  );
}

export function generateOverallReportPdf(run: IMonthlyReportRun): Promise<Buffer> {
  return collectPdfBuffer((doc) => {
    const snap = run.overallSnapshot;
    renderPdfHeader(doc, 'ACADLY — Monthly Teacher Report');
    doc
      .fontSize(11)
      .fillColor('#555555')
      .text(`Reporting Period: ${run.periodLabel} (${run.timezone})`)
      .text(
        `Generated: ${
          run.generatedAt ? new Date(run.generatedAt).toLocaleString('en-IN') : 'Just now'
        }`
      );
    doc.moveDown(1);

    if (!snap) {
      doc.fontSize(12).fillColor('#181A1A').text('No snapshot data available for this period.');
      return;
    }

    doc.fontSize(14).fillColor('#181A1A').text('Overall Statistics');
    doc.moveDown(0.3);
    doc
      .fontSize(10.5)
      .fillColor('#333333')
      .text(`Enrolled Students: ${snap.totalStudents}`)
      .text(`Assignments Assigned: ${snap.totalAssignments} | Total Submissions: ${snap.totalSubmissions}`)
      .text(
        `Completed/Graded: ${snap.completedAssignments} | Missing: ${snap.missingAssignments} | Submitted Ungraded: ${snap.ungradedAssignments}`
      )
      .text(`Overall Assignment Completion: ${snap.assignmentCompletionPercentage}%`)
      .text(
        `Quizzes Conducted: ${snap.totalQuizzes} | Quiz Attempts: ${snap.quizAttempts} | Average Quiz Score: ${
          snap.averageQuizPercentage !== null ? `${snap.averageQuizPercentage}%` : 'N/A'
        }`
      );

    if (snap.previousMonthComparison.available) {
      doc.text(
        `Previous Month Comparison (${snap.previousMonthComparison.previousPeriodKey}): Completion ${
          snap.previousMonthComparison.assignmentCompletionDelta ?? 0 >= 0 ? '+' : ''
        }${snap.previousMonthComparison.assignmentCompletionDelta ?? 0}%`
      );
    } else {
      doc.text('Previous Month Comparison: Unavailable (no prior month report)');
    }

    doc.text(
      `Year-to-Date (${snap.yearToDate.monthsIncluded} mo): Assignment Completion ${
        snap.yearToDate.assignmentCompletionPercentage
      }% | Avg Quiz ${
        snap.yearToDate.averageQuizPercentage !== null
          ? `${snap.yearToDate.averageQuizPercentage}%`
          : 'N/A'
      }`
    );

    doc.moveDown(1);
    doc.fontSize(14).fillColor('#181A1A').text('Students Requiring Attention');
    doc.moveDown(0.3);
    if (snap.studentsNeedingAttention.length === 0) {
      doc.fontSize(10).fillColor('#555555').text('None — all students are on track.');
    } else {
      for (const st of snap.studentsNeedingAttention.slice(0, 25)) {
        doc
          .fontSize(10)
          .fillColor('#333333')
          .text(
            `• ${st.studentName} (${st.studentEmail ?? 'No email'}) — ${st.reason} [Completion: ${st.assignmentCompletionPercentage}%]`
          );
      }
    }

    doc.moveDown(1);
    doc.fontSize(14).fillColor('#181A1A').text('Student-Wise Performance Summary');
    doc.moveDown(0.3);
    for (const s of snap.studentSummaries) {
      if (doc.y > 740) doc.addPage();
      doc
        .fontSize(10)
        .fillColor('#181A1A')
        .text(
          `${s.studentName} (${s.studentEmail ?? 'No email'}) — Assign: ${s.assignmentsSubmitted}/${s.assignmentsAssigned} (${s.assignmentCompletionPercentage}%), Missing: ${s.assignmentsMissing}, Quiz Avg: ${
            s.quizAveragePercentage !== null ? `${s.quizAveragePercentage}%` : 'N/A'
          }`
        );
    }
  });
}

export function generateStudentReportPdf(report: IStudentMonthlyReport): Promise<Buffer> {
  return collectPdfBuffer((doc) => {
    renderPdfHeader(doc, 'ACADLY — Monthly Academic Report');
    doc
      .fontSize(11)
      .fillColor('#555555')
      .text(`Reporting Period: ${report.periodLabel}`)
      .text(`Student: ${report.studentName} (${report.studentEmail ?? 'No email'})`)
      .text(`Course(s): ${report.courseNames.join(', ') || 'Enrolled Course'}`);
    doc.moveDown(1);

    doc.fontSize(14).fillColor('#181A1A').text('Assignment Performance');
    doc.moveDown(0.3);
    doc
      .fontSize(10.5)
      .fillColor('#333333')
      .text(
        `Assigned: ${report.assignments.totalAssigned} | Submitted: ${report.assignments.submitted} | Graded: ${report.assignments.graded} | Missing: ${report.assignments.missing} | Submitted (Ungraded): ${report.assignments.submittedNotGraded}`
      )
      .text(`Assignment Completion Rate: ${report.assignments.completionPercentage}%`);

    doc.moveDown(0.5);
    for (const item of report.assignments.items) {
      if (doc.y > 740) doc.addPage();
      const scoreText =
        item.obtainedMarks !== undefined ? `${item.obtainedMarks}/${item.maxMarks}` : `—/${item.maxMarks}`;
      doc
        .fontSize(9.5)
        .fillColor('#333333')
        .text(`• ${item.title} [${item.courseName}] — ${item.status} (${scoreText})`);
    }

    doc.moveDown(1);
    doc.fontSize(14).fillColor('#181A1A').text('Quiz & Test Performance');
    doc.moveDown(0.3);
    doc
      .fontSize(10.5)
      .fillColor('#333333')
      .text(
        `Conducted: ${report.quizzes.totalConducted} | Attempted: ${report.quizzes.attempted} | Average Score: ${
          report.quizzes.averagePercentage !== null ? `${report.quizzes.averagePercentage}%` : 'N/A'
        } (${report.quizzes.totalObtainedMarks}/${report.quizzes.totalPossibleMarks})`
      );

    doc.moveDown(0.5);
    for (const q of report.quizzes.items) {
      if (doc.y > 740) doc.addPage();
      const scoreText =
        q.obtainedMarks !== undefined ? `${q.obtainedMarks}/${q.maxMarks} (${q.percentage}%)` : q.status;
      doc.fontSize(9.5).fillColor('#333333').text(`• ${q.title} [${q.courseName}] — ${scoreText}`);
    }

    doc.moveDown(1);
    doc.fontSize(14).fillColor('#181A1A').text('Overall Progress & Summary');
    doc.moveDown(0.3);
    doc
      .fontSize(10.5)
      .fillColor('#333333')
      .text(
        `Year-to-Date: ${report.yearToDate.assignmentsCompleted}/${report.yearToDate.assignmentsAssigned} assignments (${report.yearToDate.assignmentCompletionPercentage}%), Quiz Avg: ${
          report.yearToDate.quizAveragePercentage !== null
            ? `${report.yearToDate.quizAveragePercentage}%`
            : 'N/A'
        }`
      )
      .text(
        report.previousMonthComparison.available
          ? `Previous Month Comparison (${report.previousMonthComparison.previousPeriodKey}): Trend ${report.previousMonthComparison.trend}`
          : 'Previous Month Comparison: Unavailable'
      )
      .moveDown(0.4)
      .text(report.summaryText);
  });
}
