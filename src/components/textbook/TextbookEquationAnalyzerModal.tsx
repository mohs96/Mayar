import React, { useEffect, useState } from 'react';
import {
  X,
  Sparkles,
  LineChart,
  ScanText,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Compass,
  CheckCircle2,
  ArrowUpRight,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, cn } from '../ui/Button';
import { MathMarkdown } from '../ui/MathMarkdown';
import { EquationGraphPlotter } from './EquationGraphPlotter';
import {
  aiLearningService,
  type EquationAnalysisResult,
  type AnalyzedEquationItem,
} from '../../services/aiLearningService';

interface TextbookEquationAnalyzerModalProps {
  isOpen: boolean;
  onClose: () => void;
  textbookTitle: string;
  chapterTitle?: string;
  pageNumber: number;
  printedPageNumber?: number;
  pageText?: string;
  selectedText?: string;
  capturePageSnapshot?: () => string | null;
}

const CURRICULUM_PRESETS = [
  {
    label: 'رسم الدوال بالـمشتقات (تكعيبية)',
    equation: 'f(x) = x^3 - 3*x + 2',
  },
  {
    label: 'دالة نسبية وخطوط التقارب',
    equation: 'f(x) = (x^2 - 1)/(x + 2)',
  },
  {
    label: 'القطع الناقص وبؤرتاه',
    equation: 'x^2/25 + y^2/9 = 1',
  },
  {
    label: 'المساحة المحددة بالتكامل',
    equation: 'احسب المساحة تحت المنحني y = x^2 + 1 والمحصورة بين x = -1 و x = 2',
  },
  {
    label: 'جذور أرجاند (ديموافر)',
    equation: 'مثل جذور العدد المركب z^3 = 8i على شكل أرجاند',
  },
];

