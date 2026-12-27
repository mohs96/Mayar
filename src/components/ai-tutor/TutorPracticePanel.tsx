import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { aiTutorService, EducationalContextPayload } from '../../services/aiTutorService';
import { Button } from '../ui/Button';
import {
  CheckCircle2,
  XCircle,
  Sparkles,
  ShieldCheck,
  Target,
  AlertTriangle,
  ScanSearch,
  RefreshCw,
} from 'lucide-react';

interface TutorPracticePanelProps {
  context: EducationalContextPayload;
  initialMode?: 'practice' | 'step_check';
  onMasteryUpdated?: () => void;
  prefilledStepCheck?: string;
}

export function TutorPracticePanel({
  context,
  initialMode = 'practice',
  onMasteryUpdated,
  prefilledStepCheck = '',
}: TutorPracticePanelProps) {
  const [subTab, setSubTab] = useState<'practice' | 'step_check'>(initialMode);

  // Practice generator state
  const [sourceMode, setSourceMode] = useState<'ai_practice' | 'ministerial_verified'>('ai_practice');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [isGenerating, setIsGenerating] = useState(false);
  const [questions, setQuestions] = useState<any[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, any>>({});
  const [practiceError, setPracticeError] = useState<string | null>(null);

  // Step checker state
  const [problemText, setProblemText] = useState('');
  const [studentSteps, setStudentSteps] = useState(prefilledStepCheck);
  const [isCheckingStep, setIsCheckingStep] = useState(false);
  const [stepResult, setStepResult] = useState<any>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  React.useEffect(() => {
    if (prefilledStepCheck) {
      setStudentSteps(prefilledStepCheck);
      setSubTab('step_check');
    }
  }, [prefilledStepCheck]);

  const handleGenerate = async () => {
    setIsGenerating(true);
    setNotice(null);
    setPracticeError(null);
    setQuestions([]);
    setSelectedAnswers({});
    setResults({});
    try {
      const res = await aiTutorService.generatePractice({
        context,
        difficulty,
        sourceMode,
      });
      if (!res.found || !res.questions?.length) {
        setNotice(res.notice || 'لا توجد أسئلة مطابقة حالياً.');
      } else {
        setQuestions(res.questions);
      }
    } catch (err: any) {
      setPracticeError(err.message || 'تعذر توليد التدريب حالياً.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSubmitAnswer = async (q: any) => {
    const answer = selectedAnswers[q.id];
    if (!answer) return;
    setSubmittingId(q.id);
    setPracticeError(null);
    try {
      const res = await aiTutorService.submitPractice(q, answer);
      setResults((prev) => ({ ...prev, [q.id]: res }));
      onMasteryUpdated?.();
    } catch (err: any) {
      setPracticeError(err.message || 'تعذر تصحيح الإجابة.');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleCheckStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!problemText.trim() && !studentSteps.trim()) return;
    setIsCheckingStep(true);
    setStepError(null);
    setStepResult(null);
    try {
      const res = await aiTutorService.checkStep({
        problemText,
        studentSteps,
        context,
      });
      setStepResult(res);
      if (res.isCorrect === false) {
        onMasteryUpdated?.();
      }
    } catch (err: any) {
      setStepError(err.message || 'تعذر فحص خطوات الحل.');
    } finally {
      setIsCheckingStep(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
      {/* Sub-tabs */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('practice')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1.5 ${
              subTab === 'practice' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Target className="w-3.5 h-3.5 text-primary-600" />
            تدريب ووزاريات الدرس
          </button>
          <button
            type="button"
            onClick={() => setSubTab('step_check')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1.5 ${
              subTab === 'step_check' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ScanSearch className="w-3.5 h-3.5 text-indigo-600" />
            فاحص خطوات الحل
          </button>
        </div>
      </div>

      {/* Mode 1: Practice & Verified Ministerial Questions */}
      {subTab === 'practice' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-1">مصدر الأسئلة</label>
              <select
                aria-label="مصدر الأسئلة"
                value={sourceMode}
                onChange={(e) => setSourceMode(e.target.value as any)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-800"
              >
                <option value="ai_practice">سؤال تدريبي ذكي (حسب سياق الدرس)</option>
                <option value="ministerial_verified">أسئلة وزارية موثقة (من قاعدة البيانات)</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-1">مستوى الصعوبة</label>
              <select
                aria-label="مستوى الصعوبة"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as any)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-800"
              >
                <option value="easy">أساسي (تمهيدي)</option>
                <option value="medium">متوسط (منهجي)</option>
                <option value="hard">متقدم (فخاخ وزارية)</option>
              </select>
            </div>
            <div className="flex items-end">
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={isGenerating}
                onClick={handleGenerate}
                className="w-full gap-1.5 text-xs h-9"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {sourceMode === 'ministerial_verified' ? 'جلب الوزاريات الموثقة' : 'توليد سؤال تدريبي'}
              </Button>
            </div>
          </div>

          {practiceError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {practiceError}
            </div>
          )}

          {notice && (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {questions.map((q) => {
            const submitted = results[q.id];
            return (
              <div key={q.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold ${
                      q.isMinisterial
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                    }`}
                  >
                    {q.isMinisterial ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5" />
                        سؤال وزاري موثق {q.ministerialYear ? `(${q.ministerialYear})` : ''}
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        سؤال تدريبي مولّد بالذكاء الاصطناعي
                      </>
                    )}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500">{q.topic}</span>
                </div>

                <div className="prose prose-sm max-w-none text-slate-900 font-medium rtl">
                  <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                    {q.questionText}
                  </ReactMarkdown>
                </div>

                {Array.isArray(q.options) && q.options.length > 0 ? (
                  <div className="space-y-1.5">
                    {q.options.map((opt: string, idx: number) => (
                      <button
                        key={idx}
                        type="button"
                        disabled={Boolean(submitted)}
                        onClick={() => setSelectedAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                        className={`w-full text-right p-2.5 rounded-lg border text-xs transition-colors ${
                          selectedAnswers[q.id] === opt
                            ? 'bg-primary-50 border-primary-400 text-primary-900 font-bold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                          {opt}
                        </ReactMarkdown>
                      </button>
                    ))}
                  </div>
                ) : (
                  <textarea
                    rows={3}
                    disabled={Boolean(submitted)}
                    value={selectedAnswers[q.id] || ''}
                    onChange={(e) => setSelectedAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="اكتب إجابتك أو خطوات الحل هنا..."
                    className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs"
                  />
                )}

                {!submitted ? (
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      isLoading={submittingId === q.id}
                      disabled={!selectedAnswers[q.id]}
                      onClick={() => handleSubmitAnswer(q)}
                      className="text-xs"
                    >
                      تحقق من الإجابة وسجّل التقدم
                    </Button>
                  </div>
                ) : (
                  <div
                    className={`p-3.5 rounded-lg border space-y-2 text-xs ${
                      submitted.isCorrect
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                        : 'bg-rose-50 border-rose-200 text-rose-950'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold">
                      <span className="flex items-center gap-1.5">
                        {submitted.isCorrect ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-600" />
                        )}
                        {submitted.isCorrect ? 'إجابة صحيحة! أحسنت' : `إجابة غير موفقة — الإجابة الصحيحة: ${submitted.correctAnswer}`}
                      </span>
                      {submitted.updatedMastery && (
                        <span className="text-[11px] bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-700 tabular-nums">
                          إتقان الموضوع: {submitted.updatedMastery.accuracy}%
                        </span>
                      )}
                    </div>

                    {submitted.explanation && (
                      <div className="prose prose-xs max-w-none rtl">
                        <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                          {submitted.explanation}
                        </ReactMarkdown>
                      </div>
                    )}

                    {submitted.diagnosis?.diagnosis && (
                      <div className="p-2.5 rounded-md bg-white/80 border border-rose-200 text-rose-900">
                        <strong>تشخيص الخطأ ({submitted.diagnosis.mistakeCategory}):</strong>{' '}
                        {submitted.diagnosis.diagnosis}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Mode 2: Step-level Mistake Checker */}
      {subTab === 'step_check' && (
        <form onSubmit={handleCheckStep} className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">نص المسألة</label>
            <input
              type="text"
              value={problemText}
              onChange={(e) => setProblemText(e.target.value)}
              placeholder="مثال: أوجد قيمة x و y الحقيقيتين إذا كان (x + yi)(2 - i) = 5"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-primary-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              خطوات حلك (اكتب كل خطوة في سطر)
            </label>
            <textarea
              rows={4}
              value={studentSteps}
              onChange={(e) => setStudentSteps(e.target.value)}
              placeholder={'الخطوة 1: 2x - xi + 2yi + y = 5\nالخطوة 2: 2x - y = 5 ...'}
              className="w-full rounded-lg border border-slate-200 p-3 text-xs text-slate-900 focus:border-primary-500 focus:outline-none"
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit" size="sm" variant="primary" isLoading={isCheckingStep} className="gap-1.5 text-xs">
              <ScanSearch className="w-3.5 h-3.5" />
              افحص خطواتي خطوة بخطوة
            </Button>
          </div>

          {stepError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">{stepError}</div>
          )}

          {stepResult && (
            <div
              className={`p-4 rounded-xl border space-y-2.5 text-xs ${
                stepResult.needsClearerImage
                  ? 'bg-slate-50 border-slate-300 text-slate-900'
                  : stepResult.isCorrect
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-200 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between font-bold">
                <span className="flex items-center gap-1.5">
                  {stepResult.needsClearerImage ? (
                    <AlertTriangle className="w-4 h-4 text-slate-600" />
                  ) : stepResult.isCorrect ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                  )}
                  {stepResult.needsClearerImage
                    ? 'تعذر قراءة الصورة أو الخطوات بوضوح'
                    : stepResult.isCorrect
                    ? 'جميع خطواتك صحيحة ومنطقية!'
                    : `تم اكتشاف خطأ في الخطوة رقم ${stepResult.errorStepNumber || '؟'} (${stepResult.mistakeCategory})`}
                </span>
                {!stepResult.needsClearerImage && stepResult.recordedMistakeId && (
                  <span className="text-[10px] bg-white px-2 py-0.5 rounded border border-amber-200 text-amber-800">
                    تم حفظه في سجل أخطائك للمراجعة
                  </span>
                )}
              </div>

              <p className="leading-relaxed">{stepResult.legibilityMessage || stepResult.diagnosis}</p>

              {!stepResult.needsClearerImage && stepResult.correctionStep && (
                <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                  <span className="font-bold text-slate-700 block mb-1">التصحيح المنهجي:</span>
                  <div className="prose prose-xs max-w-none rtl">
                    <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                      {stepResult.correctionStep}
                    </ReactMarkdown>
                  </div>
                </div>
              )}

              {!stepResult.needsClearerImage && stepResult.hintForNextStep && (
                <p className="text-primary-800 font-medium">
                  <strong>الخطوة التالية المقترحة:</strong> {stepResult.hintForNextStep}
                </p>
              )}
            </div>
          )}
        </form>
      )}
    </div>
  );
}
