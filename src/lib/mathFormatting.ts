/**
 * Utilities for normalizing and safely formatting complex multi-variable
 * Mathematics expressions (LaTeX / KaTeX) alongside Arabic RTL text.
 */

const BLOCK_ENV_REGEX =
  /(\\begin\{(?:cases|pmatrix|bmatrix|vmatrix|matrix|aligned|align\*?|gather\*?|equation\*?|array)\}[\s\S]*?\\end\{(?:cases|pmatrix|bmatrix|vmatrix|matrix|aligned|align\*?|gather\*?|equation\*?|array)\})/g;

const MISSING_SLASH_CMD_REGEX =
  /(?<![\\a-zA-Z])(mathbb|sqrt|frac|text|textbf|mathrm|overline|underline|vec|hat|bar)(?=\s*[\{\[])/g;

const MISSING_SLASH_SYM_REGEX =
  /(?<![\\a-zA-Z])(cdot|times|pm|mp|leq|geq|neq|approx|equiv|Rightarrow|Leftarrow|Leftrightarrow|infty)(?![a-zA-Z])/g;

/**
 * Cleans common AI/OCR LaTeX defects inside an already-delimited math span
 * without altering normal prose.
 */
function sanitizeInnerLatex(inner: string): string {
  let expr = String(inner).trim();
  if (!expr) return '';

  // Repair malformed \- used as subtraction before numbers, vars, or grouping (e.g. \sqrt{-3}\-1)
  expr = expr.replace(/\\-(?=\s*[\d(a-zA-Z\\])/g, '-');

  // Restore missing leading backslash on unambiguous LaTeX commands/symbols
  expr = expr.replace(MISSING_SLASH_CMD_REGEX, '\\$1');
  expr = expr.replace(MISSING_SLASH_SYM_REGEX, '\\$1');

  return expr;
}

/**
 * Normalizes alternate LaTeX delimiters (\(...\), \[...\]) and bare block math
 * environments into standard remark-math / KaTeX delimiters ($...$, $$...$$),
 * while defensively repairing common escaped/missing-backslash LaTeX issues.
 */
export function normalizeMathMarkdown(raw?: string | null): string {
  if (!raw) return '';
  let text = String(raw);

  // Convert \[ ... \] display math to $$ ... $$
  text = text.replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, (_match, inner) => {
    const cleaned = sanitizeInnerLatex(String(inner));
    return cleaned ? `\n$$\n${cleaned}\n$$\n` : '';
  });

  // Convert \( ... \) inline math to $ ... $
  text = text.replace(/\\\(\s*([\s\S]*?)\s*\\\)/g, (_match, inner) => {
    const cleaned = sanitizeInnerLatex(String(inner));
    return cleaned ? `$${cleaned}$` : '';
  });

  // Normalize ```math or ```latex fenced blocks to $$ ... $$
  text = text.replace(/```(?:math|latex)\s*\n([\s\S]*?)```/gi, (_match, inner) => {
    const cleaned = sanitizeInnerLatex(String(inner));
    return cleaned ? `\n$$\n${cleaned}\n$$\n` : '';
  });

  // Repair escaped closing delimiter like $mathbb{C}\$ or $x^2 + 1\$
  text = text.replace(/(?<!\\)\$([^$\n]{1,180}?)\\\$/g, (_match, inner) => {
    const cleaned = sanitizeInnerLatex(String(inner));
    return cleaned ? `$${cleaned}$` : '';
  });

  // Wrap bare \mathbb{...} outside existing $...$ delimiters (e.g. "في مجموعة mathbb{C}")
  text = text
    .split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/g)
    .map((segment) => {
      if (segment.startsWith('$$') && segment.endsWith('$$') && segment.length >= 4) {
        const inner = sanitizeInnerLatex(segment.slice(2, -2));
        return inner ? `$$\n${inner}\n$$` : '';
      }
      if (segment.startsWith('$') && segment.endsWith('$') && segment.length >= 2) {
        const inner = sanitizeInnerLatex(segment.slice(1, -1));
        return inner ? `$${inner}$` : '';
      }
      // Prose segment: rescue unmistakable bare math tokens like mathbb{C}
      return segment.replace(/(?<![\\a-zA-Z])mathbb\{([A-Za-z]+)\}/g, '$\\mathbb{$1}$');
    })
    .join('');

  // Wrap standalone \begin{cases|pmatrix|aligned...} blocks if not already inside $ or $$
  text = text.replace(BLOCK_ENV_REGEX, (match, _grp, offset, fullStr) => {
    const before = fullStr.slice(Math.max(0, offset - 6), offset);
    if (before.includes('$$') || before.trimEnd().endsWith('$')) {
      return match;
    }
    return `\n$$\n${match}\n$$\n`;
  });

  return text;
}

/**
 * Ensures a pure math formula string (like formulas[].latex or step.math)
 * is cleanly wrapped with $ or $$ for KaTeX rendering without double-wrapping.
 */
export function ensureLatexDelimited(raw?: string | null, displayMode = true): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';

  // Already uses remark-math delimiters
  if (
    (trimmed.startsWith('$$') && trimmed.endsWith('$$')) ||
    (trimmed.startsWith('$') && trimmed.endsWith('$'))
  ) {
    return trimmed;
  }

  const normalized = normalizeMathMarkdown(trimmed).trim();
  if (normalized.startsWith('$$') || normalized.startsWith('$')) {
    return normalized;
  }

  // If the string already contains mixed Arabic prose and $...$, keep it normalized as prose+math
  const hasArabicText = /[\u0600-\u06FF]/.test(normalized);
  if (hasArabicText && normalized.includes('$')) {
    return normalized;
  }

  // If it has Arabic prose without explicit $...$ and no LaTeX commands, return as-is prose
  const hasLatexCommand = /\\[a-zA-Z]+|[\^_{}]|\\begin|\\frac|\\int|\\sum|\\lim|\\sqrt/.test(normalized);
  if (hasArabicText && !hasLatexCommand) {
    return normalized;
  }

  if (displayMode) {
    return `$$\n${normalized.replace(/^\$+|\$+$/g, '').trim()}\n$$`;
  }
  return `$${normalized.replace(/^\$+|\$+$/g, '').trim()}$`;
}
