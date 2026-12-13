import React, { useMemo, useState, useEffect } from 'react';
import { GraphSpec } from '../../services/aiTutorService';
import { LineChart, RefreshCw, AlertCircle } from 'lucide-react';

/**
 * Safe recursive-descent mathematical expression evaluator (ZERO eval / new Function).
 * Supports +, -, *, /, ^, parentheses, unary minus, implicit multiplication (2x, 3(x+1)),
 * constants (pi, e), and functions (sin, cos, tan, sqrt, abs, ln, log, exp).
 */
type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = expr.replace(/\s+/g, '');
  while (i < s.length) {
    const ch = s[i];
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < s.length && /[0-9.]/.test(s[i])) {
        numStr += s[i++];
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) throw new Error('Invalid number');
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z]/.test(s[i])) {
        id += s[i++];
      }
      tokens.push({ type: 'ident', value: id.toLowerCase() });
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unsupported character: ${ch}`);
  }

  // Insert implicit multiplication tokens where needed: e.g. 2x -> 2*x, x(x+1) -> x*(x+1), )x -> )*x
  const withImplicit: Token[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const curr = tokens[k];
    const prev = withImplicit[withImplicit.length - 1];
    if (prev) {
      const prevIsVal =
        prev.type === 'num' ||
        (prev.type === 'paren' && prev.value === ')') ||
        (prev.type === 'ident' && !['sin', 'cos', 'tan', 'sqrt', 'abs', 'ln', 'log', 'exp'].includes(prev.value));
      const currStartsVal =
        curr.type === 'ident' || curr.type === 'num' || (curr.type === 'paren' && curr.value === '(');
      if (prevIsVal && currStartsVal) {
        withImplicit.push({ type: 'op', value: '*' });
      }
    }
    withImplicit.push(curr);
  }
  return withImplicit;
}

function evaluateSafeExpression(expr: string, xVal: number): number | null {
  try {
    const tokens = tokenize(expr);
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    function parseExpr(): number {
      let left = parseTerm();
      while (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
        const op = (consume() as { type: 'op'; value: string }).value;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }

    function parseTerm(): number {
      let left = parsePower();
      while (peek()?.type === 'op' && (peek()!.value === '*' || peek()!.value === '/')) {
        const op = (consume() as { type: 'op'; value: string }).value;
        const right = parsePower();
        left = op === '*' ? left * right : left / right;
      }
      return left;
    }

    function parsePower(): number {
      let base = parseUnary();
      if (peek()?.type === 'op' && peek()!.value === '^') {
        consume();
        const exp = parsePower();
        base = Math.pow(base, exp);
      }
      return base;
    }

    function parseUnary(): number {
      if (peek()?.type === 'op' && peek()!.value === '-') {
        consume();
        return -parseUnary();
      }
      if (peek()?.type === 'op' && peek()!.value === '+') {
        consume();
        return parseUnary();
      }
      return parsePrimary();
    }

    function parsePrimary(): number {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end');
      if (tok.type === 'num') {
        consume();
        return tok.value;
      }
      if (tok.type === 'paren' && tok.value === '(') {
        consume();
        const val = parseExpr();
        if (peek()?.type !== 'paren' || peek()!.value !== ')') throw new Error('Missing )');
        consume();
        return val;
      }
      if (tok.type === 'ident') {
        consume();
        if (tok.value === 'x') return xVal;
        if (tok.value === 'pi') return Math.PI;
        if (tok.value === 'e') return Math.E;
        if (peek()?.type === 'paren' && peek()!.value === '(') {
          consume();
          const arg = parseExpr();
          if (peek()?.type !== 'paren' || peek()!.value !== ')') throw new Error('Missing )');
          consume();
          switch (tok.value) {
            case 'sin':
              return Math.sin(arg);
            case 'cos':
              return Math.cos(arg);
            case 'tan':
              return Math.tan(arg);
            case 'sqrt':
              return Math.sqrt(arg);
            case 'abs':
              return Math.abs(arg);
            case 'ln':
              return Math.log(arg);
            case 'log':
              return Math.log10(arg);
            case 'exp':
              return Math.exp(arg);
            default:
              throw new Error(`Unknown function: ${tok.value}`);
          }
        }
        throw new Error(`Unknown identifier: ${tok.value}`);
      }
      throw new Error('Syntax error');
    }

    const result = parseExpr();
    if (pos < tokens.length || !Number.isFinite(result)) return null;
    return result;
  } catch {
    return null;
  }
}

interface FunctionGrapherProps {
  spec?: GraphSpec | null;
}

const PRESETS: Array<{ label: string; expr: string; secondary?: string; xMin: number; xMax: number }> = [
  { label: 'قطع مكافئ x^2 - 4', expr: 'x^2 - 4', xMin: -5, xMax: 5 },
  { label: 'دالة جيبية sin(x)', expr: 'sin(x)', secondary: 'cos(x)', xMin: -6.28, xMax: 6.28 },
  { label: 'دالة نسبية 1/x', expr: '1/x', xMin: -5, xMax: 5 },
  { label: 'جذر تربيعي sqrt(x)', expr: 'sqrt(x)', xMin: 0, xMax: 10 },
];

export function FunctionGrapher({ spec }: FunctionGrapherProps) {
  const [expression, setExpression] = useState(spec?.expression || 'x^2 - 4');
  const [secondaryExpr, setSecondaryExpr] = useState(spec?.secondaryExpression || '');
  const [xMin, setXMin] = useState<number>(spec?.xMin ?? -6);
  const [xMax, setXMax] = useState<number>(spec?.xMax ?? 6);
  const [title, setTitle] = useState(spec?.title || 'المستوى الإحداثي ورسم الدوال');

  useEffect(() => {
    if (spec?.expression) {
      setExpression(spec.expression);
      setSecondaryExpr(spec.secondaryExpression || '');
      setXMin(Number.isFinite(spec.xMin) ? spec.xMin : -6);
      setXMax(Number.isFinite(spec.xMax) ? spec.xMax : 6);
      setTitle(spec.title || `تمثيل الدالة ${spec.expression}`);
    }
  }, [spec]);

  const width = 560;
  const height = 320;
  const pad = 28;

  const { path1, path2, yMin, yMax, parseError } = useMemo(() => {
    const safeMin = Math.min(xMin, xMax - 0.5);
    const safeMax = Math.max(xMax, safeMin + 1);
    const samples = 220;
    const pts1: Array<{ x: number; y: number | null }> = [];
    const pts2: Array<{ x: number; y: number | null }> = [];
    const validYs: number[] = [];

    for (let i = 0; i <= samples; i++) {
      const x = safeMin + ((safeMax - safeMin) * i) / samples;
      const y1 = evaluateSafeExpression(expression, x);
      pts1.push({ x, y: y1 !== null && Math.abs(y1) < 1000 ? y1 : null });
      if (y1 !== null && Math.abs(y1) < 50) validYs.push(y1);

      if (secondaryExpr.trim()) {
        const y2 = evaluateSafeExpression(secondaryExpr, x);
        pts2.push({ x, y: y2 !== null && Math.abs(y2) < 1000 ? y2 : null });
        if (y2 !== null && Math.abs(y2) < 50) validYs.push(y2);
      }
    }

    if (spec?.points) {
      spec.points.forEach((p) => {
        if (Number.isFinite(p.y)) validYs.push(p.y);
      });
    }

    const rawMinY = validYs.length > 0 ? Math.min(-2, ...validYs) : -6;
    const rawMaxY = validYs.length > 0 ? Math.max(2, ...validYs) : 6;
    const spanY = Math.max(2, rawMaxY - rawMinY);
    const computedYMin = rawMinY - spanY * 0.1;
    const computedYMax = rawMaxY + spanY * 0.1;

    const toSvgX = (x: number) => pad + ((x - safeMin) / (safeMax - safeMin)) * (width - pad * 2);
    const toSvgY = (y: number) => height - pad - ((y - computedYMin) / (computedYMax - computedYMin)) * (height - pad * 2);

    const buildPath = (pts: Array<{ x: number; y: number | null }>) => {
      let d = '';
      let penDown = false;
      let prevSvgY = 0;
      for (const pt of pts) {
        if (pt.y === null) {
          penDown = false;
          continue;
        }
        const sx = toSvgX(pt.x);
        const sy = toSvgY(pt.y);
        if (!penDown || Math.abs(sy - prevSvgY) > height * 0.65) {
          d += `M ${sx.toFixed(1)} ${sy.toFixed(1)} `;
          penDown = true;
        } else {
          d += `L ${sx.toFixed(1)} ${sy.toFixed(1)} `;
        }
        prevSvgY = sy;
      }
      return d.trim();
    };

    return {
      path1: buildPath(pts1),
      path2: secondaryExpr.trim() ? buildPath(pts2) : '',
      yMin: computedYMin,
      yMax: computedYMax,
      parseError: pts1.every((p) => p.y === null),
    };
  }, [expression, secondaryExpr, xMin, xMax, spec?.points]);

  const toSvgX = (x: number) => pad + ((x - xMin) / Math.max(0.5, xMax - xMin)) * (width - pad * 2);
  const toSvgY = (y: number) => height - pad - ((y - yMin) / Math.max(0.5, yMax - yMin)) * (height - pad * 2);

  const axisXZero = yMin <= 0 && yMax >= 0 ? toSvgY(0) : null;
  const axisYZero = xMin <= 0 && xMax >= 0 ? toSvgX(0) : null;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <LineChart className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 font-cairo">{title}</h3>
            <p className="text-[11px] text-slate-500">تمثيل الدوال والمعادلات بيانياً (يدعم sin, cos, sqrt, ^, pi)</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setExpression(p.expr);
                setSecondaryExpr(p.secondary || '');
                setXMin(p.xMin);
                setXMax(p.xMax);
                setTitle(p.label);
              }}
              className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700 transition-colors"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Expression Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2" dir="ltr">
        <div className="sm:col-span-2">
          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5 text-right">f(x) =</label>
          <input
            type="text"
            value={expression}
            onChange={(e) => setExpression(e.target.value)}
            placeholder="x^2 - 4"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-primary-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5 text-right">g(x) اختياري =</label>
          <input
            type="text"
            value={secondaryExpr}
            onChange={(e) => setSecondaryExpr(e.target.value)}
            placeholder="2*x"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-primary-500 focus:bg-white focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-0.5 text-right">من x</label>
            <input
              type="number"
              value={xMin}
              onChange={(e) => setXMin(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-0.5 text-right">إلى x</label>
            <input
              type="number"
              value={xMax}
              onChange={(e) => setXMax(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs tabular-nums"
            />
          </div>
        </div>
      </div>

      {parseError && (
        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-1.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>تعذر تحليل الصيغة الرياضية. استخدم متغير x والعمليات القياسية مثل x^2 - 4 أو sin(x).</span>
        </div>
      )}

      {/* SVG Cartesian Coordinate Plane */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 overflow-hidden" dir="ltr">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto block">
          {/* Background */}
          <rect x={0} y={0} width={width} height={height} fill="#f8fafc" />

          {/* Grid lines */}
          {Array.from({ length: 11 }).map((_, idx) => {
            const gx = pad + (idx * (width - pad * 2)) / 10;
            const gy = pad + (idx * (height - pad * 2)) / 10;
            return (
              <g key={idx}>
                <line x1={gx} y1={pad} x2={gx} y2={height - pad} stroke="#e2e8f0" strokeWidth={1} />
                <line x1={pad} y1={gy} x2={width - pad} y2={gy} stroke="#e2e8f0" strokeWidth={1} />
              </g>
            );
          })}

          {/* Axes */}
          {axisXZero !== null && (
            <line x1={pad} y1={axisXZero} x2={width - pad} y2={axisXZero} stroke="#64748b" strokeWidth={1.5} />
          )}
          {axisYZero !== null && (
            <line x1={axisYZero} y1={pad} x2={axisYZero} y2={height - pad} stroke="#64748b" strokeWidth={1.5} />
          )}

          {/* Curve f(x) */}
          {path1 && <path d={path1} fill="none" stroke="#2563eb" strokeWidth={2.5} strokeLinecap="round" />}

          {/* Curve g(x) */}
          {path2 && <path d={path2} fill="none" stroke="#059669" strokeWidth={2} strokeDasharray="5 4" />}

          {/* Highlighted Spec Points */}
          {spec?.points?.map((pt, i) => {
            const cx = toSvgX(pt.x);
            const cy = toSvgY(pt.y);
            if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
            return (
              <g key={i}>
                <circle cx={cx} cy={cy} r={4.5} fill="#dc2626" stroke="#ffffff" strokeWidth={1.5} />
                <text x={cx + 7} y={cy - 6} fontSize={10} fontWeight="bold" fill="#0f172a">
                  {pt.label || `(${pt.x}, ${pt.y})`}
                </text>
              </g>
            );
          })}

          {/* Bounds labels */}
          <text x={pad} y={height - 8} fontSize={10} fill="#64748b">
            x: [{xMin.toFixed(1)}, {xMax.toFixed(1)}]
          </text>
          <text x={width - pad - 105} y={height - 8} fontSize={10} fill="#64748b">
            y: [{yMin.toFixed(1)}, {yMax.toFixed(1)}]
          </text>
        </svg>
      </div>
    </div>
  );
}
