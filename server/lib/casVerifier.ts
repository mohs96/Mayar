import type { DomainProfile } from '../../shared/curriculumTypes';

export type VerificationStatus = 'pending' | 'verified' | 'flagged' | 'text_review';

export interface CasStepInput {
  stepNo: number;
  sympyExpr?: string | null;
  lhs?: string | null;
  rhs?: string | null;
}

export interface CasRootCheckInput {
  equation: string;
  variable?: string;
  roots: string[];
}

export interface CasPolarCheckInput {
  x: string | number;
  y: string | number;
  arg: string;
}

export interface CasDiagnosticItem {
  check: 'step_equivalence' | 'step_equation' | 'root_substitution' | 'polar_argument' | 'domain_policy';
  stepNo?: number | null;
  root?: string;
  status: 'passed' | 'failed' | 'flagged' | 'skipped';
  ok: boolean;
  message: string;
  diff?: string;
  computedArgRad?: number;
}

export interface CasVerificationResult {
  engine: 'sympy_remote' | 'ts_complex_fallback' | 'text_review_policy';
  overallStatus: VerificationStatus;
  casChecked: boolean;
  summary: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
  };
  diagnostics: CasDiagnosticItem[];
}

/* ============================================================================
 * Safe Deterministic Complex-Number Arithmetic Evaluator (Zero eval/Function)
 * Used as a transparent fallback when /api/cas/verify Python serverless isn't
 * reachable in local dev containers.
 * ============================================================================ */

interface ComplexNum {
  re: number;
  im: number;
}

