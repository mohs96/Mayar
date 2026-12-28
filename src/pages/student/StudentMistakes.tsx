import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { mistakeService } from '../../services/mistakeService';
import { StudentMistakeRecord, MistakeCategory } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { useTranslation } from '../../i18n';
import { 
  Loader2, 
  BookOpen, 
  CheckCircle, 
  AlertTriangle, 
  RotateCcw, 
  Sparkles, 
  Filter, 
  Check, 
  ChevronRight,
  TrendingUp,
  Brain
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { MistakeJournalPanel } from '../../components/student/MistakeJournalPanel';

export function StudentMistakes() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const [mistakes, setMistakes] = useState<StudentMistakeRecord[]>([]);
  const [stats, setStats] = useState<{
    totalMistakes: number;
    unresolvedMistakes: number;
    resolvedMistakes: number;
    categoryCounts: Record<MistakeCategory, number>;
    mostCommonCategory: MistakeCategory | null;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<'all' | 'unresolved' | 'resolved'>('unresolved');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSource, setSelectedSource] = useState<'all' | 'TEACHER_VERIFIED' | 'AI_SUGGESTED'>('all');

  const loadData = async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const [allMistakes, s] = await Promise.all([
        mistakeService.getStudentMistakes(user.uid),
        mistakeService.getMistakeStats(user.uid)
      ]);
      setMistakes(allMistakes);
      setStats(s);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user]);

  const handleResolve = async (questionId: string) => {
    if (!user) return;
    await mistakeService.resolveMistake(user.uid, questionId);
    await loadData();
  };

  const getCategoryLabel = (cat: string) => {
    switch (cat) {
      case 'Sign': return isEn ? 'Sign error (+/-)' : 'خطأ إشارة سالب/موجب';
      case 'Formula': return isEn ? 'Formula error' : 'خطأ في صيغة القانون';
      case 'Calculation': return isEn ? 'Calculation error' : 'خطأ حسابي';
      case 'Algebra': return isEn ? 'Algebraic error' : 'خطأ في التحليل الجبري';
      case 'Method selection': return isEn ? 'Wrong method' : 'اختيار طريقة غير مناسبة';
      case 'Misreading': return isEn ? 'Misread problem' : 'قراءة غير دقيقة للسؤال';
      default: return isEn ? 'Conceptual error' : 'خطأ مفاهيمي';
    }
  };

  const getCategoryColor = (cat: string) => {
    switch (cat) {
      case 'Sign': return 'bg-amber-100 text-amber-800 border-amber-300';
      case 'Formula': return 'bg-purple-100 text-purple-800 border-purple-300';
      case 'Calculation': return 'bg-blue-100 text-blue-800 border-blue-300';
      case 'Algebra': return 'bg-emerald-100 text-emerald-800 border-emerald-300';
      case 'Misreading': return 'bg-rose-100 text-rose-800 border-rose-300';
      default: return 'bg-red-100 text-red-800 border-red-300';
    }
  };

  const filteredMistakes = mistakes.filter(m => {
    if (activeFilter === 'unresolved' && m.resolved) return false;
    if (activeFilter === 'resolved' && !m.resolved) return false;
    if (selectedCategory !== 'all' && m.mistakeCategory !== selectedCategory) return false;
    if (selectedSource === 'TEACHER_VERIFIED' && (m.source !== 'TEACHER_VERIFIED' && !m.teacherVerified)) return false;
    if (selectedSource === 'AI_SUGGESTED' && (m.source === 'TEACHER_VERIFIED' || m.teacherVerified)) return false;
    return true;
  });

  return (
    <div className="space-y-8 max-w-5xl mx-auto pb-20">
      {/* Live Spaced-Repetition Mistake Journal (Study OS Step 2) */}
      <MistakeJournalPanel />

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl md:text-3xl font-black font-cairo text-slate-900 flex items-center gap-2.5 sm:gap-3">
            <BookOpen className="w-7 h-7 sm:w-8 sm:h-8 text-danger-600 shrink-0" />
            <span>{isEn ? 'Smart Mistake Log' : 'دفتر أخطائي الذكي'}</span>
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1">
            {isEn
              ? 'Every missed question is logged here automatically with AI diagnosis and guidance.'
              : 'هنا يتم تسجيل كل سؤال أخطأت فيه تلقائياً مع تحليل المعلم الذكي لسبب الخطأ وطريقة تفاديه.'}
          </p>
        </div>

        <Link to="/student/adaptive-practice" className="w-full md:w-auto">
          <Button className="w-full md:w-auto min-h-[44px] gap-2 bg-gradient-to-r from-primary-600 to-indigo-600">
            <Sparkles className="w-4 h-4 shrink-0" />
            {isEn ? 'Start adaptive practice' : 'بدء تدريب تكيفي لعلاج الأخطاء'}
          </Button>
        </Link>
      </div>

      {/* Analytics Summary */}
      {stats && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="border-slate-200">
            <CardContent className="p-5">
              <div className="text-xs font-bold text-slate-500 mb-1">{isEn ? 'Total logged mistakes' : 'إجمالي الأخطاء المسجلة'}</div>
              <div className="text-2xl font-black text-slate-900">{stats.totalMistakes}</div>
              <p className="text-[11px] text-slate-400 mt-1">{isEn ? 'Since joining Miyar' : 'منذ بدء استخدام المنصة'}</p>
            </CardContent>
          </Card>

          <Card className="border-amber-200 bg-amber-50/20">
            <CardContent className="p-5">
              <div className="text-xs font-bold text-amber-700 mb-1">{isEn ? 'Needs review' : 'أخطاء قيد المعالجة'}</div>
              <div className="text-2xl font-black text-amber-900">{stats.unresolvedMistakes}</div>
              <p className="text-[11px] text-amber-600 mt-1">{isEn ? 'Pending retry' : 'تحتاج إلى إعادة حل'}</p>
            </CardContent>
          </Card>

          <Card className="border-emerald-200 bg-emerald-50/20">
            <CardContent className="p-5">
              <div className="text-xs font-bold text-emerald-700 mb-1">{isEn ? 'Resolved' : 'أخطاء تم تداركها بنجاح'}</div>
              <div className="text-2xl font-black text-emerald-900">{stats.resolvedMistakes}</div>
              <p className="text-[11px] text-emerald-600 mt-1">{isEn ? 'Solved correctly' : 'تم حلها بالشكل الصحيح'}</p>
            </CardContent>
          </Card>

          <Card className="border-indigo-200 bg-indigo-50/20">
            <CardContent className="p-5">
              <div className="text-xs font-bold text-indigo-700 mb-1">{isEn ? 'Most common type' : 'نوع الخطأ الأكثر تكراراً'}</div>
              <div className="text-sm font-bold text-indigo-950 mt-1">
                {stats.mostCommonCategory ? getCategoryLabel(stats.mostCommonCategory) : (isEn ? 'Not enough data' : 'لا توجد أخطاء كافية')}
              </div>
              <p className="text-[11px] text-indigo-600 mt-1">{isEn ? 'Based on AI diagnosis' : 'بناءً على تشخيص الذكاء الاصطناعي'}</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button 
            variant={activeFilter === 'unresolved' ? 'primary' : 'outline'} 
            size="sm"
            onClick={() => setActiveFilter('unresolved')}
            className="text-xs min-h-[40px]"
          >
            {isEn ? 'Needs review' : 'تحتاج مراجعة'} ({stats?.unresolvedMistakes || 0})
          </Button>
          <Button 
            variant={activeFilter === 'resolved' ? 'primary' : 'outline'} 
            size="sm"
            onClick={() => setActiveFilter('resolved')}
            className="text-xs min-h-[40px]"
          >
            {isEn ? 'Resolved' : 'تم حلها'} ({stats?.resolvedMistakes || 0})
          </Button>
          <Button 
            variant={activeFilter === 'all' ? 'primary' : 'outline'} 
            size="sm"
            onClick={() => setActiveFilter('all')}
            className="text-xs min-h-[40px]"
          >
            {isEn ? 'All' : 'الكل'} ({stats?.totalMistakes || 0})
          </Button>
        </div>

        {/* Category & Source Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex items-center gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 flex items-center gap-1 shrink-0">
              <Filter className="w-3 h-3" /> {isEn ? 'Source:' : 'المصدر:'}
            </span>
            <select 
              value={selectedSource} 
              onChange={(e) => setSelectedSource(e.target.value as any)}
              className="flex-1 sm:flex-none min-h-[44px] h-11 text-base sm:text-xs border border-slate-200 rounded-xl px-2.5 py-1.5 bg-white focus:outline-none focus:border-primary-500"
            >
              <option value="all">{isEn ? 'All sources' : 'جميع المصادر'}</option>
              <option value="TEACHER_VERIFIED">{isEn ? 'Teacher verified' : 'معتمد من الأستاذ (مؤكد)'}</option>
              <option value="AI_SUGGESTED">{isEn ? 'AI suggested' : 'مقترح آلياً (استشاري)'}</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 flex items-center gap-1 shrink-0">
              <Filter className="w-3 h-3" /> {isEn ? 'Type:' : 'التصنيف:'}
            </span>
            <select 
              value={selectedCategory} 
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="flex-1 sm:flex-none min-h-[44px] h-11 text-base sm:text-xs border border-slate-200 rounded-xl px-2.5 py-1.5 bg-white focus:outline-none focus:border-primary-500"
            >
              <option value="all">{isEn ? 'All types' : 'جميع التصنيفات'}</option>
              <option value="Conceptual">{isEn ? 'Conceptual' : 'مفاهيمي'}</option>
              <option value="Sign">{isEn ? 'Sign (+/-)' : 'إشارة (+/-)'}</option>
              <option value="Formula">{isEn ? 'Formula' : 'قانون'}</option>
              <option value="Calculation">{isEn ? 'Calculation' : 'حسابي'}</option>
              <option value="Algebra">{isEn ? 'Algebra' : 'جبري'}</option>
              <option value="Method selection">{isEn ? 'Method selection' : 'اختيار طريقة'}</option>
              <option value="Misreading">{isEn ? 'Misreading' : 'قراءة السؤال'}</option>
            </select>
          </div>
        </div>
      </div>

      {/* List of Mistakes */}
      {isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
        </div>
      ) : filteredMistakes.length === 0 ? (
        <Card className="border-dashed border-2 border-slate-200">
          <CardContent className="py-16 text-center space-y-3">
            <CheckCircle className="w-12 h-12 mx-auto text-emerald-500" />
            <h3 className="font-bold text-slate-800 text-lg">{isEn ? 'Your mistake log is clear!' : 'دفتر الأخطاء نظيف ومُعالج!'}</h3>
            <p className="text-slate-500 text-sm max-w-md mx-auto">
              {isEn
                ? 'No mistakes recorded in this filter. Keep practicing to stay sharp.'
                : 'لا توجد أخطاء مسجلة في هذا القسم. استمر في التدريب لحفظ مستواك المتقدم.'}
            </p>
            <Link to="/student/questions">
              <Button size="sm" className="mt-2">{isEn ? 'Open Question Bank' : 'الانتقال لبنك الأسئلة'}</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredMistakes.map((record) => (
            <Card key={record.id} className={cn("border transition-shadow", record.resolved ? "border-slate-200 bg-slate-50/50" : "border-rose-200 bg-white")}>
              <CardContent className="p-6 space-y-4">
                {/* Header of Item */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={cn("text-xs font-bold px-2.5 py-0.5 rounded-full border", getCategoryColor(record.mistakeCategory))}>
                      {getCategoryLabel(record.mistakeCategory)}
                    </span>
                    {record.source === 'TEACHER_VERIFIED' || record.teacherVerified ? (
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-600" />
                        {isEn ? 'Teacher verified' : 'معتمد من الأستاذ'} {record.verifiedByName ? `(${record.verifiedByName})` : ''}
                      </span>
                    ) : (
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200 flex items-center gap-1">
                        <Brain className="w-3 h-3 text-blue-600" />
                        {isEn ? 'AI suggested' : 'مقترح آلياً (استشاري)'}
                      </span>
                    )}
                    <span className="text-xs text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
                      {isEn ? 'Topic:' : 'الموضوع:'} {record.topic}
                    </span>
                    <span className="text-xs text-slate-400">
                      {isEn ? 'Attempts:' : 'محاولات:'} {record.attemptCount}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {record.resolved ? (
                      <span className="text-xs text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full font-bold flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> {isEn ? 'Resolved' : 'تم المعالجة'}
                      </span>
                    ) : (
                      <span className="text-xs text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full font-bold flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" /> {isEn ? 'Needs review' : 'قيد المراجعة'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Problem Statement */}
                <div className="prose prose-sm max-w-none text-slate-800">
                  <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                    {record.questionText}
                  </ReactMarkdown>
                </div>

                {/* Answers Comparison */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 bg-rose-50 border border-rose-100 rounded-lg text-rose-900">
                    <strong className="block font-bold mb-1">{isEn ? 'Your answer:' : 'إجابتك التي وقعت فيها:'}</strong>
                    <span>{Array.isArray(record.userAnswer) ? record.userAnswer.join(', ') : record.userAnswer}</span>
                  </div>
                  <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-lg text-emerald-900">
                    <strong className="block font-bold mb-1">{isEn ? 'Correct answer:' : 'الإجابة الصحيحة المعتمدة:'}</strong>
                    <span>{Array.isArray(record.correctAnswer) ? record.correctAnswer.join(', ') : record.correctAnswer}</span>
                  </div>
                </div>

                {/* Teacher Feedback if Verified */}
                {record.teacherFeedback && (
                  <div className="p-3.5 bg-emerald-50 rounded-xl border border-emerald-200 text-xs space-y-1">
                    <strong className="block font-bold text-emerald-900">
                      {isEn ? 'Verified teacher feedback' : 'ملاحظات وتوجيهات الأستاذ المعتمدة'} {record.verifiedByName ? `(${record.verifiedByName})` : ''}:
                    </strong>
                    <p className="text-emerald-950 leading-relaxed">{record.teacherFeedback}</p>
                  </div>
                )}

                {/* AI Diagnosis */}
                <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1.5">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Brain className="w-4 h-4 text-primary-600" /> {isEn ? 'AI diagnosis:' : 'تشخيص المعلم الذكي:'}
                  </div>
                  <p className="text-slate-700 leading-relaxed">{record.diagnosis}</p>
                  {record.remediation && (
                    <p className="text-primary-800 pt-1 font-medium">
                      💡 <strong>{isEn ? 'Prevention tip:' : 'نصيحة لمنع التكرار:'}</strong> {record.remediation}
                    </p>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <Link to={`/student/question/${record.questionId}`} className="w-full sm:w-auto">
                    <Button size="sm" variant="outline" className="w-full sm:w-auto min-h-[40px] text-xs gap-1.5">
                      <RotateCcw className="w-3.5 h-3.5" /> {isEn ? 'Retry question' : 'إعادة حل المسألة الآن'}
                    </Button>
                  </Link>

                  {!record.resolved && (
                    <Button 
                      size="sm" 
                      variant="outline" 
                      onClick={() => handleResolve(record.questionId)}
                      className="w-full sm:w-auto min-h-[40px] text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                    >
                      {isEn ? 'Mark as resolved' : 'تحديد كـ "تمت المعالجة"'}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