export function TextbookEquationAnalyzerModal({
  isOpen,
  onClose,
  textbookTitle,
  chapterTitle,
  pageNumber,
  printedPageNumber,
  pageText,
  selectedText,
  capturePageSnapshot,
}: TextbookEquationAnalyzerModalProps) {
  const [equationInput, setEquationInput] = useState('');
  const [includePageContext, setIncludePageContext] = useState(true);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<EquationAnalysisResult | null>(null);
  const [selectedEqIdx, setSelectedEqIdx] = useState(0);

  useEffect(() => {
    if (isOpen && selectedText && selectedText.trim()) {
      setEquationInput(selectedText.trim());
    }
  }, [isOpen, selectedText]);

  if (!isOpen) return null;

  const runAnalysis = async (mode: 'custom' | 'scan_page', overrideEq?: string) => {
    setIsAnalyzing(true);
    setErrorMsg(null);

    try {
      const targetEquation = (overrideEq ?? equationInput).trim();
      let snapshotDataUrl: string | undefined;

      if (mode === 'scan_page' && capturePageSnapshot) {
        const snap = capturePageSnapshot();
        if (snap) snapshotDataUrl = snap;
      }

      if (mode === 'custom' && !targetEquation && !pageText && !snapshotDataUrl) {
        setErrorMsg('يرجى كتابة معادلة أو اختيار "تحليل معادلات الصفحة الحالية".');
        setIsAnalyzing(false);
        return;
      }

      const result = await aiLearningService.analyzeAndPlotTextbookEquation({
        equation:
          mode === 'scan_page'
            ? targetEquation || 'استخرج أهم المعادلات والدوال الرياضية المعقدة في هذه الصفحة وارسمها واشرح حلها خطوة بخطوة'
            : targetEquation,
        pageText: mode === 'scan_page' || includePageContext ? pageText : undefined,
        pageNumber: printedPageNumber || pageNumber,
        textbookTitle,
        chapterTitle,
        imageBase64: snapshotDataUrl,
        mimeType: 'image/png',
      });

      setAnalysisResult(result);
      setSelectedEqIdx(0);
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر تحليل المعادلة حالياً.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const activeEq: AnalyzedEquationItem | undefined =
    analysisResult?.equations?.[selectedEqIdx] || analysisResult?.equations?.[0];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 font-cairo"
      role="dialog"
      aria-modal="true"
      aria-labelledby="equation-analyzer-title"
    >
      <div className="bg-slate-50 border border-slate-200 w-full max-w-6xl h-[94dvh] sm:h-[90vh] sm:rounded-3xl rounded-t-3xl shadow-2xl flex flex-col overflow-hidden text-right rtl">
        {/* Header */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <LineChart className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="equation-analyzer-title"
                className="text-sm sm:text-base font-black text-slate-900 truncate"
              >
                محلل وراسم المعادلات المعقدة بالذكاء الاصطناعي
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                {textbookTitle} · صفحة {printedPageNumber || pageNumber}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/student/charts-studio"
              onClick={onClose}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 transition-colors"
            >
              <span>استوديو الرسوم المجاني</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق محلل المعادلات"
              className="w-11 h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-6 space-y-5">
          {/* Input & Scan Controls Card */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col lg:flex-row gap-3">
              <div className="flex-1 space-y-2">
                <label
                  htmlFor="equation-analyzer-input"
                  className="text-xs font-bold text-slate-700 block"
                >
                  اكتب معادلة أو دالة أو مسألة من الكتاب (أو اضغط "تحليل صفحة الكتاب الحالية" بالأسفل):
                </label>
                <input
                  id="equation-analyzer-input"
                  type="text"
                  dir="auto"
                  value={equationInput}
                  onChange={(e) => setEquationInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isAnalyzing) {
                      runAnalysis('custom');
                    }
                  }}
                  placeholder="مثال: f(x) = x^3 - 3x^2 + 4  أو  x^2/16 + y^2/9 = 1  أو  z^4 = -16"
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-mono"
                />
              </div>

              <div className="flex flex-col sm:flex-row lg:items-end gap-2 shrink-0">
                <Button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => runAnalysis('custom')}
                  className="min-h-[46px] px-5 bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold rounded-xl flex items-center justify-center gap-2"
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>تحليل ورسم المعادلة</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  disabled={isAnalyzing}
                  onClick={() => runAnalysis('scan_page')}
                  className="min-h-[46px] px-4 border-slate-300 text-slate-800 hover:bg-slate-100 text-xs sm:text-sm font-bold rounded-xl flex items-center justify-center gap-2"
                >
                  <ScanText className="w-4 h-4 text-blue-600" />
                  <span>استخراج من هذه الصفحة</span>
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500 ml-1">أمثلة سريعة:</span>
                {CURRICULUM_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => {
                      setEquationInput(preset.equation);
                      runAnalysis('custom', preset.equation);
                    }}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-[11px] font-semibold text-slate-700 transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includePageContext}
                  onChange={(e) => setIncludePageContext(e.target.checked)}
                  className="w-4 h-4 accent-blue-600 rounded"
                />
                <span>ربط التحليل بسياق صفحة {printedPageNumber || pageNumber}</span>
              </label>
            </div>
          </section>

          {/* Loading State */}
          {isAnalyzing && (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-9 h-9 text-blue-600 animate-spin" />
              <p className="text-sm font-bold text-slate-800">
                جاري تحليل المعادلة بالذكاء الاصطناعي وبناء الرسم البياني والخطوات التفصيلية...
              </p>
              <p className="text-xs text-slate-500 font-tajawal">
                يتم فحص المجال ونقاط التقاطع والنهايات والمحاذيات وصياغة البرهان الرياضي بـ LaTeX
              </p>
            </div>
          )}

          {/* Error State */}
          {errorMsg && !isAnalyzing && (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-3 text-rose-900">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm font-semibold">{errorMsg}</div>
            </div>
          )}

          {/* Empty Intro State */}
          {!analysisResult && !isAnalyzing && !errorMsg && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-3">
              <Compass className="w-10 h-10 text-blue-600 mx-auto" />
              <h3 className="text-base font-black text-slate-900">
                حوّل أي معادلة في الكتاب إلى رسم تفاعلي وشرح خطوة بخطوة
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 max-w-xl mx-auto font-tajawal leading-relaxed">
                اضغط على <strong>استخراج من هذه الصفحة</strong> لتحليل معادلات صفحة الكتاب المفتوحة تلقائياً، أو اكتب أي معادلة (تفاضل، تكامل، قطوع مخروطية، أعداد مركبة) لرسمها بدقة وفهم خطواتها.
              </p>
            </div>
          )}

          {/* Analysis Result Two-Zone Workspace */}
          {analysisResult && !isAnalyzing && (
            <div className="space-y-4">
              {/* Summary + Equation Tabs when multiple equations detected */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="text-xs sm:text-sm text-slate-800 font-medium leading-relaxed">
                  <MathMarkdown content={analysisResult.summaryArabic} />
                </div>

                {analysisResult.equations.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <span className="text-xs font-bold text-slate-500">المعادلات المستخرجة:</span>
                    {analysisResult.equations.map((eq, idx) => (
                      <button
                        key={`${eq.title}-${idx}`}
                        type="button"
                        onClick={() => setSelectedEqIdx(idx)}
                        className={cn(
                          'min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors',
                          selectedEqIdx === idx
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        )}
                      >
                        {idx + 1}. {eq.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {activeEq && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* Left / Interactive Graph Stage (7 cols on lg) */}
                  <div className="lg:col-span-7 space-y-4">
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm sm:text-base font-black text-slate-900">
                          {activeEq.title}
                        </h3>
                        <span className="text-[11px] font-mono text-slate-500">
                          {activeEq.plotType}
                        </span>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 overflow-x-auto text-center">
                        <MathMarkdown content={activeEq.latex} mathOnlyDisplay />
                      </div>

                      <EquationGraphPlotter
                        title={activeEq.title}
                        plotType={activeEq.plotType}
                        xMin={activeEq.xMin}
                        xMax={activeEq.xMax}
                        yMin={activeEq.yMin}
                        yMax={activeEq.yMax}
                        xLabel={activeEq.xLabel}
                        yLabel={activeEq.yLabel}
                        curves={activeEq.curves}
                        keyPoints={activeEq.keyPoints}
                        asymptotes={activeEq.asymptotes}
                        complexNumbers={activeEq.complexNumbers}
                        integralShade={activeEq.integralShade}
                        height={380}
                      />
                    </div>

                    {/* Key Points Coordinate Table */}
                    {activeEq.keyPoints && activeEq.keyPoints.length > 0 && (
                      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
                        <h4 className="text-xs font-black text-slate-800">
                          النقاط الحرجة والمميزة على الرسم
                        </h4>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs text-right border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 text-slate-500">
                                <th className="py-2 font-bold">الوصف</th>
                                <th className="py-2 font-bold">النوع</th>
                                <th className="py-2 font-bold text-left" dir="ltr">
                                  (x, y)
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {activeEq.keyPoints.map((kp, kIdx) => (
                                <tr key={kIdx}>
                                  <td className="py-2 font-semibold text-slate-900">{kp.label}</td>
                                  <td className="py-2 text-slate-500">{kp.kind}</td>
                                  <td className="py-2 text-left font-mono tabular-nums text-blue-700 font-bold" dir="ltr">
                                    ({Number(kp.x).toFixed(2)}, {Number(kp.y).toFixed(2)})
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right / Detailed Step-by-Step Explanation Deck (5 cols on lg) */}
                  <div className="lg:col-span-5 space-y-4">
                    {/* Properties */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
                      <div>
                        <h4 className="font-black text-slate-900 mb-1">المجال والمدى:</h4>
                        <MathMarkdown content={activeEq.domainAndRange} className="text-xs text-slate-700" />
                      </div>
                      <div className="pt-2.5 border-t border-slate-100">
                        <h4 className="font-black text-slate-900 mb-1">السلوك والتناظر والخصائص:</h4>
                        <MathMarkdown content={activeEq.symmetryAndBehavior} className="text-xs text-slate-700" />
                      </div>
                    </div>

                    {/* Step-by-step Derivation */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <h4 className="text-sm font-black text-slate-900">
                          خطوات الحل والرسم بالتفصيل ({activeEq.steps?.length || 0})
                        </h4>
                      </div>

                      <div className="space-y-3">
                        {(activeEq.steps || []).map((st, sIdx) => (
                          <div
                            key={sIdx}
                            className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                          >
                            <div className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-lg bg-blue-600 text-white text-xs font-mono font-bold flex items-center justify-center shrink-0">
                                {st.stepNumber || sIdx + 1}
                              </span>
                              <h5 className="text-xs sm:text-sm font-bold text-slate-900">
                                {st.title}
                              </h5>
                            </div>
                            <div className="text-xs text-slate-700 leading-relaxed">
                              <MathMarkdown content={st.explanation} />
                            </div>
                            {st.formulaLatex && (
                              <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 overflow-x-auto text-center">
                                <MathMarkdown content={st.formulaLatex} mathOnlyDisplay />
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Exam Trap Warning */}
                    {activeEq.commonMistakeWarning && (
                      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-1.5">
                        <div className="flex items-center gap-2 text-amber-900 font-black text-xs">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>تنبيه وزاري مهم:</span>
                        </div>
                        <div className="text-xs text-amber-950 leading-relaxed">
                          <MathMarkdown content={activeEq.commonMistakeWarning} />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
