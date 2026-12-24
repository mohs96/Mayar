import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import {
  Loader2,
  TrendingUp,
  BarChart2,
  CheckCircle2,
  AlertTriangle,
  Award,
  Layers,
  Target,
} from 'lucide-react';
import { masteryService, ComprehensiveAcademicAnalysis } from '../../services/masteryService';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
} from 'recharts';

import { useTranslation } from '../../i18n';

export function StudentProgress() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const [analysis, setAnalysis] = useState<ComprehensiveAcademicAnalysis | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      if (!user?.uid) return;
      try {
        const res = await masteryService.getComprehensiveAcademicAnalysis(user.uid);
        setAnalysis(res);
      } catch (err) {
        console.error('Failed to load academic analysis', err);
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, [user]);

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  if (!analysis || (analysis.totalQuestionsAnswered === 0 && analysis.totalExamsTaken === 0)) {
    return (
      <div className="text-center py-20 max-w-lg mx-auto space-y-4">
        <BarChart2 className="w-16 h-16 text-slate-300 mx-auto" />
        <h2 className="text-xl font-bold text-slate-700">
          {isEn ? 'Not enough assessment data yet' : 'لا توجد بيانات تقييم كافية بعد'}
        </h2>
        <p className="text-slate-500">
          {isEn
            ? 'Complete an exam or practice questions from the question bank to automatically compute your strengths, weaknesses, and chapter mastery.'
            : 'قم بحل امتحان أو تدريبات من بنك الأسئلة ليتم حساب نقاط القوة والضعف وإتقان الفصول تلقائياً.'}
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link to="/student/exams">
            <Button>{isEn ? 'Go to Exams' : 'الذهاب للامتحانات'}</Button>
          </Link>
          <Link to="/student/questions">
            <Button variant="outline">{isEn ? 'Question Bank' : 'بنك الأسئلة'}</Button>
          </Link>
        </div>
      </div>
    );
  }

  const trendText =
    analysis.performanceTrend === 'improving'
      ? isEn
        ? 'Notable improvement 📈'
        : 'تحسن ملحوظ 📈'
      : analysis.performanceTrend === 'declining'
        ? isEn
          ? 'Needs attention ⚠️'
          : 'يحتاج انتباه ⚠️'
        : analysis.performanceTrend === 'stable'
          ? isEn
            ? 'Stable'
            : 'مستقر'
          : isEn
            ? 'Evaluating'
            : 'قيد التقييم';

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <TrendingUp className="w-8 h-8 text-primary-600" />
          <div>
            <h1 className="text-3xl font-bold font-cairo text-slate-900">
              {isEn ? 'Academic Analysis & Mastery' : 'التحليل الأكاديمي ومستوى الإتقان'}
            </h1>
            <p className="text-sm text-slate-500">
              {isEn
                ? 'Real analytics based on your exam results, logged mistakes, and topic mastery.'
                : 'تحليل حقيقي مبني على نتائج امتحاناتك، أخطائك الموثقة، وإتقانك للمواضيع.'}
            </p>
          </div>
        </div>
        <Link to="/student/study-plan">
          <Button>{isEn ? 'Update Smart Study Plan' : 'تحديث الخطة الدراسية الذكية'}</Button>
        </Link>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card><CardContent className="p-5">
          <Target className="w-6 h-6 text-primary-600 mb-2" />
          <p className="text-xs text-slate-500">{isEn ? 'Overall Topic Accuracy' : 'الدقة الإجمالية للموضوعات'}</p>
          <p className="text-2xl font-black text-slate-900">{analysis.overallSuccessRate}%</p>
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <Award className="w-6 h-6 text-emerald-600 mb-2" />
          <p className="text-xs text-slate-500">
            {isEn ? `Exam Average (${analysis.totalExamsTaken})` : `معدل الامتحانات (${analysis.totalExamsTaken})`}
          </p>
          <p className="text-2xl font-black text-slate-900">{analysis.averageExamScore}%</p>
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <AlertTriangle className="w-6 h-6 text-amber-600 mb-2" />
          <p className="text-xs text-slate-500">{isEn ? 'Unresolved Mistakes' : 'أخطاء غير محلولة'}</p>
          <p className="text-2xl font-black text-slate-900">{analysis.unresolvedMistakesCount}</p>
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <Layers className="w-6 h-6 text-indigo-600 mb-2" />
          <p className="text-xs text-slate-500">{isEn ? 'Performance Trend' : 'اتجاه الأداء'}</p>
          <p className="text-lg font-black text-slate-900 mt-1">{trendText}</p>
        </CardContent></Card>
      </div>

      {/* Strengths & Weaknesses */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="border-emerald-200 bg-emerald-50/20">
          <CardHeader>
            <CardTitle className="text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5" />{' '}
              {isEn ? `Strengths (${analysis.strengths.length})` : `نقاط القوة (${analysis.strengths.length})`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {analysis.strengths.length === 0 ? (
              <p className="text-sm text-slate-500">
                {isEn
                  ? 'Answer at least two questions on the same topic to accurately identify your strengths.'
                  : 'أجب عن سؤالين على الأقل في نفس الموضوع لتحديد نقاط قوتك بدقة.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {analysis.strengths.map(s => (
                  <div key={s.topic} className="flex items-center justify-between p-3 bg-white rounded-xl border border-emerald-200">
                    <div>
                      <p className="font-bold text-slate-800 text-sm">{s.topic}</p>
                      <p className="text-xs text-slate-500">
                        {isEn
                          ? `${s.correctCount} correct out of ${s.attemptCount} attempts`
                          : `${s.correctCount} صحيحة من ${s.attemptCount} محاولات`}
                      </p>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold text-sm">{s.accuracy}%</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-danger-200 bg-danger-50/20">
          <CardHeader>
            <CardTitle className="text-danger-800 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5" />{' '}
              {isEn
                ? `Weaknesses & Priorities (${analysis.weaknesses.length})`
                : `نقاط الضعف والأولويات (${analysis.weaknesses.length})`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {analysis.weaknesses.length === 0 ? (
              <p className="text-sm text-slate-500">
                {isEn ? 'No critical weaknesses detected right now.' : 'لا توجد نقاط ضعف حرجة مرصودة حالياً.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {analysis.weaknesses.map(w => (
                  <div key={w.topic} className="flex items-center justify-between p-3 bg-white rounded-xl border border-danger-200">
                    <div>
                      <p className="font-bold text-slate-800 text-sm">{w.topic}</p>
                      <p className="text-xs text-slate-500">
                        {isEn
                          ? `${w.wrongCount} wrong out of ${w.attemptCount} attempts`
                          : `${w.wrongCount} أخطاء من ${w.attemptCount} محاولات`}
                      </p>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-danger-100 text-danger-800 font-bold text-sm">{w.accuracy}%</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Charts: Timeline + Chapter Accuracy */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{isEn ? 'Exam Progress Timeline' : 'مسار التقدم الزمني في الامتحانات'}</CardTitle>
          </CardHeader>
          <CardContent>
            {analysis.examTimeline.length > 0 ? (
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={analysis.examTimeline.map((e, i) => ({ name: `${i + 1}. ${e.examTitle.slice(0, 12)}`, score: e.percentage }))}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} />
                    <Tooltip />
                    <Line type="monotone" dataKey="score" name={isEn ? 'Score %' : 'النسبة %'} stroke="#4f46e5" strokeWidth={3} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-center text-slate-500 py-10">
                {isEn ? 'No completed exams yet.' : 'لا توجد امتحانات منجزة بعد.'}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{isEn ? 'Mastery Rate by Chapter' : 'نسبة الإتقان حسب الفصل الدراسي'}</CardTitle>
          </CardHeader>
          <CardContent>
            {analysis.chapterStats.length > 0 ? (
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analysis.chapterStats}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="chapterTitle" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} />
                    <Tooltip />
                    <Bar dataKey="accuracy" name={isEn ? 'Mastery %' : 'نسبة الإتقان %'} fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-center text-slate-500 py-10">
                {isEn ? 'Not enough chapter data yet.' : 'لا توجد بيانات فصول كافية.'}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recurring Mistake Categories */}
      {analysis.mistakeBreakdown.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{isEn ? 'Recurring Mistake Breakdown' : 'تصنيف الأخطاء المتكررة'}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {analysis.mistakeBreakdown.map(m => (
              <div key={m.category} className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <p className="font-bold text-slate-800 text-sm">{m.category}</p>
                <p className="text-xl font-black text-danger-600 mt-1">
                  {isEn ? `${m.count} mistakes` : `${m.count} خطأ`}
                </p>
                <p className="text-xs text-slate-500">
                  {isEn ? `${m.resolvedCount} resolved` : `تم حل ${m.resolvedCount} منها`}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
