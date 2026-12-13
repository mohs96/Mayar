/**
 * Zero-eval recursive-descent mathematical expression parser and numerical helpers.
 * Supports: + - * / ^ % unary +/- , variables (x, t, theta, y), constants (pi, e),
 * functions (sin, cos, tan, sec, csc, cot, asin, acos, atan, sinh, cosh, tanh,
 * sqrt, cbrt, abs, ln, log, log10, exp, floor, ceil, round, sign).
 */

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  π: Math.PI,
  e: Math.E,
};

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sec: (v) => 1 / Math.cos(v),
  csc: (v) => 1 / Math.sin(v),
  cot: (v) => 1 / Math.tan(v),
  asin: Math.asin,
  arcsin: Math.asin,
  acos: Math.acos,
  arccos: Math.acos,
  atan: Math.atan,
  arctan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log,
  log10: Math.log10,
  log2: Math.log2,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
  max: Math.max,
  min: Math.min,
  pow: Math.pow,
};

function normalizeExpression(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^[yf]\s*\(\s*[xtθ]\s*\)\s*=/i, '')
    .replace(/^r\s*\(\s*(?:theta|θ)\s*\)\s*=/i, '')
    .replace(/^y\s*=/i, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\*\*/g, '^')
    .replace(/θ/g, 'theta')
    .replace(/π/g, 'pi')
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '(($1)/($2))')
    .replace(/\\sqrt\{([^{}]+)\}/g, 'sqrt($1)')
    .replace(/\\sin/g, 'sin')
    .replace(/\\cos/g, 'cos')
    .replace(/\\tan/g, 'tan')
    .replace(/\\sec/g, 'sec')
    .replace(/\\csc/g, 'csc')
    .replace(/\\cot/g, 'cot')
    .replace(/\\ln/g, 'ln')
    .replace(/\\log/g, 'log10')
    .replace(/\\pi/g, 'pi')
    .replace(/\\cdot/g, '*')
    .replace(/\\left|\\right/g, '')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')');
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let hasDot = false;
      while (i < input.length && (/[0-9]/.test(input[i]) || (!hasDot && input[i] === '.'))) {
        if (input[i] === '.') hasDot = true;
        numStr += input[i];
        i++;
      }
      // Scientific notation e.g. 1e-5
      if (i < input.length && (input[i] === 'e' || input[i] === 'E') && /[0-9+-]/.test(input[i + 1] || '')) {
        const next = input[i + 1];
        if (/[0-9]/.test(next) || ((next === '+' || next === '-') && /[0-9]/.test(input[i + 2] || ''))) {
          numStr += input[i++];
          if (input[i] === '+' || input[i] === '-') numStr += input[i++];
          while (i < input.length && /[0-9]/.test(input[i])) {
            numStr += input[i++];
          }
        }
      }
      const parsed = Number(numStr);
      if (Number.isNaN(parsed)) {
        throw new Error(`رقم غير صالح: ${numStr}`);
      }
      tokens.push({ type: 'number', value: parsed });
      continue;
    }

    if (/[a-zA-Z_πθ]/.test(ch)) {
      let ident = '';
      while (i < input.length && /[a-zA-Z0-9_πθ]/.test(input[i])) {
        ident += input[i++];
      }
      tokens.push({ type: 'ident', value: ident.toLowerCase() });
      continue;
    }

    if ('+-*/^%'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }

    throw new Error(`رمز غير معروف في المعادلة: ${ch}`);
  }

  // Insert implicit multiplication where mathematically standard: e.g. 2x, 2(x+1), (x)(x+1), x sin(x)
  const out: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const curr = tokens[idx];
    const prev = out[out.length - 1];
    if (prev) {
      const prevIsValue =
        prev.type === 'number' ||
        prev.type === 'rparen' ||
        (prev.type === 'ident' && !(prev.value in FUNCTIONS));
      const currStartsValue =
        curr.type === 'number' ||
        curr.type === 'lparen' ||
        curr.type === 'ident';
      if (prevIsValue && currStartsValue) {
        out.push({ type: 'op', value: '*' });
      }
    }
    out.push(curr);
  }

  return out;
}