const C_ADD = (a: ComplexNum, b: ComplexNum): ComplexNum => ({ re: a.re + b.re, im: a.im + b.im });
const C_SUB = (a: ComplexNum, b: ComplexNum): ComplexNum => ({ re: a.re - b.re, im: a.im - b.im });
const C_MUL = (a: ComplexNum, b: ComplexNum): ComplexNum => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re,
});
const C_DIV = (a: ComplexNum, b: ComplexNum): ComplexNum => {
  const d = b.re * b.re + b.im * b.im;
  if (Math.abs(d) < 1e-18) throw new Error('division by zero');
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
const C_ABS = (a: ComplexNum): number => Math.hypot(a.re, a.im);
const C_EXP = (a: ComplexNum): ComplexNum => {
  const er = Math.exp(a.re);
  return { re: er * Math.cos(a.im), im: er * Math.sin(a.im) };
};
const C_SQRT = (a: ComplexNum): ComplexNum => {
  const r = C_ABS(a);
  const theta = Math.atan2(a.im, a.re) / 2;
  const sr = Math.sqrt(r);
  return { re: sr * Math.cos(theta), im: sr * Math.sin(theta) };
};
const C_POW = (base: ComplexNum, exp: ComplexNum): ComplexNum => {
  if (Math.abs(exp.im) < 1e-12 && Number.isInteger(Math.round(exp.re)) && Math.abs(exp.re - Math.round(exp.re)) < 1e-12) {
    const n = Math.round(exp.re);
    if (n === 0) return { re: 1, im: 0 };
    let res: ComplexNum = { re: 1, im: 0 };
    let cur = base;
    let p = Math.abs(n);
    while (p > 0) {
      if (p & 1) res = C_MUL(res, cur);
      cur = C_MUL(cur, cur);
      p >>= 1;
    }
    return n < 0 ? C_DIV({ re: 1, im: 0 }, res) : res;
  }
  const r = C_ABS(base);
  if (r < 1e-18) return { re: 0, im: 0 };
  const theta = Math.atan2(base.im, base.re);
  const lnBase: ComplexNum = { re: Math.log(r), im: theta };
  return C_EXP(C_MUL(exp, lnBase));
};

function normalizeExprForTs(raw: string): string {
  let s = String(raw || '')
    .replace(/\$\$|\$/g, '')
    .replace(/[−–]/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/θ/g, 'theta')
    .replace(/√/g, 'sqrt')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/\\left|\\right/g, '')
    .replace(/\\cdot|\\times/g, '*')
    .replace(/\\div/g, '/')
    .replace(/\\pi\b/g, 'pi')
    .replace(/\\theta\b/g, 'theta')
    .replace(/\\(sin|cos|tan|sqrt|exp|ln|log)\b/g, '$1')
    .replace(/\*\*/g, '^')
    .trim();
  for (let pass = 0; pass < 3; pass++) {
    const next = s
      .replace(/\\[dt]?frac\{([^{}]+)\}\{([^{}]+)\}/g, '(($1)/($2))')
      .replace(/\\sqrt\{([^{}]+)\}/g, 'sqrt($1)');
    if (next === s) break;
    s = next;
  }
  s = s.replace(/\{/g, '(').replace(/\}/g, ')').replace(/\\/g, '');
  // Insert implicit multiplication (e.g. 27i -> 27*i, 2(x) -> 2*(x), )i -> )*i)
  s = s
    .replace(/(\d)(i|pi|e|x|y|z|theta|\()/gi, '$1*$2')
    .replace(/(\))(\d|i|pi|e|x|y|z|\()/gi, '$1*$2')
    .replace(/\b(i)(\d)/gi, '$1*$2');
  return s.replace(/\s+/g, '');
}

type Token =
  | { type: 'num'; val: number }
  | { type: 'id'; val: string }
  | { type: 'op'; val: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenize(src: string): Token[] | null {
  const tokens: Token[] = [];
  let idx = 0;
  while (idx < src.length) {
    const ch = src[idx];
    if (/\d|\./.test(ch)) {
      let end = idx + 1;
      while (end < src.length && /[\d.]/.test(src[end])) end++;
      const num = Number(src.slice(idx, end));
      if (!Number.isFinite(num)) return null;
      tokens.push({ type: 'num', val: num });
      idx = end;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let end = idx + 1;
      while (end < src.length && /[a-zA-Z]/.test(src[end])) end++;
      tokens.push({ type: 'id', val: src.slice(idx, end) });
      idx = end;
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      idx++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      idx++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      idx++;
      continue;
    }
    return null;
  }
  return tokens;
}

function evalComplexExpr(raw: string, vars: Record<string, ComplexNum> = {}): ComplexNum | null {
  const normalized = normalizeExprForTs(raw);
  if (!normalized || normalized.length > 260) return null;
  const tokens = tokenize(normalized);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseAdd = (): ComplexNum => {
    let left = parseMul();
    while (peek()?.type === 'op' && ((peek() as any).val === '+' || (peek() as any).val === '-')) {
      const op = (consume() as any).val;
      const right = parseMul();
      left = op === '+' ? C_ADD(left, right) : C_SUB(left, right);
    }
    return left;
  };

  const parseMul = (): ComplexNum => {
    let left = parsePow();
    while (peek()?.type === 'op' && ((peek() as any).val === '*' || (peek() as any).val === '/')) {
      const op = (consume() as any).val;
      const right = parsePow();
      left = op === '*' ? C_MUL(left, right) : C_DIV(left, right);
    }
    return left;
  };

  const parsePow = (): ComplexNum => {
    let base = parseUnary();
    if (peek()?.type === 'op' && (peek() as any).val === '^') {
      consume();
      const exp = parsePow();
      base = C_POW(base, exp);
    }
    return base;
  };

  const parseUnary = (): ComplexNum => {
    if (peek()?.type === 'op' && (peek() as any).val === '-') {
      consume();
      const v = parseUnary();
      return { re: -v.re, im: -v.im };
    }
    if (peek()?.type === 'op' && (peek() as any).val === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): ComplexNum => {
    const t = consume();
    if (!t) throw new Error('unexpected eof');
    if (t.type === 'num') return { re: t.val, im: 0 };
    if (t.type === 'lparen') {
      const v = parseAdd();
      const closing = consume();
      if (!closing || closing.type !== 'rparen') throw new Error('missing )');
      return v;
    }
    if (t.type === 'id') {
      const name = t.val.toLowerCase();
      if (peek()?.type === 'lparen') {
        consume();
        const arg = parseAdd();
        const closing = consume();
        if (!closing || closing.type !== 'rparen') throw new Error('missing )');
        if (name === 'sqrt') return C_SQRT(arg);
        if (name === 'exp') return C_EXP(arg);
        if (name === 'cos' && Math.abs(arg.im) < 1e-12) return { re: Math.cos(arg.re), im: 0 };
        if (name === 'sin' && Math.abs(arg.im) < 1e-12) return { re: Math.sin(arg.re), im: 0 };
        if (name === 'tan' && Math.abs(arg.im) < 1e-12) return { re: Math.tan(arg.re), im: 0 };
        if (name === 'abs') return { re: C_ABS(arg), im: 0 };
        throw new Error(`unsupported fn ${name}`);
      }
      if (name === 'i') return { re: 0, im: 1 };
      if (name === 'pi') return { re: Math.PI, im: 0 };
      if (name === 'e') return { re: Math.E, im: 0 };
      if (name in vars) return vars[name];
      throw new Error(`unknown symbol ${name}`);
    }
    throw new Error('bad token');
  };

  try {
    const val = parseAdd();
    if (pos !== tokens.length) return null;
    if (!Number.isFinite(val.re) || !Number.isFinite(val.im)) return null;
    return val;
  } catch {
    return null;
  }
}

function runTsDeterministicFallback(params: {
  steps: CasStepInput[];
  rootsChecks?: CasRootCheckInput[];
  polarChecks?: CasPolarCheckInput[];
}): CasVerificationResult {
  const diagnostics: CasDiagnosticItem[] = [];

  for (const s of params.steps) {
    const expr = String(s.sympyExpr || '').trim();
    if (s.lhs && s.rhs) {
      const l = evalComplexExpr(s.lhs);
      const r = evalComplexExpr(s.rhs);
      if (l && r) {
        const diff = C_ABS(C_SUB(l, r));
        diagnostics.push(
          diff < 1e-5
            ? {
                check: 'step_equivalence',
                stepNo: s.stepNo,
                status: 'passed',
                ok: true,
                message: `الخطوة ${s.stepNo}: تطابق عددي مركّب صحيح ✓ (الفرق ${diff.toExponential(2)}).`,
              }
            : {
                check: 'step_equivalence',
                stepNo: s.stepNo,
                status: 'failed',
                ok: false,
                message: `الخطوة ${s.stepNo}: عدم تطابق بين الطرفين (الفرق ${diff.toExponential(2)}).`,
                diff: diff.toExponential(3),
              }
        );
      } else {
        diagnostics.push({
          check: 'step_equivalence',
          stepNo: s.stepNo,
          status: 'skipped',
          ok: true,
          message: `الخطوة ${s.stepNo}: بانتظار محرك SymPy للتحقق الرمزي الكامل.`,
        });
      }
      continue;
    }

    if (expr && expr.includes('=')) {
      const parts = expr.split('=').map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        let checkedAny = false;
        let failedAny = false;
        let lastMsg = '';
        for (let i = 0; i < parts.length - 1; i++) {
          const l = evalComplexExpr(parts[i]);
          const r = evalComplexExpr(parts[i + 1]);
          if (l && r) {
            checkedAny = true;
            const diff = C_ABS(C_SUB(l, r));
            if (diff >= 1e-5) {
              failedAny = true;
              lastMsg = `الخطوة ${s.stepNo}: فرق غير صفري (${diff.toExponential(2)}) بين ${parts[i]} و ${parts[i + 1]}.`;
              break;
            }
          }
        }
        if (failedAny) {
          diagnostics.push({
            check: 'step_equation',
            stepNo: s.stepNo,
            status: 'failed',
            ok: false,
            message: lastMsg,
          });
        } else if (checkedAny) {
          diagnostics.push({
            check: 'step_equation',
            stepNo: s.stepNo,
            status: 'passed',
            ok: true,
            message: `الخطوة ${s.stepNo}: المساواة متحققة عددياً ✓.`,
          });
        } else {
          diagnostics.push({
            check: 'step_equation',
            stepNo: s.stepNo,
            status: 'skipped',
            ok: true,
            message: `الخطوة ${s.stepNo}: تعبير رمزي بانتظار المراجعة أو SymPy.`,
          });
        }
      }
    }
  }

  for (const rc of params.rootsChecks || []) {
    if (!rc.equation.includes('=')) continue;
    const [lhsRaw, rhsRaw] = rc.equation.split('=');
    const varName = (rc.variable || 'z').toLowerCase();
    for (const rootRaw of rc.roots || []) {
      const rootVal = evalComplexExpr(rootRaw);
      if (!rootVal) continue;
      const vars = { [varName]: rootVal };
      const l = evalComplexExpr(lhsRaw, vars);
      const r = evalComplexExpr(rhsRaw, vars);
      if (l && r) {
        const diff = C_ABS(C_SUB(l, r));
        diagnostics.push(
          diff < 1e-5
            ? {
                check: 'root_substitution',
                root: rootRaw,
                status: 'passed',
                ok: true,
                message: `الجذر (${rootRaw}) يحقق المعادلة بالتعويض العكسي ✓.`,
              }
            : {
                check: 'root_substitution',
                root: rootRaw,
                status: 'failed',
                ok: false,
                message: `الجذر (${rootRaw}) لا يحقق المعادلة الأصلية (الباقي ${diff.toExponential(2)}).`,
              }
        );
      }
    }
  }

  for (const pc of params.polarChecks || []) {
    const xVal = evalComplexExpr(String(pc.x));
    const yVal = evalComplexExpr(String(pc.y));
    const argVal = evalComplexExpr(String(pc.arg));
    if (xVal && yVal && argVal) {
      const actual = ((Math.atan2(yVal.re, xVal.re) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const expected = ((argVal.re % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      let delta = Math.abs(actual - expected);
      delta = Math.min(delta, 2 * Math.PI - delta);
      diagnostics.push(
        delta < 1e-4
          ? {
              check: 'polar_argument',
              status: 'passed',
              ok: true,
              message: `الزاوية الأساسية والربع صحيحان ✓ (${actual.toFixed(4)} rad).`,
              computedArgRad: Number(actual.toFixed(6)),
            }
          : {
              check: 'polar_argument',
              status: 'failed',
              ok: false,
              message: `عدم تطابق في الربع أو السعة الأساسية: ${actual.toFixed(4)} مقابل ${expected.toFixed(4)} rad.`,
              computedArgRad: Number(actual.toFixed(6)),
            }
      );
    }
  }

  const passed = diagnostics.filter((d) => d.status === 'passed').length;
  const failed = diagnostics.filter((d) => d.status === 'failed' || d.status === 'flagged').length;
  const skipped = diagnostics.filter((d) => d.status === 'skipped').length;

  return {
    engine: 'ts_complex_fallback',
    overallStatus: failed > 0 ? 'flagged' : passed > 0 ? 'verified' : 'pending',
    casChecked: passed > 0 || failed > 0,
    summary: { total: diagnostics.length, passed, failed, skipped },
    diagnostics,
  };
}

function resolveCasVerifyUrl(): string | null {
  const explicit = String(process.env.CAS_VERIFY_URL || '').trim();
  if (explicit && /^https?:\/\//i.test(explicit)) return explicit;
  const vercelUrl = String(process.env.VERCEL_URL || '').trim();
  if (vercelUrl) {
    const cleanHost = vercelUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    return `https://${cleanHost}/api/cas/verify`;
  }
  return null;
}

/**
 * Domain-aware Neuro-Symbolic Verification Wrapper.
 * - `stem_math`: Calls Vercel Python SymPy endpoint `/api/cas/verify` (with deterministic complex fallback).
 * - `stem_physics_chem`: Runs CAS when explicit `sympyExpr` items are present, otherwise marks `pending`.
 * - `life_sciences` / `languages_humanities`: Skips CAS cleanly and routes to `text_review`.
 */
export async function verifySolutionWithCas(params: {
  domainProfile: DomainProfile | string | undefined;
  steps: CasStepInput[];
  rootsChecks?: CasRootCheckInput[];
  polarChecks?: CasPolarCheckInput[];
  authHeader?: string;
}): Promise<CasVerificationResult> {
  const profile = params.domainProfile || 'stem_math';

  if (profile === 'life_sciences' || profile === 'languages_humanities') {
    return {
      engine: 'text_review_policy',
      overallStatus: 'text_review',
      casChecked: false,
      summary: { total: 1, passed: 0, failed: 0, skipped: 1 },
      diagnostics: [
        {
          check: 'domain_policy',
          status: 'skipped',
          ok: true,
          message: 'مادة غير رياضية — تم توجيه الحل للمراجعة النصية والاستناد للمصدر بدلاً من CAS.',
        },
      ],
    };
  }

  const hasSymbolicInput =
    params.steps.some((s) => Boolean(s.sympyExpr || (s.lhs && s.rhs))) ||
    Boolean(params.rootsChecks?.length) ||
    Boolean(params.polarChecks?.length);

  if (!hasSymbolicInput) {
    return {
      engine: 'text_review_policy',
      overallStatus: 'pending',
      casChecked: false,
      summary: { total: 0, passed: 0, failed: 0, skipped: 0 },
      diagnostics: [
        {
          check: 'domain_policy',
          status: 'skipped',
          ok: true,
          message: 'لا توجد تعبيرات رمزية قابلة للفحص التلقائي — بانتظار المراجعة اليدوية.',
        },
      ],
    };
  }

  const remoteUrl = resolveCasVerifyUrl();
  if (remoteUrl) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      const internalSecret = String(process.env.CAS_INTERNAL_SECRET || '').trim();
      if (internalSecret) {
        headers['X-Miyar-Internal-Secret'] = internalSecret;
      }
      const forwardedAuth = String(params.authHeader || '').trim();
      if (forwardedAuth && forwardedAuth.startsWith('Bearer ')) {
        headers.Authorization = forwardedAuth;
      }

      const response = await fetch(remoteUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          steps: params.steps,
          rootsChecks: params.rootsChecks || [],
          polarChecks: params.polarChecks || [],
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (response.ok) {
        const payload = await response.json();
        if (payload && typeof payload.overallStatus === 'string' && Array.isArray(payload.diagnostics)) {
          return {
            engine: 'sympy_remote',
            overallStatus: payload.overallStatus as VerificationStatus,
            casChecked: Boolean(payload.casChecked),
            summary: payload.summary || { total: payload.diagnostics.length, passed: 0, failed: 0, skipped: 0 },
            diagnostics: payload.diagnostics as CasDiagnosticItem[],
          };
        }
      }
    } catch {
      // Gracefully fall back to deterministic TS evaluator below
    }
  }

  return runTsDeterministicFallback({
    steps: params.steps,
    rootsChecks: params.rootsChecks,
    polarChecks: params.polarChecks,
  });
}
