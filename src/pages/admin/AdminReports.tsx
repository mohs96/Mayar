import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Download, FileText, Loader2, Printer, CheckCircle2 } from 'lucide-react';
import { StudentGroup } from '../../types';
import { toSafeMillis } from '../../lib/dateUtils';

export function AdminReports() {
  const [reportType, setReportType] = useState<'students' | 'groups' | 'exams' | 'questions' | 'ministerial'>('exams');
  const [dateRange, setDateRange] = useState('all');
  const [groupId, setGroupId] = useState('');
  const [groups, setGroups] = useState<StudentGroup[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [previewRows, setPreviewRows] = useState<Array<Record<string, any>>>([]);
  const [reportError, setReportError] = useState<string | null>(null);

  useEffect(() => {
    getDocs(collection(db, 'studentGroups')).then(snap => {
      setGroups(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as StudentGroup)));
    }).catch(() => {});
  }, []);

  const buildReportRows = async (): Promise<Array<Record<string, any>>> => {
    const now = Date.now();
    const daysNum = Number(dateRange);
    const cutoff = !isNaN(daysNum) ? now - daysNum * 24 * 60 * 60 * 1000 : 0;

    const withinDate = (dateVal: any) => {
      if (dateRange === 'all' || !dateVal) return true;
      const ms = toSafeMillis(dateVal);
      return !cutoff || ms >= cutoff;
    };

    if (reportType === 'students') {
      const [stSnap, statsSnap] = await Promise.all([
        getDocs(collection(db, 'students')),
        getDocs(collection(db, 'studentStats')),
      ]);
      const statsMap = new Map<string, any>();
      statsSnap.docs.forEach(d => statsMap.set(d.id, d.data()));

      return stSnap.docs
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .filter(s => (!groupId || s.groupId === groupId) && withinDate(s.createdAt))
        .map(s => {
          const st = statsMap.get(s.id) || {};
          return {
            'الاسم الكامل': s.fullName || '-',
            'البريد الإلكتروني': s.email || '-',
            'الكود': s.studentCode || '-',
            'الفرع': s.branch || '-',
            'الحالة': s.status || '-',
            'الأسئلة المحلولة': st.questionsAnswered || 0,
            'نسبة النجاح %': st.successRate || 0,
          };
        });
    }

    if (reportType === 'groups') {
      const stSnap = await getDocs(collection(db, 'students'));
      const students = stSnap.docs.map(d => d.data() as any);
      return groups.map(g => ({
        'اسم المجموعة': g.name,
        'السنة الدراسية': g.academicYear || '-',
        'الفرع': g.branch || '-',
        'عدد الطلبة': students.filter(s => s.groupId === g.id).length,
        'الحالة': g.status,
      }));
    }

    if (reportType === 'exams') {
      const [attSnap, exSnap, stSnap] = await Promise.all([
        getDocs(collection(db, 'attempts')),
        getDocs(collection(db, 'exams')),
        getDocs(collection(db, 'students')),
      ]);
      const exMap = new Map<string, any>();
      exSnap.docs.forEach(d => exMap.set(d.id, d.data()));
      const stMap = new Map<string, any>();
      stSnap.docs.forEach(d => stMap.set(d.id, d.data()));

      return attSnap.docs
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .filter(a => a.status === 'submitted' && withinDate(a.submittedAt || a.startedAt))
        .filter(a => !groupId || stMap.get(a.studentId)?.groupId === groupId)
        .map(a => ({
          'الامتحان': exMap.get(a.examId)?.title || a.examId,
          'اسم الطالب': stMap.get(a.studentId)?.fullName || a.studentName || a.studentId,
          'النموذج': a.variantCode || 'A',
          'الدرجة': a.earnedMarks || 0,
          'من': a.totalMarks || 100,
          'النسبة %': a.percentage || 0,
          'الحالة': a.passed ? 'ناجح' : 'راسب',
          'تصحيح الأستاذ': a.gradingStatus || 'AUTO_GRADED',
        }));
    }

    if (reportType === 'ministerial') {
      const [qSnap, pSnap] = await Promise.all([
        getDocs(collection(db, 'questionBank')),
        getDocs(collection(db, 'ministerialPapers')),
      ]);
      const mQuestions = qSnap.docs
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .filter(q => q.isMinisterial);
      const rows = mQuestions.map(q => ({
        'النوع': 'سؤال وزاري',
        'العنوان / النص': String(q.questionText || '').slice(0, 90),
        'السنة': q.sourceYear || '-',
        'الدور': q.sourceRound || '-',
        'الموضوع': q.topic || '-',
        'الحالة': q.status,
      }));
      pSnap.docs.forEach(d => {
        const p = d.data() as any;
        rows.push({
          'النوع': 'ورقة وزارية رسمية',
          'العنوان / النص': p.title,
          'السنة': p.year,
          'الدور': p.round,
          'الموضوع': `${p.gradeName || ''} - ${p.branchName || ''}`,
          'الحالة': p.status,
        });
      });
      return rows;
    }

    // questions
    const qSnap = await getDocs(collection(db, 'questionBank'));
    return qSnap.docs.map(d => {
      const q = d.data() as any;
      return {
        'الموضوع': q.topic || 'عام',
        'النوع': q.questionType,
        'الصعوبة': q.difficulty,
        'وزاري؟': q.isMinisterial ? 'نعم' : 'لا',
        'الدرجة الافتراضية': q.defaultMarks || 10,
        'الحالة': q.status,
        'النص': String(q.questionText || '').slice(0, 100),
      };
    });
  };

  const handleLoadPreview = async () => {
    setIsExporting(true);
    setReportError(null);
    try {
      const rows = await buildReportRows();
      setPreviewRows(rows);
      if (rows.length === 0) {
        setReportError('لا توجد بيانات مطابقة في هذا النطاق لعرضها.');
      }
    } catch (err: any) {
      setReportError(err?.message || 'تعذر تحميل معاينة التقرير');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExport = async (format: 'csv' | 'excel') => {
    setIsExporting(true);
    setReportError(null);
    try {
      const rows = await buildReportRows();
      setPreviewRows(rows);
      if (rows.length === 0) {
        setReportError('لا توجد بيانات مطابقة لتصديرها في هذا التقرير.');
        return;
      }

      if (format === 'excel') {
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Meyar_Report');
        XLSX.writeFile(wb, `meyar_${reportType}_report.xlsx`);
      } else {
        const headers = Object.keys(rows[0]);
        const csvLines = rows.map(r =>
          headers.map(h => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(',')
        );
        const csv = '\uFEFF' + [headers.join(','), ...csvLines].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `meyar_${reportType}_report.csv`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err: any) {
      setReportError(err?.message || 'تعذر تصدير التقرير');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">التقارير والتصدير الفعلي</h1>
          <p className="text-slate-600 mt-1">استخرج تقارير حقيقية للطلبة والامتحانات والأسئلة الوزارية بصيغة Excel أو CSV أو للطباعة.</p>
        </div>
        <Button variant="outline" onClick={() => window.print()} className="gap-2">
          <Printer className="w-4 h-4" /> طباعة التقرير المعروض
        </Button>
      </div>

      {reportError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between print:hidden">
          <span>{reportError}</span>
          <button type="button" onClick={() => setReportError(null)} className="underline">إغلاق</button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 print:hidden">
        <div className="md:col-span-1 space-y-4">
          <Card>
            <CardHeader><CardTitle>نوع التقرير</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <ReportTypeBtn id="exams" label="تقرير أداء ونتائج الامتحانات" current={reportType} set={setReportType} />
              <ReportTypeBtn id="students" label="تقرير الطلاب الشامل" current={reportType} set={setReportType} />
              <ReportTypeBtn id="groups" label="تقرير المجموعات الدراسية" current={reportType} set={setReportType} />
              <ReportTypeBtn id="questions" label="تقرير بنك الأسئلة" current={reportType} set={setReportType} />
              <ReportTypeBtn id="ministerial" label="الأرشيف الوزاري العراقي" current={reportType} set={setReportType} />
            </CardContent>
          </Card>
        </div>

        <div className="md:col-span-2 space-y-4">
          <Card>
            <CardHeader><CardTitle>خيارات التصفية والتصدير</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">الفترة الزمنية</label>
                  <select value={dateRange} onChange={e => setDateRange(e.target.value)} className="w-full h-10 px-3 bg-white border border-slate-300 rounded-lg">
                    <option value="7">آخر 7 أيام</option>
                    <option value="30">آخر 30 يومًا</option>
                    <option value="90">آخر 90 يومًا</option>
                    <option value="all">كل الأوقات</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">المجموعة (اختياري)</label>
                  <select value={groupId} onChange={e => setGroupId(e.target.value)} className="w-full h-10 px-3 bg-white border border-slate-300 rounded-lg">
                    <option value="">جميع المجموعات</option>
                    {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex flex-wrap gap-3">
                <Button onClick={handleLoadPreview} variant="outline" disabled={isExporting} className="gap-2">
                  {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  معاينة البيانات
                </Button>
                <Button onClick={() => handleExport('csv')} variant="outline" disabled={isExporting} className="gap-2">
                  <FileText className="w-4 h-4" /> تصدير CSV
                </Button>
                <Button onClick={() => handleExport('excel')} disabled={isExporting} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white">
                  <Download className="w-4 h-4" /> تصدير Excel (.xlsx)
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {previewRows.length > 0 && (
        <Card>
          <CardHeader><CardTitle>معاينة التقرير ({previewRows.length} سجل)</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-right text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b">
                <tr>
                  {Object.keys(previewRows[0]).map(col => (
                    <th key={col} className="p-3 font-bold text-slate-700">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {previewRows.slice(0, 50).map((row, idx) => (
                  <tr key={idx}>
                    {Object.keys(previewRows[0]).map(col => (
                      <td key={col} className="p-3 text-slate-700">{String(row[col] ?? '-')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ReportTypeBtn({ id, label, current, set }: { id: any; label: string; current: string; set: (id: any) => void }) {
  const active = current === id;
  return (
    <button
      onClick={() => set(id)}
      className={`w-full text-right px-4 py-3 rounded-lg border transition-all flex items-center justify-between ${
        active ? 'bg-primary-50 border-primary-200 text-primary-700 font-bold' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
      }`}
    >
      {label}
      {active && <div className="w-2 h-2 rounded-full bg-primary-600" />}
    </button>
  );
}