export type CompiledMathFn = (vars: Record<string, number>) => number;

export function compileMathExpression(rawExpression: string): CompiledMathFn | null {
  const normalized = normalizeExpression(rawExpression);
  if (!normalized) return null;

  let tokens: Token[];
  try {
    tokens = tokenize(normalized);
  } catch {
    return null;
  }

  if (tokens.length === 0) return null;

  type Node = (vars: Record<string, number>) => number;
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): Node {
    let left = parseTerm();
    while (peek()?.type === 'op' && ((peek() as any).value === '+' || (peek() as any).value === '-')) {
      const op = (consume() as any).value;
      const right = parseTerm();
      const l = left;
      const r = right;
      left = op === '+' ? (v) => l(v) + r(v) : (v) => l(v) - r(v);
    }
    return left;
  }

  function parseTerm(): Node {
    let left = parseUnary();
    while (
      peek()?.type === 'op' &&
      ((peek() as any).value === '*' || (peek() as any).value === '/' || (peek() as any).value === '%')
    ) {
      const op = (consume() as any).value;
      const right = parseUnary();
      const l = left;
      const r = right;
      if (op === '*') left = (v) => l(v) * r(v);
      else if (op === '/') left = (v) => l(v) / r(v);
      else left = (v) => l(v) % r(v);
    }
    return left;
  }

  function parseUnary(): Node {
    if (peek()?.type === 'op' && ((peek() as any).value === '+' || (peek() as any).value === '-')) {
      const op = (consume() as any).value;
      const operand = parseUnary();
      return op === '-' ? (v) => -operand(v) : operand;
    }
    return parsePower();
  }

  function parsePower(): Node {
    const base = parsePrimary();
    if (peek()?.type === 'op' && (peek() as any).value === '^') {
      consume();
      const exponent = parseUnary(); // right-associative
      return (v) => Math.pow(base(v), exponent(v));
    }
    return base;
  }

  function parsePrimary(): Node {
    const tok = peek();
    if (!tok) {
      throw new Error('Unexpected end of expression');
    }

    if (tok.type === 'number') {
      consume();
      const val = tok.value;
      return () => val;
    }

    if (tok.type === 'lparen') {
      consume();
      const inner = parseExpression();
      if (peek()?.type !== 'rparen') {
        throw new Error('Missing closing parenthesis');
      }
      consume();
      return inner;
    }

    if (tok.type === 'ident') {
      consume();
      const name = tok.value;
      if (peek()?.type === 'lparen') {
        consume();
        const args: Node[] = [];
        if (peek()?.type !== 'rparen') {
          args.push(parseExpression());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseExpression());
          }
        }
        if (peek()?.type !== 'rparen') {
          throw new Error('Missing function closing parenthesis');
        }
        consume();
        const fn = FUNCTIONS[name];
        if (!fn) {
          throw new Error(`Unknown function ${name}`);
        }
        return (v) => fn(...args.map((a) => a(v)));
      }

      if (name in CONSTANTS) {
        const c = CONSTANTS[name];
        return () => c;
      }

      return (v) => {
        if (name in v) return v[name];
        return NaN;
      };
    }

    throw new Error('Unexpected token');
  }

  try {
    const ast = parseExpression();
    if (pos !== tokens.length) return null;
    return (vars: Record<string, number>) => {
      try {
        const res = ast(vars);
        return typeof res === 'number' && Number.isFinite(res) ? res : NaN;
      } catch {
        return NaN;
      }
    };
  } catch {
    return null;
  }
}

export function evaluateSafe(fn: CompiledMathFn | null, vars: Record<string, number>): number | null {
  if (!fn) return null;
  const val = fn(vars);
  return Number.isFinite(val) ? val : null;
}
