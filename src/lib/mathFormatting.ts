/**
 * Utilities for normalizing and safely formatting complex multi-variable
 * Mathematics expressions (LaTeX / KaTeX) alongside Arabic RTL text.
 */

const BLOCK_ENV_REGEX =
  /(\\begin\{(?:cases|pmatrix|bmatrix|vmatrix|matrix|aligned|align\*?|gather\*?|equation\*?|array)\}[\s\S]*?\\end\{(?:cases|pmatrix|bmatrix|vmatrix|matrix|aligned|align\*?|gather\*?|equation\*?|array)\})/g;

/**
 * Normalizes alternate LaTeX delimiters (\(...\), \[...\]) and bare block math
 * environments into standard remark-math / KaTeX delimiters ($...$, $$...$$).
 */
export function normalizeMathMarkdown(raw?: string | null): string {
  if (!raw) return '';
  let text = String(raw);

  // Convert \[ ... \] display math to $$ ... $$
  text = text.replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, (_match, inner) => {
    return `\n$$\n${String(inner).trim()}\n$$\n`;
  });

  // Convert \( ... \) inline math to $ ... $
  text = text.replace(/\\\(\s*([\s\S]*?)\s*\\\)/g, (_match, inner) => {
    return `$${String(inner).trim()}$`;
  });

  // Normalize ```math or ```latex fenced blocks to $$ ... $$
  text = text.replace(/```(?:math|latex)\s*\n([\s\S]*?)```/gi, (_match, inner) => {
    return `\n$$\n${String(inner).trim()}\n$$\n`;
  });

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
