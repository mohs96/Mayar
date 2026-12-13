import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileWarning,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button, cn } from '../../components/ui/Button';
import { getAuthHeaders, parseJsonResponse } from '../../lib/api';

interface CompletionStatsResponse {
  generatedAt: string;
  sourceTruth: string;
  hierarchyCounts: {
    countries: number;
    educationSystems: number;
    educationalStages: number;
    gradeLevels: number;
    academicBranches: number;
    subjects: number;
    terms: number;
    bookEditions: number;
    chapters: number;
    units: number;
    lessons: number;
    learningObjectives: number;
  };
  textbookStats: {
    totalBooks: number;
    publishedBooks: number;
    draftBooks: number;
    reviewBooks: number;
    totalDeclaredPages: number;
    totalStoredPages: number;
    indexedPages: number;
    ocrPages: number;
    needsOcrPages: number;
    failedPages: number;
    totalQuestionBank: number;
    publishedQuestionBank: number;
    totalMinisterialQuestions: number;
    verifiedMinisterialQuestions: number;
    ministerialBankQuestions: number;
    totalMinisterialPapers: number;
  };
  booksStatus: Array<{
    id: string;
    title: string;
    subjectId: string;
    subjectName: string;
    gradeId: string;
    gradeName: string;
    edition: string;
    editionId: string;
    status: string;
    totalDeclaredPages: number;
    storedPagesCount: number;
    indexedPagesCount: number;
    ocrPagesCount: number;
    needsOcrPagesCount: number;
    failedPagesCount: number;
    coveragePercent: number;
    missingPagesCount: number;
    isComplete: boolean;
  }>;
  booksMissingContent: any[];
  gradeCoverage: Array<{
    gradeId: string;
    gradeName: string;
    isMinisterialExamYear: boolean;
    subjectsCount: number;
    readySubjectsCount: number;
    booksCount: number;
    indexedPagesCount: number;
    chaptersCount: number;
    lessonsCount: number;
    completionPercent: number;
  }>;
  subjectCoverage: Array<{
    subjectId: string;
    subjectName: string;
    gradeId: string;
    chaptersCount: number;
    unitsCount: number;
    lessonsCount: number;
    textbooksCount: number;
    publishedBooksCount: number;
    indexedPagesCount: number;
    questionBankCount: number;
    ministerialCount: number;
    status: string;
  }>;
  realGaps: Array<{
    id: string;
    severity: 'critical' | 'warning' | 'info';
    category: string;
    title: string;
    detail: string;
    affectedCount: number;
  }>;
}

interface ImportTemplateDef {
  entityType: string;
  title: string;
  description: string;
  requiredFields: string[];
  csvHeader: string;
  csvSample: string;
  jsonSample: any[];
}

