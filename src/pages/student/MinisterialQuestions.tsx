import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { questionBankService } from '../../services/questionBankService';
import { ministerialService, OfficialArchiveAnalytics } from '../../services/ministerialService';
import { MinisterialQuestion, MinisterialExamPaper, Question } from '../../types';
import {
  Loader2,
  BookOpen,
  Star,
  ArrowRight,
  TrendingUp,
  FileText,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { MathMarkdown } from '../../components/ui/MathMarkdown';

const ROUND_LABELS: Record<string, string> = {
  first: 'الدور الأول',
  second: 'الدور الثاني',
  third: 'الدور الثالث',
  preliminary: 'التمهيدي',
  supplementary: 'الدور التكميلي',
};

export function MinisterialQuestions() {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [papers, setPapers] = useState<MinisterialExamPaper[]>([]);
  const [ministerialMetadata, setMinisterialMetadata] = useState<Record<string, MinisterialQuestion>>({});
  const [analytics, setAnalytics] = useState<OfficialArchiveAnalytics | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [gradeId, setGradeId] = useState<string>('');
  const [year, setYear] = useState<string>('');
  const [round, setRound] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'questions' | 'papers'>('questions');

  useEffect(() => {
    loadAll();
  }, [gradeId, year, round]);

  async function loadAll() {
    setIsLoading(true);
    try {
      const [qData, mData, pData, archStats] = await Promise.all([
        questionBankService.getQuestions({ isMinisterial: true, status: 'published' }),
        questionBankService.getMinisterialQuestions({
          year: year ? Number(year) : undefined,
          round: round || undefined,
        }),
        ministerialService.getExamPapers({
          status: 'published',
          gradeId: gradeId || undefined,
          year: year ? Number(year) : undefined,
          round: round || undefined,
        }),
        ministerialService.getOfficialArchiveAnalytics(false),
      ]);

      const metaMap: Record<string, MinisterialQuestion> = {};
      mData.forEach(m => {
        metaMap[m.questionBankId] = m;
      });

      if (!year && !round) {
        const allMeta = await questionBankService.getMinisterialQuestions();
        allMeta.forEach(m => {
          metaMap[m.questionBankId] = m;
        });
      }

      const filteredQ = qData.filter(q => {
        if (gradeId && q.gradeId && q.gradeId !== gradeId) return false;
        if (year && Number(q.sourceYear || metaMap[q.id]?.year) !== Number(year)) return false;
        if (round && (q.sourceRound || metaMap[q.id]?.round) !== round) return false;
        return true;
      });

      setQuestions(filteredQ);
      setPapers(pData);
      setMinisterialMetadata(metaMap);
      setAnalytics(archStats);
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  }

  const yearsOptions = analytics?.yearsCovered || [];

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-20">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900 flex items-center gap-3">
            <Star className="w-8 h-8 text-warning-500 fill-warning-500" />
            أرشيف الأسئلة والامتحانات الوزارية العراقية
          </h1>
          <p className="text-slate-600 mt-2">
            أسئلة وأجوبة نموذجية رسمية موثقة مع توزيع الدرجات وإحصائيات التكرار الفعلية
          </p>
        </div>
        <Link to="/student/questions" className="w-full sm:w-auto">
          <Button variant="outline" className="w-full sm:w-auto min-h-[44px] gap-2">
            بنك الأسئلة الكامل <ArrowRight className="w-4 h-4" />
          </Button>
        </Link>
      </div>

      {/* 100% Real Computed Analytics Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="bg-primary-50 border-primary-100">
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-primary-100 text-primary-600 rounded-xl flex items-center justify-center">
              <BookOpen className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-600">الأسئلة والأوراق الوزارية</p>
              <p className="text-2xl font-bold text-slate-900">
                {questions.length} سؤال • {papers.length} ورقة
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-success-50 border-success-100">
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-success-100 text-success-600 rounded-xl flex items-center justify-center">
              <TrendingUp className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-600">أكثر موضوع تكراراً</p>
              <p className="text-lg font-bold text-slate-900 truncate">
                {analytics?.topTopicName || 'لا توجد بيانات بعد'}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-warning-50 border-warning-100">
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-warning-100 text-warning-600 rounded-xl flex items-center justify-center">
              <Star className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-600">سنوات التغطية المتوفرة</p>
              <p className="text-xl font-bold text-slate-900">
                {analytics?.yearRangeLabel || '—'}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Real Topic Recurrence Chips */}
      {analytics && analytics.topTopics.length > 0 && (
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">توزيع المواضيع الأكثر وروداً في الامتحانات الوزارية (إحصائية فعلية)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {analytics.topTopics.slice(0, 6).map(t => (
              <span key={t.topic} className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900">
                {t.topic} ({t.count} مرة — {t.percentage}%)
              </span>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <Card className="border-slate-200">
        <CardContent className="p-3.5 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
          <select
            className="w-full min-h-[44px] h-11 px-4 rounded-xl border border-slate-200 bg-white text-base sm:text-sm text-slate-700"
            value={gradeId}
            onChange={e => setGradeId(e.target.value)}
          >
            <option value="">جميع المراحل المنتهية</option>
            <option value="grade-6-primary">السادس الابتدائي</option>
            <option value="grade-3-intermediate">الثالث المتوسط</option>
            <option value="grade-6-preparatory">السادس الإعدادي</option>
          </select>

          <select
            className="w-full min-h-[44px] h-11 px-4 rounded-xl border border-slate-200 bg-white text-base sm:text-sm text-slate-700"
            value={year}
            onChange={e => setYear(e.target.value)}
          >
            <option value="">جميع السنوات المتوفرة</option>
            {yearsOptions.map(y => (
              <option key={y} value={String(y)}>{y}</option>
            ))}
          </select>

          <select
            className="w-full min-h-[44px] h-11 px-4 rounded-xl border border-slate-200 bg-white text-base sm:text-sm text-slate-700"
            value={round}
            onChange={e => setRound(e.target.value)}
          >
            <option value="">جميع الأدوار</option>
            <option value="first">الدور الأول</option>
            <option value="second">الدور الثاني</option>
            <option value="third">الدور الثالث</option>
            <option value="preliminary">التمهيدي</option>
            <option value="supplementary">الدور التكميلي</option>
          </select>
        </CardContent>
      </Card>

      {/* Tabs */}
      <div className="w-full max-w-full min-w-0 flex gap-3 border-b border-slate-200 overflow-x-auto no-scrollbar">
        <button
          onClick={() => setActiveTab('questions')}
          className={`pb-3 px-2 min-h-[42px] text-xs sm:text-sm font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'questions' ? 'border-primary-600 text-primary-700' : 'border-transparent text-slate-500'
          }`}
        >
          الأسئلة الوزارية المفردة ({questions.length})
        </button>
        <button
          onClick={() => setActiveTab('papers')}
          className={`pb-3 px-2 min-h-[42px] text-xs sm:text-sm font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'papers' ? 'border-primary-600 text-primary-700' : 'border-transparent text-slate-500'
          }`}
        >
          دفاتر الأسئلة والأجوبة الرسمية ({papers.length})
        </button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
        </div>
      ) : activeTab === 'papers' ? (
        papers.length === 0 ? (
          <div className="text-center py-16 bg-slate-50 rounded-xl border border-slate-100">
            <FileText className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-slate-700">لا توجد أوراق امتحانية مطابقة للفلاتر</h3>
            <p className="text-sm text-slate-500 mt-1">سيتم عرض الدفاتر الرسمية فور نشرها في الأرشيف.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {papers.map(paper => (
              <Card key={paper.id} className="border-slate-200">
                <CardContent className="p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                      <CheckCircle2 className="w-3.5 h-3.5" /> ورقة رسمية {paper.year}
                    </span>
                    <span className="text-xs font-bold text-slate-500">
                      {ROUND_LABELS[paper.round] || paper.round}
                    </span>
                  </div>
                  <h3 className="font-bold text-lg text-slate-900">{paper.title}</h3>
                  <p className="text-xs text-slate-500">{paper.gradeName} • {paper.branchName} • {paper.subjectName}</p>

                  {paper.markDistribution?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-2">
                      {paper.markDistribution.map((md, idx) => (
                        <span key={idx} className="text-xs px-2.5 py-1 bg-slate-100 rounded-lg text-slate-700">
                          {md.chapterTitle}: <strong>{md.marks} درجة</strong>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-3 pt-3 border-t border-slate-100">
                    {paper.officialQuestionsUrl && (
                      <a href={paper.officialQuestionsUrl} target="_blank" rel="noreferrer" className="text-xs font-bold text-primary-600 flex items-center gap-1 hover:underline">
                        <ExternalLink className="w-3.5 h-3.5" /> تحميل الأسئلة الرسمية
                      </a>
                    )}
                    {paper.officialAnswersUrl && (
                      <a href={paper.officialAnswersUrl} target="_blank" rel="noreferrer" className="text-xs font-bold text-emerald-700 flex items-center gap-1 hover:underline">
                        <ExternalLink className="w-3.5 h-3.5" /> الأجوبة النموذجية
                      </a>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : questions.length === 0 ? (
        <div className="text-center py-20 bg-slate-50 rounded-xl border border-slate-100">
          <h3 className="text-lg font-bold text-slate-700">لا توجد أسئلة وزارية مطابقة</h3>
          <p className="text-slate-500 mt-2">جرّب تغيير السنة أو الدور لعرض المزيد من الأسئلة.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {questions.map(q => {
            const meta = ministerialMetadata[q.id];
            const yr = meta?.year || q.sourceYear;
            const rd = meta?.round || q.sourceRound;
            return (
              <Link key={q.id} to={`/student/question/${q.id}`} className="block group">
                <Card className="transition-all duration-200 hover:border-warning-400 hover:shadow-md border-slate-200">
                  <CardContent className="p-6">
                    <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold px-3 py-1 rounded-full bg-warning-100 text-warning-800 flex items-center gap-1">
                          <Star className="w-3 h-3 fill-warning-600 text-warning-600" />
                          وزاري {yr || ''} {rd ? `- ${ROUND_LABELS[rd] || rd}` : ''}
                        </span>
                        <span className="text-xs font-medium px-3 py-1 rounded-full bg-slate-100 text-slate-600">
                          {q.topic || 'عام'}
                        </span>
                        {q.defaultMarks && (
                          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-primary-50 text-primary-700">
                            {q.defaultMarks} درجة
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-slate-800 line-clamp-3 rtl font-medium">
                      <MathMarkdown content={q.questionText} className="prose-sm" />
                    </div>

                    <div className="flex items-center justify-end mt-4 text-primary-600 font-bold text-sm gap-2">
                      حل المسألة ومراجعة الجواب النموذجي <ArrowRight className="w-4 h-4" />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
