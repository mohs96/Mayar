import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Button } from '../ui/Button';
import { Calculator, Copy, Check, PlusCircle, Delete } from 'lucide-react';

interface MathEquationEditorProps {
  onInsertLatex: (latexSnippet: string) => void;
  onUseForStepCheck?: (latexSnippet: string) => void;
}

const SYMBOL_GROUPS = [
  {
    label: 'جبر وكسور',
    items: [
      { label: 'كسر', tex: '\\frac{a}{b}' },
      { label: 'جذر', tex: '\\sqrt{x}' },
      { label: 'جذر نوني', tex: '\\sqrt[n]{x}' },
      { label: 'أس', tex: 'x^{2}' },
      { label: 'مطلق', tex: '|x|' },
      { label: '±', tex: '\\pm ' },
      { label: '≠', tex: '\\neq ' },
      { label: '≤', tex: '\\le ' },
      { label: '≥', tex: '\\ge ' },
    ],
  },
  {
    label: 'التفاضل والتكامل والمركبة',
    items: [
      { label: 'تكامل غير محدد', tex: '\\int f(x)\\,dx' },
      { label: 'تكامل محدد', tex: '\\int_{a}^{b} f(x)\\,dx' },
      { label: 'مشتقة', tex: '\\frac{dy}{dx}' },
      { label: 'غاية', tex: '\\lim_{x \\to a}' },
      { label: '∑ مجموع', tex: '\\sum_{i=1}^{n}' },
      { label: '∞', tex: '\\infty' },
      { label: 'π', tex: '\\pi' },
      { label: 'θ', tex: '\\theta' },
      { label: 'عدد مركب i', tex: 'a + bi' },
      { label: 'صيغة قطبية', tex: 'r(\\cos\\theta + i\\sin\\theta)' },
    ],
  },
  {
    label: 'الدوال والفيزياء والكيمياء',
    items: [
      { label: 'sin', tex: '\\sin(\\theta)' },
      { label: 'cos', tex: '\\cos(\\theta)' },
      { label: 'tan', tex: '\\tan(\\theta)' },
      { label: 'ln', tex: '\\ln(x)' },
      { label: 'e^x', tex: 'e^{x}' },
      { label: 'سهم تفاعل →', tex: '\\rightarrow ' },
      { label: 'اتزان ⇌', tex: '\\rightleftharpoons ' },
      { label: 'Δ', tex: '\\Delta ' },
      { label: 'Ω أوم', tex: '\\Omega' },
    ],
  },
];

export function MathEquationEditor({ onInsertLatex, onUseForStepCheck }: MathEquationEditorProps) {
  const [latex, setLatex] = useState('\\int_{0}^{2} (3x^{2} + 1)\\,dx');
  const [activeGroup, setActiveGroup] = useState(0);
  const [copied, setCopied] = useState(false);

  const appendToken = (tex: string) => {
    setLatex((prev) => (prev ? `${prev} ${tex}` : tex));
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(`$${latex}$`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center">
            <Calculator className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 font-cairo">محرر المعادلات العلمية (LaTeX)</h3>
            <p className="text-[11px] text-slate-500">ركّب معادلتك الرياضية أو الكيميائية مع معاينة فورية</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {SYMBOL_GROUPS.map((g, idx) => (
            <button
              key={g.label}
              type="button"
              onClick={() => setActiveGroup(idx)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                activeGroup === idx
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* Keypad */}
      <div className="flex flex-wrap gap-1.5">
        {SYMBOL_GROUPS[activeGroup].items.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => appendToken(item.tex)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-300 text-xs font-medium text-slate-800 transition-colors"
            title={item.tex}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Raw LaTeX Input */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-[11px] font-bold text-slate-600">صيغة المعادلة (LaTeX):</label>
          <button
            type="button"
            onClick={() => setLatex('')}
            className="text-[11px] text-slate-500 hover:text-rose-600 flex items-center gap-1"
          >
            <Delete className="w-3.5 h-3.5" /> مسح
          </button>
        </div>
        <textarea
          dir="ltr"
          rows={2}
          value={latex}
          onChange={(e) => setLatex(e.target.value)}
          placeholder="مثال: x^2 + y^2 = 25"
          className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-xs text-slate-900 focus:border-primary-500 focus:bg-white focus:outline-none"
        />
      </div>

      {/* Live KaTeX Preview */}
      <div className="rounded-lg border border-indigo-100 bg-indigo-50/40 p-3 min-h-[60px] flex items-center justify-center overflow-x-auto" dir="ltr">
        {latex.trim() ? (
          <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
            {`$$${latex}$$`}
          </ReactMarkdown>
        ) : (
          <span className="text-xs text-slate-400" dir="rtl">ستظهر المعاينة الحية للمعادلة هنا</span>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleCopy}
          disabled={!latex.trim()}
          className="gap-1.5 text-xs"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'تم النسخ' : 'نسخ LaTeX'}
        </Button>

        <div className="flex items-center gap-2">
          {onUseForStepCheck && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!latex.trim()}
              onClick={() => onUseForStepCheck(latex)}
              className="text-xs"
            >
              إرسال لفحص الخطوة
            </Button>
          )}
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!latex.trim()}
            onClick={() => onInsertLatex(`$${latex}$`)}
            className="gap-1.5 text-xs"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            إدراج في المحادثة
          </Button>
        </div>
      </div>
    </div>
  );
}