export function AdminCurriculumCompletion() {
  const [stats, setStats] = useState<CompletionStatsResponse | null>(null);
  const [templates, setTemplates] = useState<ImportTemplateDef[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Import Template & Sandbox Dry-Run Tester
  const [activeTemplateType, setActiveTemplateType] = useState<string>('textbooks');
  const [jsonPayloadText, setJsonPayloadText] = useState<string>('');
  const [batchResult, setBatchResult] = useState<any | null>(null);
  const [isRunningBatch, setIsRunningBatch] = useState(false);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  async function fetchDashboardData() {
    setIsLoading(true);
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const [statsRes, tplRes] = await Promise.all([
        fetch('/api/curriculum-foundation/completion-stats', { headers }),
        fetch('/api/curriculum-foundation/import-templates', { headers }),
      ]);

      const statsData = await parseJsonResponse(statsRes);
      if (!statsRes.ok) throw new Error(statsData?.error || 'تعذر تحميل إحصائيات اكتمال المناهج');

      const tplData = await parseJsonResponse(tplRes);
      if (!tplRes.ok) throw new Error(tplData?.error || 'تعذر تحميل قوالب الاستيراد');

      setStats(statsData);
      const tList: ImportTemplateDef[] = tplData.templates || [];
      setTemplates(tList);
      if (tList.length > 0 && !jsonPayloadText) {
        const first = tList[0];
        setActiveTemplateType(first.entityType);
        setJsonPayloadText(JSON.stringify(first.jsonSample, null, 2));
      }
    } catch (err: any) {
      setError(err?.message || 'حدث خطأ أثناء جلب بيانات قاعدة المناهج');
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const currentTemplate = templates.find((t) => t.entityType === activeTemplateType);

  const handleSelectTemplate = (tpl: ImportTemplateDef) => {
    setActiveTemplateType(tpl.entityType);
    setJsonPayloadText(JSON.stringify(tpl.jsonSample, null, 2));
    setBatchResult(null);
  };

  const handleDownloadCsv = (tpl: ImportTemplateDef) => {
    const blob = new Blob(['\uFEFF' + tpl.csvSample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `miyar_template_${tpl.entityType}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(`تم نسخ ${label}`);
      setTimeout(() => setCopiedMsg(null), 2500);
    } catch {
      setCopiedMsg(null);
    }
  };

  const handleRunImportCheck = async (mode: 'dry_run' | 'sandbox') => {
    setIsRunningBatch(true);
    setError(null);
    setBatchResult(null);
    try {
      const items = JSON.parse(jsonPayloadText);
      const headers = await getAuthHeaders();
      const res = await fetch('/api/curriculum-foundation/import-batch', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          entityType: activeTemplateType,
          items,
          mode,
        }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) throw new Error(data?.error || 'فشل فحص دفعة الاستيراد');
      setBatchResult(data);
    } catch (err: any) {
      setError(err?.message || 'صيغة JSON غير صالحة أو تعذر الفحص');
    } finally {
      setIsRunningBatch(false);
    }
  };

  const handleRollbackSandbox = async (batchId: string) => {
    setIsRollingBack(true);
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/curriculum-foundation/rollback/${batchId}`, {
        method: 'POST',
        headers,
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) throw new Error(data?.error || 'فشل التراجع عن الدفعة المعزولة');
      setBatchResult((prev: any) => (prev ? { ...prev, status: 'rolled_back', deletedCount: data.deletedCount } : prev));
    } catch (err: any) {
      setError(err?.message || 'تعذر تنفيذ التراجع');
    } finally {
      setIsRollingBack(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3 text-slate-500">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
        <span className="text-sm font-bold font-cairo">جاري فحص قاعدة المناهج والكتب الفعلية في Firestore...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-20">
      {/* Top Header */}
      <div className="bg-gradient-to-l from-slate-900 via-indigo-950 to-slate-900 text-white p-6 rounded-2xl shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 bg-white/10 border border-white/15 px-3 py-1 rounded-full text-xs font-bold text-indigo-200 mb-2">
            <Database className="w-3.5 h-3.5" />
            الحقيقة المباشرة من Firestore (Zero Mock / Zero Static Count)
          </div>
          <h1 className="text-2xl sm:text-3xl font-black font-cairo">لوحة اكتمال المناهج والكتب العراقية</h1>
          <p className="text-slate-300 text-xs sm:text-sm mt-1">
            جرد حقيقي لعدد الكتب المنشورة، الصفحات المفهرسة مقابل فشل OCR، التغطية حسب الصف والمادة، وقوالب الاستيراد الآمنة.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            onClick={fetchDashboardData}
            className="bg-white/10 hover:bg-white/20 text-white border-white/20 gap-2 text-xs font-bold"
          >
            <RefreshCw className="w-4 h-4" /> تحديث من Firestore
          </Button>
          <Link to="/admin/content-studio">
            <Button className="bg-indigo-500 hover:bg-indigo-600 text-white gap-2 text-xs font-bold">
              <BookOpen className="w-4 h-4" /> استوديو الكتب و OCR
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-bold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {stats && (
        <>
          {/* Primary KPIs Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-slate-200 shadow-xs">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-xs text-slate-500 font-bold mb-2">
                  <span>الكتب المنهجية الفعلية</span>
                  <BookOpen className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-3xl font-black text-slate-900 tabular-nums">
                  {stats.textbookStats.publishedBooks}
                  <span className="text-sm font-medium text-slate-400 mr-1.5">منشور / {stats.textbookStats.totalBooks} إجمالي</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-2">
                  مسودة: {stats.textbookStats.draftBooks} • قيد المراجعة: {stats.textbookStats.reviewBooks}
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-xs">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-xs text-slate-500 font-bold mb-2">
                  <span>صفحات الكتب المفهرسة لـ RAG</span>
                  <FileCheck2 className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-3xl font-black text-emerald-700 tabular-nums">
                  {stats.textbookStats.indexedPages}
                  <span className="text-sm font-medium text-slate-400 mr-1.5">صفحة مفهرسة</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-2">
                  إجمالي السجلات: {stats.textbookStats.totalStoredPages} • فشل OCR: <strong className="text-rose-600">{stats.textbookStats.failedPages}</strong> • بانتظار OCR: <strong className="text-amber-600">{stats.textbookStats.needsOcrPages}</strong>
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-xs">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-xs text-slate-500 font-bold mb-2">
                  <span>الفصول والوحدات والدروس الفعلية</span>
                  <Layers className="w-4 h-4 text-indigo-600" />
                </div>
                <div className="text-3xl font-black text-indigo-700 tabular-nums">
                  {stats.hierarchyCounts.lessons}
                  <span className="text-sm font-medium text-slate-400 mr-1.5">درس مسجل</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-2">
                  فصول: {stats.hierarchyCounts.chapters} • وحدات: {stats.hierarchyCounts.units} • أهداف: {stats.hierarchyCounts.learningObjectives}
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-xs">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-xs text-slate-500 font-bold mb-2">
                  <span>بنك الأسئلة والأرشيف الوزاري</span>
                  <ShieldCheck className="w-4 h-4 text-amber-600" />
                </div>
                <div className="text-3xl font-black text-slate-900 tabular-nums">
                  {stats.textbookStats.publishedQuestionBank}
                  <span className="text-sm font-medium text-slate-400 mr-1.5">منشور / {stats.textbookStats.totalQuestionBank} سؤال</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-2">
                  أسئلة وزارية: {stats.textbookStats.ministerialBankQuestions} (ميتاداتا: {stats.textbookStats.totalMinisterialQuestions}) • أوراق وزارية: {stats.textbookStats.totalMinisterialPapers}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Real Gaps Inventory */}
          <Card className="border-amber-200 bg-amber-50/40 shadow-xs">
            <CardHeader className="pb-3 border-b border-amber-100">
              <CardTitle className="text-base font-cairo flex items-center gap-2 text-amber-950">
                <FileWarning className="w-5 h-5 text-amber-600" />
                جرد النواقص الفعلية في قاعدة البيانات ({stats.realGaps.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-2.5">
              {stats.realGaps.length === 0 ? (
                <div className="text-sm text-emerald-700 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" /> لا توجد فجوات حرجة مكتشفة في البيانات الحالية.
                </div>
              ) : (
                stats.realGaps.map((gap) => (
                  <div
                    key={gap.id}
                    className={cn(
                      'p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2',
                      gap.severity === 'critical'
                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                        : gap.severity === 'warning'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-blue-50 border-blue-200 text-blue-900'
                    )}
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-white/80 text-[10px] font-mono uppercase">
                          {gap.severity} • {gap.category}
                        </span>
                        <span>{gap.title}</span>
                      </div>
                      <p className="text-[11px] opacity-90">{gap.detail}</p>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Hierarchy Storage Snapshot */}
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-base font-cairo">جرد كيانات التسلسل الهرمي المخزّنة في Firestore</CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                {[
                  { label: 'الدول (Countries)', val: stats.hierarchyCounts.countries },
                  { label: 'الأنظمة التعليمية', val: stats.hierarchyCounts.educationSystems },
                  { label: 'المراحل الدراسية', val: stats.hierarchyCounts.educationalStages },
                  { label: 'الصفوف (Grades)', val: stats.hierarchyCounts.gradeLevels },
                  { label: 'الفروع (Branches)', val: stats.hierarchyCounts.academicBranches },
                  { label: 'المواد (Subjects)', val: stats.hierarchyCounts.subjects },
                  { label: 'الكورسات (Terms)', val: stats.hierarchyCounts.terms },
                  { label: 'طبعات الكتب', val: stats.hierarchyCounts.bookEditions },
                  { label: 'الفصول (Chapters)', val: stats.hierarchyCounts.chapters },
                  { label: 'الوحدات (Units)', val: stats.hierarchyCounts.units },
                  { label: 'الدروس (Lessons)', val: stats.hierarchyCounts.lessons },
                  { label: 'الأهداف التعليمية', val: stats.hierarchyCounts.learningObjectives },
                ].map((item) => (
                  <div
                    key={item.label}
                    className={cn(
                      'p-3 rounded-xl border',
                      item.val > 0 ? 'bg-slate-50 border-slate-200' : 'bg-rose-50/40 border-rose-200/80'
                    )}
                  >
                    <div className="text-[11px] text-slate-500 font-bold">{item.label}</div>
                    <div className="text-xl font-black text-slate-900 mt-1 tabular-nums">{item.val}</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Books Status Table */}
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between">
              <CardTitle className="text-base font-cairo">حالة الكتب المنهجية وفهرسة الصفحات ({stats.booksStatus.length})</CardTitle>
              <span className="text-xs text-slate-500">
                كتب تنقصها صفحات أو تحتاج OCR: <strong>{stats.booksMissingContent.length}</strong>
              </span>
            </CardHeader>
            <CardContent className="p-4">
              {stats.booksStatus.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 border border-dashed rounded-xl bg-slate-50">
                  لا توجد أي كتب مسجلة في مجموعة <code className="font-mono">textbooks</code> بعد.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 px-3">الكتاب والطبعة</th>
                        <th className="py-2 px-3">الحالة</th>
                        <th className="py-2 px-3">المفهرسة / المعلنة</th>
                        <th className="py-2 px-3">OCR فاشلة / معلقة</th>
                        <th className="py-2 px-3">نسبة التغطية</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.booksStatus.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">{b.title}</div>
                            <div className="text-[11px] text-slate-500">{b.subjectName || b.subjectId} • {b.edition || 'بدون طبعة'}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={cn(
                              'px-2 py-0.5 rounded-full font-bold text-[10px]',
                              b.status === 'published' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                            )}>
                              {b.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums">
                            {b.indexedPagesCount} / {b.totalDeclaredPages || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums">
                            <span className={b.failedPagesCount > 0 ? 'text-rose-600 font-bold' : 'text-slate-400'}>
                              {b.failedPagesCount} فاشلة
                            </span>
                            {' / '}
                            <span className={b.needsOcrPagesCount > 0 ? 'text-amber-600 font-bold' : 'text-slate-400'}>
                              {b.needsOcrPagesCount} معلق
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-bold tabular-nums">{b.coveragePercent}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* CSV / JSON Import Templates + Dry-Run / Sandbox Testing */}
          <Card className="border-indigo-200 shadow-xs">
            <CardHeader className="pb-3 border-b border-indigo-100 flex flex-row items-center justify-between flex-wrap gap-2">
              <CardTitle className="text-base font-cairo flex items-center gap-2 text-indigo-950">
                <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
                قوالب الاستيراد الموثّقة والفحص الجاف (Dry-Run &amp; Sandbox Rollback)
              </CardTitle>
              {copiedMsg && <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">{copiedMsg}</span>}
            </CardHeader>
            <CardContent className="p-4 space-y-4">
              <div className="flex flex-wrap gap-2">
                {templates.map((tpl) => (
                  <button
                    key={tpl.entityType}
                    onClick={() => handleSelectTemplate(tpl)}
                    className={cn(
                      'px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors',
                      activeTemplateType === tpl.entityType
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    )}
                  >
                    {tpl.entityType}
                  </button>
                ))}
              </div>

              {currentTemplate && (
                <div className="space-y-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="font-bold text-slate-900 text-sm">{currentTemplate.title}</div>
                    <p className="text-slate-600">{currentTemplate.description}</p>
                    <div className="text-[11px] text-slate-500">
                      <strong>الحقول الإلزامية:</strong>{' '}
                      <code className="font-mono text-indigo-700">{currentTemplate.requiredFields.join(', ')}</code>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleDownloadCsv(currentTemplate)}
                        className="gap-1.5 text-xs"
                      >
                        <Download className="w-3.5 h-3.5" /> تنزيل نموذج CSV
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleCopyText(currentTemplate.csvSample, 'CSV')}
                        className="gap-1.5 text-xs"
                      >
                        نسخ نموذج CSV
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleCopyText(JSON.stringify(currentTemplate.jsonSample, null, 2), 'JSON')}
                        className="gap-1.5 text-xs"
                      >
                        نسخ نموذج JSON
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-700">مصفوفة JSON للفحص الجاف (Dry-Run) أو الاستيراد المعزول (Sandbox):</label>
                    <textarea
                      rows={8}
                      value={jsonPayloadText}
                      onChange={(e) => setJsonPayloadText(e.target.value)}
                      dir="ltr"
                      className="w-full font-mono text-[11px] border border-slate-200 rounded-xl p-3 bg-slate-950 text-emerald-300 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      onClick={() => handleRunImportCheck('dry_run')}
                      disabled={isRunningBatch}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold gap-1.5 text-xs"
                    >
                      {isRunningBatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      فحص جاف (Dry-Run بدون كتابة)
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => handleRunImportCheck('sandbox')}
                      disabled={isRunningBatch}
                      className="border-amber-300 text-amber-800 hover:bg-amber-50 font-bold gap-1.5 text-xs"
                    >
                      <UploadCloud className="w-3.5 h-3.5" /> استيراد معزول (Sandbox)
                    </Button>
                  </div>

                  {batchResult && (
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="font-bold text-slate-900">
                          نتيجة التنفيذ ({batchResult.mode} • {batchResult.targetCollection})
                        </span>
                        {batchResult.id && batchResult.status !== 'rolled_back' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleRollbackSandbox(batchResult.id)}
                            disabled={isRollingBack}
                            className="text-rose-700 border-rose-200 hover:bg-rose-50 gap-1.5 text-xs"
                          >
                            {isRollingBack ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                            تراجع فوري (Rollback)
                          </Button>
                        )}
                      </div>
                      <pre dir="ltr" className="text-[11px] font-mono bg-white p-3 rounded-lg border border-slate-200 overflow-x-auto max-h-64">
                        {JSON.stringify(batchResult, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
