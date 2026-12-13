import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import {
  Loader2,
  ShieldAlert,
  BookOpen,
  Layers,
  Plus,
  Database,
  RefreshCw,
  AlertCircle,
  BarChart3,
  ListFilter,
  Edit,
  FileQuestion,
  FileText,
  Trash2,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import { analyticsService } from '../../services/analyticsService';
import { ministerialService, OfficialArchiveAnalytics } from '../../services/ministerialService';
import { MinisterialExamPaper, MinisterialRound } from '../../types';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';

const IRAQ_GRADES = [
  { id: 'grade-6-primary', name: 'السادس الابتدائي', stageId: 'primary' },
  { id: 'grade-3-intermediate', name: 'الثالث المتوسط', stageId: 'intermediate' },
  { id: 'grade-6-preparatory', name: 'السادس الإعدادي', stageId: 'preparatory' },
];

const ROUND_OPTIONS: Array<{ value: MinisterialRound; label: string }> = [
  { value: 'first', label: 'الدور الأول' },
  { value: 'second', label: 'الدور الثاني' },
  { value: 'third', label: 'الدور الثالث' },
  { value: 'preliminary', label: 'التمهيدي' },
  { value: 'supplementary', label: 'الدور التكميلي' },
];

export function AdminMinisterialAnalytics() {
  const [data, setData] = useState<any>({ total: 0, byYear: {}, byRole: {}, byTopic: {}, questions: [] });
  const [archiveStats, setArchiveStats] = useState<OfficialArchiveAnalytics | null>(null);
  const [papers, setPapers] = useState<MinisterialExamPaper[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'analytics' | 'papers' | 'questions'>('analytics');

  // New Official Paper Modal State
  const [showPaperForm, setShowPaperForm] = useState(false);
  const [isSavingPaper, setIsSavingPaper] = useState(false);
  const [paperFormError, setPaperFormError] = useState<string | null>(null);
  const [confirmDeletePaperId, setConfirmDeletePaperId] = useState<string | null>(null);
  const [paperForm, setPaperForm] = useState({
    title: '',
    gradeId: 'grade-6-preparatory',
    branchName: 'العلمي',
    subjectName: 'الرياضيات',
    year: 2024,
    round: 'first' as MinisterialRound,
    totalMarks: 100,
    officialQuestionsUrl: '',
    officialAnswersUrl: '',
    notes: '',
    chapterMarksText: 'الفصل الأول: 20\nالفصل الثاني: 20\nالفصل الثالث: 30\nالفصل الرابع: 30',
  });

  const loadData = async () => {
    setIsLoading(true);
    setHasError(false);
    setErrorMessage(null);
    try {
      const [res, arch, paperList] = await Promise.all([
        analyticsService.getMinisterialAnalytics(),
        ministerialService.getOfficialArchiveAnalytics(true),
        ministerialService.getExamPapers(),
      ]);
      setData(res || { total: 0, byYear: {}, byRole: {}, byTopic: {}, questions: [] });
      setArchiveStats(arch);
      setPapers(paperList);
    } catch (e: any) {
      console.error('Error loading ministerial analytics:', e);
      setHasError(true);
      setErrorMessage(e?.message || 'حدث خطأ أثناء تحميل البيانات الوزارية');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSavePaper = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaperFormError(null);
    if (!paperForm.title.trim()) {
      setPaperFormError('يرجى إدخال عنوان الورقة الوزارية');
      return;
    }
    setIsSavingPaper(true);
    try {
      const gradeObj = IRAQ_GRADES.find(g => g.id === paperForm.gradeId) || IRAQ_GRADES[2];
      const markDistribution = paperForm.chapterMarksText
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => {
          const [chTitle, marksStr] = line.split(':').map(s => s.trim());
          return {
            chapterTitle: chTitle || line,
            marks: Number(marksStr) || 0,
          };
        });

      await ministerialService.createExamPaper({
        title: paperForm.title.trim(),
        countryId: 'iq',
        stageId: gradeObj.stageId,
        gradeId: gradeObj.id,
        gradeName: gradeObj.name,
        branchName: paperForm.branchName,
        subjectId: 'math',
        subjectName: paperForm.subjectName,
        year: Number(paperForm.year),
        round: paperForm.round,
        totalMarks: Number(paperForm.totalMarks || 100),
        officialQuestionsUrl: paperForm.officialQuestionsUrl.trim() || undefined,
        officialAnswersUrl: paperForm.officialAnswersUrl.trim() || undefined,
        markDistribution,
        linkedQuestionIds: [],
        verifiedOfficial: true,
        notes: paperForm.notes.trim(),
        status: 'published',
      });

      setShowPaperForm(false);
      setPaperForm(p => ({ ...p, title: '', officialQuestionsUrl: '', officialAnswersUrl: '', notes: '' }));
      await loadData();
    } catch (err: any) {
      setPaperFormError(err?.message || 'تعذر حفظ الورقة الوزارية');
    } finally {
      setIsSavingPaper(false);
    }
  };

  const handleDeletePaper = async (id: string) => {
    try {
      await ministerialService.deleteExamPaper(id);
      setConfirmDeletePaperId(null);
      await loadData();
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر حذف الورقة الوزارية');
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 space-y-4">
        <Loader2 className="w-10 h-10 animate-spin text-primary-600" />
        <p className="text-slate-600 font-medium">جاري تحميل الأرشيف والتحليلات الوزارية...</p>
      </div>
    );
  }

  if (hasError) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold font-cairo text-slate-900">الأرشيف الوزاري العراقي</h1>
        <Card className="border-danger-200 bg-danger-50">
          <CardContent className="p-8 text-center">
            <AlertCircle className="w-12 h-12 text-danger-500 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-danger-800">تعذر تحميل البيانات الوزارية</h3>
            <p className="text-danger-600 text-sm mt-1">{errorMessage}</p>
            <Button onClick={loadData} className="mt-4 gap-2" variant="outline">
              <RefreshCw className="w-4 h-4" /> إعادة المحاولة
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const totalCount = archiveStats?.totalQuestions ?? data.total ?? 0;
  const questionsList = data.questions || [];
  const yearData = archiveStats?.byYear || [];
  const roleData = (archiveStats?.byRound || []).map(r => ({ name: r.label, value: r.count }));
  const topTopics = archiveStats?.topTopics || [];
  const COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#6366f1', '#ec4899'];

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900 flex items-center gap-3">
            <ShieldAlert className="w-8 h-8 text-amber-600" />
            الأرشيف الوزاري العراقي والتحليلات
          </h1>
          <p className="text-slate-600 mt-1">
            أرشيف الأسئلة والدفاتر الوزارية الرسمية (السادس الابتدائي، الثالث المتوسط، السادس الإعدادي) وتكرارات المواضيع.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setShowPaperForm(true)} className="gap-2">
            <FileText className="w-4 h-4" /> أرشفة ورقة وزارية رسمية
          </Button>
          <Link to="/admin/questions/new">
            <Button className="gap-2">
              <Plus className="w-4 h-4" /> إضافة سؤال وزاري
            </Button>
          </Link>
        </div>
      </div>

      {/* Real Computed Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-amber-50 border-amber-100">
          <CardContent className="p-5">
            <ShieldAlert className="w-7 h-7 text-amber-600 mb-2" />
            <p className="text-xs font-medium text-amber-800">الأسئلة الوزارية الموثقة</p>
            <h3 className="text-2xl font-black text-amber-900">{totalCount}</h3>
          </CardContent>
        </Card>
        <Card className="bg-primary-50 border-primary-100">
          <CardContent className="p-5">
            <FileText className="w-7 h-7 text-primary-600 mb-2" />
            <p className="text-xs font-medium text-primary-800">الأوراق الوزارية الرسمية</p>
            <h3 className="text-2xl font-black text-primary-900">{papers.length}</h3>
          </CardContent>
        </Card>
        <Card className="bg-emerald-50 border-emerald-100">
          <CardContent className="p-5">
            <Layers className="w-7 h-7 text-emerald-600 mb-2" />
            <p className="text-xs font-medium text-emerald-800">أكثر موضوع تكراراً</p>
            <h3 className="text-lg font-black text-emerald-900 truncate">{archiveStats?.topTopicName || 'لا يوجد'}</h3>
          </CardContent>
        </Card>
        <Card className="bg-indigo-50 border-indigo-100">
          <CardContent className="p-5">
            <BookOpen className="w-7 h-7 text-indigo-600 mb-2" />
            <p className="text-xs font-medium text-indigo-800">نطاق السنوات المغطاة</p>
            <h3 className="text-lg font-black text-indigo-900">{archiveStats?.yearRangeLabel || '-'}</h3>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 gap-4">
        <button
          onClick={() => setActiveTab('analytics')}
          className={`pb-3 px-1 font-bold text-sm flex items-center gap-2 border-b-2 transition-colors ${
            activeTab === 'analytics' ? 'border-primary-600 text-primary-600' : 'border-transparent text-slate-500'
          }`}
        >
          <BarChart3 className="w-4 h-4" /> إحصائيات التكرار والدرجات
        </button>
        <button
          onClick={() => setActiveTab('papers')}
          className={`pb-3 px-1 font-bold text-sm flex items-center gap-2 border-b-2 transition-colors ${
            activeTab === 'papers' ? 'border-primary-600 text-primary-600' : 'border-transparent text-slate-500'
          }`}
        >
          <FileText className="w-4 h-4" /> الأوراق الامتحانية الرسمية ({papers.length})
        </button>
        <button
          onClick={() => setActiveTab('questions')}
          className={`pb-3 px-1 font-bold text-sm flex items-center gap-2 border-b-2 transition-colors ${
            activeTab === 'questions' ? 'border-primary-600 text-primary-600' : 'border-transparent text-slate-500'
          }`}
        >
          <ListFilter className="w-4 h-4" /> الأسئلة الوزارية ({questionsList.length})
        </button>
      </div>

      {activeTab === 'analytics' && (
        <div className="space-y-6">
          {totalCount === 0 && papers.length === 0 ? (
            <Card className="border-dashed border-2 border-slate-200 bg-white">
              <CardContent className="p-12 text-center">
                <FileQuestion className="w-12 h-12 text-amber-500 mx-auto mb-3" />
                <h3 className="text-xl font-bold text-slate-800">لا توجد بيانات وزارية مضافة بعد</h3>
                <p className="text-sm text-slate-500 mt-1">أضف أسئلة وزارية أو أرشف أوراق الامتحانات الرسمية لتظهر الإحصائيات الحقيقية هنا.</p>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card>
                  <CardHeader><CardTitle>التغطية حسب السنة الدراسية</CardTitle></CardHeader>
                  <CardContent>
                    {yearData.length === 0 ? (
                      <p className="text-center text-slate-500 py-10">لا توجد بيانات سنوات.</p>
                    ) : (
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={yearData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="year" />
                            <YAxis allowDecimals={false} />
                            <Tooltip />
                            <Bar dataKey="count" name="عدد الأسئلة" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle>توزيع الأدوار الامتحانية</CardTitle></CardHeader>
                  <CardContent>
                    {roleData.length === 0 ? (
                      <p className="text-center text-slate-500 py-10">لا توجد بيانات للأدوار.</p>
                    ) : (
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={roleData} innerRadius={55} outerRadius={80} paddingAngle={4} dataKey="value">
                              {roleData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                            </Pie>
                            <Tooltip />
                            <Legend />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader><CardTitle>أكثر المواضيع تكراراً في الوزاري (إحصائية فعلية)</CardTitle></CardHeader>
                <CardContent>
                  {topTopics.length === 0 ? (
                    <p className="text-slate-500 text-center py-6">لا توجد مواضيع مسجلة.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-sm">
                        <thead className="bg-slate-50 border-b">
                          <tr>
                            <th className="p-3">الموضوع</th>
                            <th className="p-3 text-center">عدد المرات</th>
                            <th className="p-3 text-center">النسبة</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {topTopics.map(t => (
                            <tr key={t.topic}>
                              <td className="p-3 font-bold text-slate-800">{t.topic}</td>
                              <td className="p-3 text-center"><span className="px-3 py-1 bg-amber-50 text-amber-800 rounded-full font-bold">{t.count}</span></td>
                              <td className="p-3 text-center font-medium text-slate-600">{t.percentage}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {activeTab === 'papers' && (
        <div className="space-y-4">
          {papers.length === 0 ? (
            <Card><CardContent className="p-10 text-center text-slate-500">لا توجد أوراق امتحانية رسمية مؤرشفة بعد.</CardContent></Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {papers.map(paper => (
                <Card key={paper.id} className="border-slate-200">
                  <CardContent className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 mb-2">
                          <CheckCircle2 className="w-3 h-3" /> نسخة وزارية رسمية موثقة
                        </span>
                        <h3 className="font-bold text-slate-900 text-lg">{paper.title}</h3>
                        <p className="text-xs text-slate-500">
                          {paper.gradeName} • {paper.branchName} • {paper.year} ({ROUND_OPTIONS.find(r => r.value === paper.round)?.label || paper.round})
                        </p>
                      </div>
                      {confirmDeletePaperId === paper.id ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <Button variant="outline" size="sm" onClick={() => handleDeletePaper(paper.id)} className="h-8 px-2 text-xs bg-rose-600 text-white border-rose-600 hover:bg-rose-700">
                            تأكيد
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => setConfirmDeletePaperId(null)} className="h-8 px-2 text-xs">
                            إلغاء
                          </Button>
                        </div>
                      ) : (
                        <Button variant="ghost" size="sm" onClick={() => setConfirmDeletePaperId(paper.id)} className="text-danger-600">
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      )}
                    </div>

                    {paper.markDistribution?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-2">
                        {paper.markDistribution.map((md, idx) => (
                          <span key={idx} className="text-xs px-2.5 py-1 bg-slate-100 rounded-lg text-slate-700">
                            {md.chapterTitle}: <strong>{md.marks} درجة</strong>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                      {paper.officialQuestionsUrl && (
                        <a href={paper.officialQuestionsUrl} target="_blank" rel="noreferrer" className="text-xs font-bold text-primary-600 flex items-center gap-1 hover:underline">
                          <ExternalLink className="w-3.5 h-3.5" /> ورقة الأسئلة الرسمية
                        </a>
                      )}
                      {paper.officialAnswersUrl && (
                        <a href={paper.officialAnswersUrl} target="_blank" rel="noreferrer" className="text-xs font-bold text-emerald-700 flex items-center gap-1 hover:underline mr-4">
                          <ExternalLink className="w-3.5 h-3.5" /> الأجوبة النموذجية (الفحص)
                        </a>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'questions' && (
        <Card className="border-slate-200">
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 border-b">
                <tr>
                  <th className="p-4">السؤال</th>
                  <th className="p-4">السنة</th>
                  <th className="p-4">الدور</th>
                  <th className="p-4">الموضوع</th>
                  <th className="p-4 text-center">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {questionsList.map((q: any) => (
                  <tr key={q.id} className="hover:bg-slate-50">
                    <td className="p-4 line-clamp-2 max-w-md font-medium">{q.questionText}</td>
                    <td className="p-4 font-bold">{q.sourceYear || '—'}</td>
                    <td className="p-4">{ROUND_OPTIONS.find(r => r.value === q.sourceRound)?.label || q.sourceRound || '—'}</td>
                    <td className="p-4">{q.topic || 'عام'}</td>
                    <td className="p-4 text-center">
                      <Link to={`/admin/questions/edit/${q.id}`}>
                        <Button variant="outline" size="sm" className="h-8 gap-1 text-xs">
                          <Edit className="w-3.5 h-3.5" /> تعديل
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Archive Official Paper Modal */}
      {showPaperForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3.5 sm:p-4 pb-safe">
          <form onSubmit={handleSavePaper} className="bg-white rounded-2xl max-w-2xl w-full p-4 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg sm:text-xl font-bold font-cairo text-slate-900">أرشفة ورقة امتحان وزاري رسمية</h3>
            {paperFormError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between gap-2">
                <span>{paperFormError}</span>
                <button type="button" onClick={() => setPaperFormError(null)} className="underline shrink-0">إغلاق</button>
              </div>
            )}
            <Input
              label="عنوان الورقة (مثال: أسئلة الرياضيات - السادس العلمي 2024 الدور الأول)"
              value={paperForm.title}
              onChange={e => setPaperForm(p => ({ ...p, title: e.target.value }))}
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1">الصف المنتهي</label>
                <select value={paperForm.gradeId} onChange={e => setPaperForm(p => ({ ...p, gradeId: e.target.value }))} className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-200 bg-white text-base sm:text-sm">
                  {IRAQ_GRADES.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </div>
              <Input label="الفرع" value={paperForm.branchName} onChange={e => setPaperForm(p => ({ ...p, branchName: e.target.value }))} />
              <Input label="السنة" type="number" value={String(paperForm.year)} onChange={e => setPaperForm(p => ({ ...p, year: Number(e.target.value) }))} />
              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1">الدور</label>
                <select value={paperForm.round} onChange={e => setPaperForm(p => ({ ...p, round: e.target.value as MinisterialRound }))} className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-200 bg-white text-base sm:text-sm">
                  {ROUND_OPTIONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input label="رابط PDF ورقة الأسئلة الرسمية (اختياري)" value={paperForm.officialQuestionsUrl} onChange={e => setPaperForm(p => ({ ...p, officialQuestionsUrl: e.target.value }))} />
              <Input label="رابط PDF الأجوبة النموذجية (اختياري)" value={paperForm.officialAnswersUrl} onChange={e => setPaperForm(p => ({ ...p, officialAnswersUrl: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-600 block mb-1">توزيع الدرجات على الفصول (سطر لكل فصل: اسم الفصل: الدرجة)</label>
              <textarea
                value={paperForm.chapterMarksText}
                onChange={e => setPaperForm(p => ({ ...p, chapterMarksText: e.target.value }))}
                className="w-full p-3 rounded-xl border border-slate-200 h-24 text-base sm:text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowPaperForm(false)} className="min-h-[44px]">إلغاء</Button>
              <Button type="submit" disabled={isSavingPaper} className="min-h-[44px]">
                {isSavingPaper ? <Loader2 className="w-4 h-4 animate-spin" /> : 'حفظ الورقة في الأرشيف'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
