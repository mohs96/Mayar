import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  ScatterChart,
  Scatter,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  BarChart3,
  Sparkles,
  Loader2,
  Plus,
  Trash2,
  BookmarkCheck,
  Download,
  GitBranch,
  LineChart as LineChartIcon,
  PieChart as PieChartIcon,
  Table2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { EquationGraphPlotter } from '../../components/textbook/EquationGraphPlotter';
import { ConceptDiagramCanvas } from '../../components/charts/ConceptDiagramCanvas';
import {
  aiLearningService,
  type ChartDiagramResult,
} from '../../services/aiLearningService';
import { useTranslation } from '../../i18n';

const STORAGE_KEY = 'miyar_free_charts_studio_saved_v1';
const PALETTE = ['#2563EB', '#059669', '#D97706', '#7C3AED', '#DC2626', '#0284C7'];

interface SavedChartEntry {
  id: string;
  savedAt: string;
  data: ChartDiagramResult;
}

export function StudentChartsStudio() {
  const { language } = useTranslation();
  const isEn = language === 'en';
  const dateLocale = isEn ? 'en-US' : 'ar-IQ';

  const STUDIO_TEMPLATES: Array<{
    title: string;
    mode: 'auto' | 'math_function' | 'statistical' | 'flowchart' | 'mindmap';
    prompt: string;
  }> = useMemo(
    () =>
      isEn
        ? [
            {
              title: 'Intersecting trig functions',
              mode: 'math_function',
              prompt: 'Plot y = sin(x) and y = 0.5*cos(2*x) over [-2*pi, 2*pi] and highlight intersection points',
            },
            {
              title: 'Statistical score comparison',
              mode: 'statistical',
              prompt: 'Create a bar chart comparing student scores vs class average across the 5 math chapters: Complex Numbers (92 vs 78), Conic Sections (88 vs 74), Differentiation (95 vs 71), Integration (85 vs 69), Differential Equations (90 vs 75)',
            },
            {
              title: 'Flowchart: curve sketching steps',
              mode: 'flowchart',
              prompt: 'Create a flowchart showing curve sketching steps in calculus: Domain -> Intercepts -> Symmetry -> Asymptotes -> Local Extrema -> Inflection & Concavity',
            },
            {
              title: 'Mindmap: conic sections',
              mode: 'mindmap',
              prompt: 'Design a mindmap for conic sections (Parabola, Ellipse, Hyperbola) with focus, directrix, and eccentricity formulas',
            },
          ]
        : [
            {
              title: 'رسم دوال مثلثية ومتقاطعة',
              mode: 'math_function',
              prompt: 'ارسم الدالتين y = sin(x) و y = 0.5*cos(2*x) في الفترة من -2*pi إلى 2*pi مع بيان نقاط التقاطع',
            },
            {
              title: 'مقارنة إحصائية للدرجات',
              mode: 'statistical',
              prompt: 'أنشئ رسماً بيانياً عمودياً يقارن بين درجات الطالب ومعدل الصف في الفصول الخمسة للرياضيات: الأعداد المركبة (92 و 78)، القطوع (88 و 74)، التفاضل (95 و 71)، التكامل (85 و 69)، المعادلات التفاضلية (90 و 75)',
            },
            {
              title: 'مخطط انسيابي: خطوات رسم الدالة',
              mode: 'flowchart',
              prompt: 'ارسم مخططاً انسيابياً (Flowchart) يوضح خطوات رسم الدوال في التفاضل: أوسع مجال -> نقاط التقاطع -> التناظر -> المحاذيات -> النهايات العظمى والصغرى -> الانقلاب والتقعر',
            },
            {
              title: 'خريطة ذهنية: القطوع المخروطية',
              mode: 'mindmap',
              prompt: 'صمم خريطة ذهنية للقطوع المخروطية (القطع المكافئ، القطع الناقص، القطع الزائد) مع قوانين البؤرة والدليل والاختلاف المركزي لكل نوع',
            },
          ],
    [isEn]
  );

  const [promptInput, setPromptInput] = useState('');
  const [preferredMode, setPreferredMode] = useState<'auto' | 'math_function' | 'statistical' | 'flowchart' | 'mindmap'>('auto');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ChartDiagramResult | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Saved gallery in localStorage
  const [savedItems, setSavedItems] = useState<SavedChartEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const rechartsWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedItems.slice(0, 20)));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [savedItems]);

  const handleGenerate = async (customPrompt?: string, customMode?: typeof preferredMode) => {
    const p = (customPrompt ?? promptInput).trim();
    const m = customMode ?? preferredMode;
    if (!p) {
      setErrorMsg(
        isEn
          ? 'Please describe the chart, equation, or diagram you want to generate.'
          : 'يرجى كتابة وصف الرسم البياني أو المعادلة أو المخطط المطلوب.'
      );
      return;
    }

    setIsGenerating(true);
    setErrorMsg(null);

    try {
      const generated = await aiLearningService.generateChartOrDiagram({
        prompt: p,
        preferredMode: m,
      });
      setResult(generated);
    } catch (err: any) {
      setErrorMsg(err?.message || (isEn ? 'Failed to generate chart right now.' : 'تعذر إنشاء الرسم البياني حالياً.'));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveToLibrary = () => {
    if (!result) return;
    const entry: SavedChartEntry = {
      id: `chart_${Date.now()}`,
      savedAt: new Date().toLocaleDateString(dateLocale),
      data: result,
    };
    setSavedItems((prev) => [entry, ...prev].slice(0, 20));
    setSavedNotice(isEn ? 'Chart saved to your local library' : 'تم حفظ الرسم في مكتبتك المحلية');
    setTimeout(() => setSavedNotice(null), 2600);
  };

  const handleDeleteSaved = (id: string) => {
    setSavedItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleStatCellChange = (rowIdx: number, field: 'name' | 'val1' | 'val2' | 'val3', value: string) => {
    if (!result?.statisticalSpec) return;
    const updatedRows = result.statisticalSpec.rows.map((row, idx) => {
      if (idx !== rowIdx) return row;
      if (field === 'name') return { ...row, name: value };
      const num = Number(value);
      return { ...row, [field]: Number.isFinite(num) ? num : 0 };
    });
    setResult({
      ...result,
      statisticalSpec: {
        ...result.statisticalSpec,
        rows: updatedRows,
      },
    });
  };

  const handleAddStatRow = () => {
    if (!result?.statisticalSpec) return;
    setResult({
      ...result,
      statisticalSpec: {
        ...result.statisticalSpec,
        rows: [
          ...result.statisticalSpec.rows,
          { name: `${isEn ? 'Item' : 'عنصر'} ${result.statisticalSpec.rows.length + 1}`, val1: 50 },
        ],
      },
    });
  };

  const handleRemoveStatRow = (rowIdx: number) => {
    if (!result?.statisticalSpec || result.statisticalSpec.rows.length <= 1) return;
    setResult({
      ...result,
      statisticalSpec: {
        ...result.statisticalSpec,
        rows: result.statisticalSpec.rows.filter((_, idx) => idx !== rowIdx),
      },
    });
  };

  const handleDownloadStatisticalSvg = () => {
    const svg = rechartsWrapperRef.current?.querySelector('svg');
    if (!svg) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svg);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(result?.title || 'chart').replace(/\s+/g, '_')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isStatistical = Boolean(
    result &&
      ['bar', 'line', 'area', 'pie', 'scatter', 'radar'].includes(result.chartCategory) &&
      result.statisticalSpec
  );
  const isMathPlot = Boolean(result && result.chartCategory === 'math_function' && result.mathSpec);
  const isDiagram = Boolean(
    result && ['flowchart', 'mindmap'].includes(result.chartCategory) && result.diagramSpec
  );

  const statSeries = useMemo(() => {
    if (!result?.statisticalSpec) return [];
    return result.statisticalSpec.series.length > 0
      ? result.statisticalSpec.series
      : [{ key: 'val1', label: isEn ? 'Value' : 'القيمة', color: '#2563EB' }];
  }, [result?.statisticalSpec, isEn]);

  return (
    <div className="space-y-6 font-cairo pb-10 min-w-0">
      {/* Studio Header */}
      <header className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center shrink-0">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div className="min-w-0 space-y-1">
            <h1 className="text-lg sm:text-xl font-black text-slate-900">
              {isEn ? 'AI Charts & Diagrams Studio' : 'استوديو الرسوم البيانية والمخططات بالذكاء الاصطناعي'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 font-tajawal">
              {isEn
                ? 'A complete free tool to plot math functions, statistical charts, flowcharts, and mindmaps — editable and exportable instantly.'
                : 'أداة مجانية متكاملة لرسم الدوال الرياضية، المخططات الإحصائية، المخططات الانسيابية، والخرائط الذهنية وتعديلها وتصديرها فوراً.'}
            </p>
          </div>
        </div>

        {result && (
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={handleSaveToLibrary}
              className="min-h-[42px] px-4 rounded-xl border-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5"
            >
              <BookmarkCheck className="w-4 h-4 text-emerald-600" />
              <span>{isEn ? 'Save to Library' : 'حفظ في مكتبتي'}</span>
            </Button>
          </div>
        )}
      </header>

      {savedNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-xs font-bold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Generator Input Console */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-600 me-1">{isEn ? 'Chart Type:' : 'نوع المخطط:'}</span>
          {[
            { id: 'auto', label: isEn ? 'Auto (Smart)' : 'تلقائي (ذكي)', icon: Sparkles },
            { id: 'math_function', label: isEn ? 'Math Function' : 'منحنى / دالة رياضية', icon: LineChartIcon },
            { id: 'statistical', label: isEn ? 'Statistical / Data' : 'رسم إحصائي / بيانات', icon: BarChart3 },
            { id: 'flowchart', label: isEn ? 'Flowchart' : 'مخطط انسيابي', icon: GitBranch },
            { id: 'mindmap', label: isEn ? 'Mindmap' : 'خريطة ذهنية', icon: PieChartIcon },
          ].map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setPreferredMode(mode.id as any)}
              className={cn(
                'min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors',
                preferredMode === mode.id
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              )}
            >
              <mode.icon className="w-3.5 h-3.5" />
              <span>{mode.label}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col lg:flex-row gap-3">
          <textarea
            rows={2}
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder={
              isEn
                ? 'Describe your chart, diagram, or numeric data... e.g., compare scores across 4 months, draw a mindmap of integration types, or plot y = x^2 - 4'
                : 'صف الرسم البياني أو المخطط أو أدخل البيانات الرقمية... مثال: ارسم مخططاً يقارن أرباح أو درجات 4 أشهر، أو ارسم خريطة ذهنية لأنواع التكامل، أو ارسم y = x^2 - 4'
            }
            className="flex-1 min-h-[54px] px-4 py-3 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 resize-y"
          />
          <Button
            type="button"
            disabled={isGenerating}
            onClick={() => handleGenerate()}
            className="min-h-[48px] lg:self-stretch px-6 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-xl flex items-center justify-center gap-2 shrink-0"
          >
            {isGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>{isEn ? 'Generate with AI' : 'إنشاء الرسم بالذكاء الاصطناعي'}</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <span className="text-[11px] font-bold text-slate-500">{isEn ? 'Quick Templates:' : 'قوالب جاهزة:'}</span>
          {STUDIO_TEMPLATES.map((tpl) => (
            <button
              key={tpl.title}
              type="button"
              disabled={isGenerating}
              onClick={() => {
                setPromptInput(tpl.prompt);
                setPreferredMode(tpl.mode);
                handleGenerate(tpl.prompt, tpl.mode);
              }}
              className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-[11px] font-semibold text-slate-700 transition-colors"
            >
              {tpl.title}
            </button>
          ))}
        </div>
      </section>

      {/* Loading / Error */}
      {isGenerating && (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 className="w-9 h-9 text-blue-600 animate-spin" />
          <p className="text-sm font-bold text-slate-800">
            {isEn ? 'Designing and generating your interactive chart...' : 'جاري تصميم وتوليد الرسم البياني والمخطط التفاعلي...'}
          </p>
        </div>
      )}

      {errorMsg && !isGenerating && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-3 text-rose-900 text-xs sm:text-sm font-semibold">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Output Workspace */}
      {result && !isGenerating && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Visualization Canvas Stage (8 cols) */}
          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base sm:text-lg font-black text-slate-900">{result.title}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">{result.subtitle}</p>
                </div>

                {/* Instant Chart Type Switcher for Statistical Charts */}
                {isStatistical && (
                  <div className="flex flex-wrap items-center gap-1">
                    {[
                      { id: 'bar', label: isEn ? 'Bar' : 'أعمدة' },
                      { id: 'line', label: isEn ? 'Line' : 'خطي' },
                      { id: 'area', label: isEn ? 'Area' : 'مساحي' },
                      { id: 'pie', label: isEn ? 'Pie' : 'دائري' },
                      { id: 'radar', label: isEn ? 'Radar' : 'رادار' },
                      { id: 'scatter', label: isEn ? 'Scatter' : 'نقطي' },
                    ].map((ct) => (
                      <button
                        key={ct.id}
                        type="button"
                        onClick={() => setResult({ ...result, chartCategory: ct.id })}
                        className={cn(
                          'min-h-[34px] px-2.5 rounded-lg border text-[11px] font-bold transition-colors',
                          result.chartCategory === ct.id
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        )}
                      >
                        {ct.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={handleDownloadStatisticalSvg}
                      className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-blue-700 text-[11px] font-bold flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>SVG</span>
                    </button>
                  </div>
                )}
              </div>

              {/* 1. Math Plotter */}
              {isMathPlot && result.mathSpec && (
                <EquationGraphPlotter
                  title={result.title}
                  xMin={result.mathSpec.xMin}
                  xMax={result.mathSpec.xMax}
                  yMin={result.mathSpec.yMin}
                  yMax={result.mathSpec.yMax}
                  xLabel={result.mathSpec.xLabel}
                  yLabel={result.mathSpec.yLabel}
                  curves={result.mathSpec.curves}
                  keyPoints={result.mathSpec.keyPoints}
                  height={400}
                />
              )}

              {/* 2. Conceptual Flowchart / Mindmap */}
              {isDiagram && result.diagramSpec && (
                <ConceptDiagramCanvas
                  title={result.title}
                  chartCategory={result.chartCategory}
                  direction={result.diagramSpec.direction}
                  nodes={result.diagramSpec.nodes}
                  edges={result.diagramSpec.edges}
                />
              )}

              {/* 3. Statistical Charts (Recharts) */}
              {isStatistical && result.statisticalSpec && (
                <div
                  ref={rechartsWrapperRef}
                  className="w-full h-[360px] rounded-xl border border-slate-200 bg-slate-50/40 p-3"
                  dir="ltr"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    {result.chartCategory === 'bar' ? (
                      <BarChart data={result.statisticalSpec.rows}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Legend />
                        {statSeries.map((s, idx) => (
                          <Bar
                            key={s.key}
                            dataKey={s.key}
                            name={s.label}
                            fill={s.color || PALETTE[idx % PALETTE.length]}
                            radius={[6, 6, 0, 0]}
                          />
                        ))}
                      </BarChart>
                    ) : result.chartCategory === 'line' ? (
                      <LineChart data={result.statisticalSpec.rows}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Legend />
                        {statSeries.map((s, idx) => (
                          <Line
                            key={s.key}
                            type="monotone"
                            dataKey={s.key}
                            name={s.label}
                            stroke={s.color || PALETTE[idx % PALETTE.length]}
                            strokeWidth={2.5}
                            dot={{ r: 4 }}
                          />
                        ))}
                      </LineChart>
                    ) : result.chartCategory === 'area' ? (
                      <AreaChart data={result.statisticalSpec.rows}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Legend />
                        {statSeries.map((s, idx) => (
                          <Area
                            key={s.key}
                            type="monotone"
                            dataKey={s.key}
                            name={s.label}
                            stroke={s.color || PALETTE[idx % PALETTE.length]}
                            fill={s.color || PALETTE[idx % PALETTE.length]}
                            fillOpacity={0.18}
                            strokeWidth={2}
                          />
                        ))}
                      </AreaChart>
                    ) : result.chartCategory === 'pie' ? (
                      <PieChart>
                        <Tooltip />
                        <Legend />
                        <Pie
                          data={result.statisticalSpec.rows}
                          dataKey={statSeries[0]?.key || 'val1'}
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={115}
                          label
                        >
                          {result.statisticalSpec.rows.map((_, idx) => (
                            <Cell key={idx} fill={PALETTE[idx % PALETTE.length]} />
                          ))}
                        </Pie>
                      </PieChart>
                    ) : result.chartCategory === 'radar' ? (
                      <RadarChart data={result.statisticalSpec.rows}>
                        <PolarGrid />
                        <PolarAngleAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <PolarRadiusAxis />
                        <Tooltip />
                        <Legend />
                        {statSeries.map((s, idx) => (
                          <Radar
                            key={s.key}
                            name={s.label}
                            dataKey={s.key}
                            stroke={s.color || PALETTE[idx % PALETTE.length]}
                            fill={s.color || PALETTE[idx % PALETTE.length]}
                            fillOpacity={0.22}
                          />
                        ))}
                      </RadarChart>
                    ) : (
                      <ScatterChart>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis
                          type="number"
                          dataKey="xNumeric"
                          name={result.statisticalSpec.xLabel || 'X'}
                        />
                        <YAxis
                          type="number"
                          dataKey="val1"
                          name={result.statisticalSpec.yLabel || 'Y'}
                        />
                        <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                        <Scatter
                          name={statSeries[0]?.label || (isEn ? 'Data' : 'البيانات')}
                          data={result.statisticalSpec.rows.map((r, i) => ({
                            ...r,
                            xNumeric: r.xNumeric ?? i + 1,
                          }))}
                          fill={statSeries[0]?.color || '#2563EB'}
                        />
                      </ScatterChart>
                    )}
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Live Editable Data Table for Statistical Charts */}
            {isStatistical && result.statisticalSpec && (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-black text-slate-800">
                    <Table2 className="w-4 h-4 text-blue-600" />
                    <span>{isEn ? 'Edit chart data live (instant update)' : 'تعديل بيانات الرسم مباشرة (تحديث فوري)'}</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleAddStatRow}
                    className="min-h-[34px] text-xs font-bold border-slate-200 gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Add Row' : 'إضافة صف'}</span>
                  </Button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 px-2">{isEn ? 'Label / Category' : 'التسمية / الفئة'}</th>
                        {statSeries.map((s) => (
                          <th key={s.key} className="py-2 px-2">
                            {s.label}
                          </th>
                        ))}
                        <th className="py-2 px-2 w-10">{isEn ? 'Del' : 'حذف'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.statisticalSpec.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          <td className="py-1.5 px-1">
                            <input
                              type="text"
                              value={row.name}
                              onChange={(e) => handleStatCellChange(rIdx, 'name', e.target.value)}
                              className="w-full min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold"
                            />
                          </td>
                          {statSeries.map((s) => (
                            <td key={s.key} className="py-1.5 px-1">
                              <input
                                type="number"
                                value={Number((row as any)[s.key] ?? 0)}
                                onChange={(e) =>
                                  handleStatCellChange(rIdx, s.key as any, e.target.value)
                                }
                                className="w-full min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono tabular-nums"
                              />
                            </td>
                          ))}
                          <td className="py-1.5 px-1 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveStatRow(rIdx)}
                              aria-label={isEn ? 'Delete row' : 'حذف الصف'}
                              className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Right Insights & Explanation Panel (4 cols) */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-black text-slate-900">
                {isEn ? 'Scientific Analysis & Explanation' : 'التحليل والشرح العلمي'}
              </h3>
              <div className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                <MathMarkdown content={result.explanationMarkdown} />
              </div>
            </div>

            {result.insights && result.insights.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-2.5">
                <h3 className="text-sm font-black text-slate-900">
                  {isEn ? 'Key Takeaways' : 'استنتاجات وملاحظات سريعة'}
                </h3>
                <ul className="space-y-2 text-xs text-slate-700 leading-relaxed">
                  {result.insights.map((ins, i) => (
                    <li
                      key={i}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2"
                    >
                      <span className="font-mono font-bold text-blue-600 shrink-0">
                        {i + 1}.
                      </span>
                      <MathMarkdown content={ins} inline />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Saved Local Library */}
      {savedItems.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-black text-slate-900">
            {isEn
              ? `Saved Charts & Diagrams (${savedItems.length})`
              : `الرسوم والمخططات المحفوظة (${savedItems.length})`}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {savedItems.map((entry) => (
              <div
                key={entry.id}
                className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-start justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => setResult(entry.data)}
                  className="text-start flex-1 min-w-0 space-y-1"
                >
                  <div className="text-xs font-black text-slate-900 truncate">
                    {entry.data.title}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {entry.data.chartCategory} · {entry.savedAt}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSaved(entry.id)}
                  aria-label={isEn ? 'Remove from saved' : 'حذف من المحفوظات'}
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
