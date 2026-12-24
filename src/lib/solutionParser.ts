import type {
  Question,
  SolutionTemplateType,
  StructuredMathSolution,
  StructuredSolutionGiven,
  StructuredSolutionMethod,
  StructuredSolutionStage,
  StructuredSolutionStep,
} from '../types';

/**
 * Strictly sanitizes inline SVG strings before rendering.
 * Strips script/foreignObject/iframe/object/embed elements, event handlers,
 * javascript:/vbscript:/data:text/html URIs, and dangerous style rules.
 */
export function sanitizeInlineSvg(rawSvg?: string): string | null {
  if (!rawSvg || typeof rawSvg !== 'string') return null;
  const trimmed = rawSvg.trim();
  if (!trimmed || !/<svg[\s>]/i.test(trimmed)) return null;

  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(trimmed, 'image/svg+xml');
      const parserErr = doc.querySelector('parsererror');
      if (parserErr) return null;

      const svgEl = doc.documentElement;
      if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') return null;

      const blockedTags = [
        'script',
        'foreignobject',
        'iframe',
        'object',
        'embed',
        'applet',
        'link',
        'meta',
        'base',
        'audio',
        'video',
        'form',
        'input',
        'button',
      ];
      for (const tag of blockedTags) {
        svgEl.querySelectorAll(tag).forEach((node) => node.remove());
      }

      const allElements = [svgEl, ...Array.from(svgEl.querySelectorAll('*'))];
      for (const el of allElements) {
        const attrs = Array.from(el.attributes);
        for (const attr of attrs) {
          const name = attr.name.toLowerCase();
          const val = attr.value.trim().toLowerCase();
          if (name.startsWith('on')) {
            el.removeAttribute(attr.name);
            continue;
          }
          if (
            (name === 'href' || name === 'xlink:href' || name === 'src') &&
            val &&
            !val.startsWith('#')
          ) {
            if (
              val.startsWith('javascript:') ||
              val.startsWith('vbscript:') ||
              val.startsWith('data:text/html') ||
              val.startsWith('data:image/svg') ||
              /^https?:\/\//i.test(val)
            ) {
              el.removeAttribute(attr.name);
              continue;
            }
          }
          if (name === 'style' && /(expression|javascript:|url\s*\()/i.test(val)) {
            el.removeAttribute(attr.name);
          }
        }
      }

      // Ensure responsive scaling
      if (!svgEl.getAttribute('class')) {
        svgEl.setAttribute('class', 'max-w-full h-auto mx-auto');
      }
      return svgEl.outerHTML;
    } catch {
      return null;
    }
  }

  // Fallback regex sanitization for non-DOM environments (SSR / tests)
  const cleaned = trimmed
    .replace(/<(script|foreignObject|iframe|object|embed|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|foreignObject|iframe|object|embed)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(xlink:href|href|src)\s*=\s*("javascript:[^"]*"|'javascript:[^']*'|javascript:[^\s>]+)/gi, '');

  return /^<svg[\s>]/i.test(cleaned) ? cleaned : null;
}

function hasValidStructuredContent(s?: StructuredMathSolution): boolean {
  if (!s || !s.template) return false;
  const hasStages = Array.isArray(s.stages) && s.stages.length > 0 && s.stages.some((st) => st.steps?.length > 0);
  const hasMethods = Array.isArray(s.methods) && s.methods.length > 0 && s.methods.some((m) => m.steps?.length > 0);
  const hasGivens = Array.isArray(s.givens) && s.givens.length > 0;
  const hasFlow = Array.isArray(s.strategyFlow) && s.strategyFlow.length > 0;
  const hasFinal = Boolean(s.finalAnswerLatex?.trim() || s.finalAnswerText?.trim());
  return hasStages || hasMethods || hasGivens || hasFlow || hasFinal;
}

const METHOD_SPLIT_RE =
  /(?:^|\n)\s*(?:#{1,4}\s*|\*\*\s*)?(الطريقة\s+الثانية|طريقة\s+ثانية|طريقة\s+أخرى|حل\s+آخر|طريقة\s+حل\s+أخرى|الطريقة\s+الثالثة)(?:\s*[:\-–]|\s*\*\*)?/g;

const STAGE_HEADING_PATTERNS = [
  /^(?:#{1,4}\s*|\*\*\s*)?(القطع\s+المكافئ|القطع\s+الناقص|القطع\s+الزائد|أولاً|اولاً|ثانياً|ثالثاً|رابعاً|المرحلة\s+\d+|العلاقة\s+الأساسية|العلاقة\s+الرئيسية|الاشتقاق\s+بالنسبة\s+للزمن|التعويض\s+وإيجاد\s+المطلوب|إيجاد\s+المجهول|المعادلة\s+القياسية|المعادلة\s+الأولى|المعادلة\s+الثانية|التحقق\s+من\s+الحل|إيجاد\s+النهايات|خطوات\s+الحل)(?:\s*[:\-–]|\s*\*\*)?\s*(.*)$/i,
];

const ANNOTATION_HINTS =
  /^(بالمقارنة|بالقسمة|بالضرب|بتعويض|نعوض|نربع|بتربيع|بأخذ\s+الجذر|باخذ\s+الجذر|توفير\s+مشتقة|بالتبسيط|نبسط|نشتق|بالاشتقاق|بالتكامل|بضرب\s+البسط|نضرب\s+في\s+المرافق|بالتحليل|نحلل|ننقل|بإكمال\s+المربع|بتوحيد\s+المقامات|حسب\s+مبرهنة|من\s+التعريف|لأن|بما\s+أن|إذن|اذن|ومنها|حيث)/;

const EQ_LABEL_RE = /\s*(\(\s*(?:\d+|[ivxIVX]+|\*|أ|ب)\s*\))\s*$/;

function stripOuterDollar(raw: string): string {
  return raw
    .trim()
    .replace(/^\$\$\s*/, '')
    .replace(/\s*\$\$$/, '')
    .replace(/^\$\s*/, '')
    .replace(/\s*\$$/, '')
    .trim();
}

function isLikelyMathLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (t.startsWith('$$') && t.endsWith('$$')) return true;
  if (t.startsWith('$') && t.endsWith('$')) return true;
  if (/\\[a-zA-Z]+/.test(t)) return true;
  const arabicChars = (t.match(/[\u0600-\u06FF]/g) || []).length;
  const mathChars = (t.match(/[=+\-*/^_(){}\[\]0-9a-zA-Z]/g) || []).length;
  return mathChars >= 2 && arabicChars <= 4;
}

function parseGivens(raw: string): StructuredSolutionGiven[] {
  const givens: StructuredSolutionGiven[] = [];
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);

  for (const line of lines) {
    // Match "نفرض الطول = x" or "نفرض أن العرض يساوي y"
    const letMatch = line.match(/نفرض\s+(?:أ?ن\s+)?([\u0600-\u06FF\s]{2,28}?)\s*(?:=|يساوي|هو)\s*\$?([a-zA-Z][a-zA-Z0-9_']*)\$?/);
    if (letMatch) {
      const label = letMatch[1].replace(/\*\*/g, '').trim();
      const symbol = letMatch[2].trim();
      if (label && symbol && !givens.some((g) => g.symbol === symbol)) {
        givens.push({ symbol, label, value: 'متغير' });
      }
      continue;
    }

    // Match explicit rate/value lines like "$dx/dt = 2$" or "$\frac{dy}{dt} = ?$"
    const eqMatches = line.matchAll(
      /\$\s*((?:\\frac\{d[a-zA-Z]\}\{dt\}|d[a-zA-Z]\/dt|[xyzwraAhVbct])(?:\s*=\s*[^$]+))\s*\$/g
    );
    for (const m of eqMatches) {
      const expr = m[1].trim();
      const [symPart, valPart] = expr.split('=').map((p) => p.trim());
      if (!symPart || !valPart) continue;
      if (givens.some((g) => g.symbol === symPart)) continue;
      const isTarget = valPart.includes('?') || valPart.includes('؟') || line.includes('جد ') || line.includes('مطلوب');
      const isRate = symPart.includes('dt');
      givens.push({
        symbol: symPart,
        label: isRate ? 'معدل تغيّر' : 'معطى',
        value: valPart,
        isTarget,
      });
    }
  }

  return givens.slice(0, 8);
}

function parseLineToStep(rawLine: string, idx: number): StructuredSolutionStep | null {
  let line = rawLine.trim();
  if (!line) return null;

  // Strip bullet/numbering prefix
  line = line.replace(/^(?:\d+[.)]\s+|[-*•]\s+)/, '').trim();
  if (!line) return null;

  let equationLabel: string | undefined;
  const labelMatch = line.match(EQ_LABEL_RE);
  if (labelMatch && line.length > labelMatch[1].length + 2) {
    equationLabel = labelMatch[1].trim();
    line = line.replace(EQ_LABEL_RE, '').trim();
  }

  let annotation: string | undefined;
  let mathPart = line;

  // Check for bold heading/annotation followed by $$...$$ or $...$
  const boldPrefixMatch = line.match(/^\*\*(.+?)\*\*\s*[:\-–]?\s*(\$\$[\s\S]+\$\$|\$[^$]+\$)(.*)$/);
  if (boldPrefixMatch) {
    annotation = boldPrefixMatch[1].trim();
    mathPart = boldPrefixMatch[2].trim();
    const trailing = boldPrefixMatch[3]?.trim();
    if (trailing && !trailing.includes('$')) {
      annotation = `${annotation} — ${trailing}`;
    }
  } else {
    // Check for inline separator like "←" or "⇐" or "⬅" or ":" between Arabic annotation and math
    const arrowParts = line.split(/\s*(?:←|⇐|⬅|=>|==>)\s*/);
    if (arrowParts.length === 2) {
      const [first, second] = arrowParts.map((s) => s.trim());
      if (isLikelyMathLine(second) && !isLikelyMathLine(first) && first.length <= 56) {
        annotation = first.replace(/\*\*/g, '');
        mathPart = second;
      } else if (isLikelyMathLine(first) && !isLikelyMathLine(second) && second.length <= 56) {
        mathPart = first;
        annotation = second.replace(/\*\*/g, '');
      }
    } else if (/^\$\$[\s\S]+\$\$\s+(.+)$/.test(line)) {
      const m = line.match(/^\$\$([\s\S]+)\$\$\s+(.+)$/);
      if (m && ANNOTATION_HINTS.test(m[2].trim())) {
        mathPart = m[1].trim();
        annotation = m[2].replace(/\*\*/g, '').trim();
      }
    } else if (/^(.+?)\s*[:\-–]\s*(\$[^$]+\$)$/.test(line)) {
      const m = line.match(/^(.+?)\s*[:\-–]\s*(\$[^$]+\$)$/);
      if (m && !m[1].includes('$') && m[1].trim().length <= 52) {
        annotation = m[1].replace(/\*\*/g, '').trim();
        mathPart = m[2].trim();
      }
    }
  }

  // Extract trailing parenthetical Arabic note from a math line
  if (!annotation && /\(([\u0600-\u06FF\s]{3,38})\)\s*$/.test(mathPart)) {
    const pMatch = mathPart.match(/\(([\u0600-\u06FF\s]{3,38})\)\s*$/);
    if (pMatch && ANNOTATION_HINTS.test(pMatch[1].trim())) {
      annotation = pMatch[1].trim();
      mathPart = mathPart.slice(0, pMatch.index).trim();
    }
  }

  const pureMath = isLikelyMathLine(mathPart);
  if (!pureMath && !annotation) {
    // Plain Arabic prose line — keep intact via annotation or skip only if empty
    return {
      id: `st-${idx + 1}`,
      mathLatex: '',
      annotation: undefined,
      highlightNote: line.replace(/\*\*/g, ''),
      equationLabel,
      accent: 'default',
    };
  }

  const isTransform =
    Boolean(annotation) &&
    /(مشتقة|مرافق|تحويل|بالضرب|بالقسمة|تعويض|تربيع|جذر|تكامل|نشتق|تبسيط|إكمال)/.test(
      annotation!
    );
  const isRule =
    Boolean(annotation) && /(قانون|مبرهنة|قاعدة|تعريف|صيغة|معادلة\s+قياسية)/.test(annotation!);

  return {
    id: `st-${idx + 1}`,
    mathLatex: pureMath ? stripOuterDollar(mathPart) : '',
    annotation,
    highlightNote: !pureMath ? mathPart.replace(/\*\*/g, '') : undefined,
    equationLabel,
    accent: isRule ? 'rule' : isTransform ? 'transform' : 'default',
  };
}

function splitIntoSteps(block: string): StructuredSolutionStep[] {
  // Preserve multi-line $$...$$ blocks while splitting into logical step units
  const normalized = block.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const tokens: string[] = [];
  let cursor = 0;
  const displayBlockRe = /\$\$[\s\S]*?\$\$/g;
  let match: RegExpExecArray | null;

  while ((match = displayBlockRe.exec(normalized)) !== null) {
    const before = normalized.slice(cursor, match.index);
    if (before.trim()) {
      before
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .forEach((l) => tokens.push(l));
    }
    tokens.push(match[0].trim());
    cursor = match.index + match[0].length;
  }
  const rest = normalized.slice(cursor);
  if (rest.trim()) {
    rest
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .forEach((l) => tokens.push(l));
  }

  // Merge a short bold-only heading line immediately preceding a $$...$$ block
  const merged: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    const next = tokens[i + 1];
    if (
      next &&
      next.startsWith('$$') &&
      cur.length <= 72 &&
      !cur.includes('$') &&
      (/^\*\*.+\*\*:?$/.test(cur) || /^\d+[.)]\s+/.test(cur))
    ) {
      merged.push(`**${cur.replace(/^\d+[.)]\s+/, '').replace(/\*\*/g, '').replace(/:$/, '').trim()}** ${next}`);
      i++;
    } else {
      merged.push(cur);
    }
  }

  return merged
    .map((line, idx) => parseLineToStep(line, idx))
    .filter((s): s is StructuredSolutionStep => Boolean(s));
}

function detectStages(raw: string): StructuredSolutionStage[] | null {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const buckets: Array<{ title: string; lines: string[] }> = [];
  let current: { title: string; lines: string[] } | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (current) current.lines.push('');
      continue;
    }

    let matchedTitle: string | null = null;
    let remainder = '';
    for (const pat of STAGE_HEADING_PATTERNS) {
      const m = trimmed.match(pat);
      if (m && trimmed.length <= 80 && !trimmed.includes('$$')) {
        matchedTitle = m[1].replace(/\*\*/g, '').replace(/^#+\s*/, '').trim();
        remainder = (m[2] || '').replace(/\*\*/g, '').trim();
        break;
      }
    }

    if (matchedTitle) {
      if (current && current.lines.join('').trim()) {
        buckets.push(current);
      }
      current = { title: matchedTitle, lines: remainder ? [remainder] : [] };
    } else if (current) {
      current.lines.push(rawLine);
    } else {
      current = { title: 'خطوات الحل', lines: [rawLine] };
    }
  }
  if (current && current.lines.join('').trim()) {
    buckets.push(current);
  }

  // Only treat as multi-stage if there are 2+ genuinely distinct stages
  if (buckets.length < 2) return null;

  return buckets
    .map((b, idx) => ({
      title: b.title,
      badge: `المرحلة ${idx + 1}`,
      steps: splitIntoSteps(b.lines.join('\n')),
    }))
    .filter((st) => st.steps.length > 0);
}

function detectMethods(raw: string): StructuredSolutionMethod[] | null {
  const matches = Array.from(raw.matchAll(METHOD_SPLIT_RE));
  if (matches.length === 0) return null;

  const methods: StructuredSolutionMethod[] = [];
  const firstSplitIdx = matches[0].index ?? 0;
  const firstBody = raw.slice(0, firstSplitIdx).trim();
  if (firstBody) {
    const steps = splitIntoSteps(firstBody);
    if (steps.length > 0) {
      methods.push({ label: 'الطريقة الأولى', steps });
    }
  }

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index ?? raw.length : raw.length;
    const label = String(m[1] || `الطريقة ${i + 2}`).trim();
    const body = raw.slice(start, end).trim();
    if (!body) continue;
    const steps = splitIntoSteps(body);
    if (steps.length > 0) {
      methods.push({ label, steps });
    }
  }

  return methods.length >= 2 ? methods : null;
}

function detectTemplateFromQuestion(
  question: Question,
  givens: StructuredSolutionGiven[],
  stages: StructuredSolutionStage[] | null
): SolutionTemplateType {
  const combined = `${question.topic || ''} ${question.questionText || ''} ${question.solution || ''}`;
  if (
    givens.length >= 2 ||
    /(معدل|معدلات\s+مرتبطة|يتغير\s+بمعدل|بمعدل|dt|نفرض\s+الطول|نفرض\s+العرض|سلم\s+طوله|خزان|اسطوانة|بالون|مخروط)/.test(
      combined
    )
  ) {
    if (givens.length > 0 || (stages && stages.length >= 2)) {
      return 'word_problem_rates';
    }
  }
  if (stages && stages.length >= 2) {
    return 'multi_stage_linked';
  }
  if (/(القطع\s+المكافئ|القطع\s+الناقص|القطع\s+الزائد|القطوع\s+المخروطية)/.test(combined) && stages) {
    return 'multi_stage_linked';
  }
  return 'sequential_steps';
}

/**
 * Pure client-side builder that returns question.structuredSolution when valid,
 * or heuristically converts legacy Markdown/LaTeX solutions without losing content.
 * Returns null if the solution is better rendered as a clean single-block MathMarkdown card.
 */
export function buildDisplaySolution(question: Question): StructuredMathSolution | null {
  if (hasValidStructuredContent(question.structuredSolution)) {
    return question.structuredSolution!;
  }

  const raw = String(question.solution || '').trim();
  if (!raw || raw.length < 18) return null;

  // Avoid splitting tables or complex code blocks so nothing is ever mangled
  if (/\|[^\n]+\|\s*\n\s*\|[\s:-]+\|/.test(raw) || /```/.test(raw)) {
    return null;
  }

  const methods = detectMethods(raw);
  const givens = parseGivens(`${question.questionText || ''}\n${raw}`);
  const stages = methods ? null : detectStages(raw);

  // Extract final answer safely
  const correctAns =
    typeof question.correctAnswer === 'string'
      ? question.correctAnswer.trim()
      : Array.isArray(question.correctAnswer)
        ? question.correctAnswer.join(' أو ').trim()
        : '';

  const finalAnswerLatex =
    correctAns && isLikelyMathLine(correctAns) ? stripOuterDollar(correctAns) : undefined;
  const finalAnswerText =
    correctAns && !finalAnswerLatex ? correctAns : undefined;

  if (methods && methods.length >= 2) {
    return {
      template: 'sequential_steps',
      methods,
      finalAnswerLatex,
      finalAnswerText,
      footerCredit: 'منصة مِعيار',
    };
  }

  const template = detectTemplateFromQuestion(question, givens, stages);

  if (stages && stages.length >= 2) {
    return {
      template,
      givens: template === 'word_problem_rates' && givens.length > 0 ? givens : undefined,
      stages,
      finalAnswerLatex,
      finalAnswerText,
      footerCredit: 'منصة مِعيار',
    };
  }

  // Single sequential flow: only convert if we found actual equation lines
  const steps = splitIntoSteps(raw);
  const mathStepsCount = steps.filter((s) => Boolean(s.mathLatex)).length;

  // If almost no separable math lines exist, let MathMarkdown render the prose cleanly
  if (steps.length < 2 || mathStepsCount === 0) {
    return null;
  }

  if (template === 'word_problem_rates' && givens.length >= 2) {
    return {
      template: 'word_problem_rates',
      givens,
      stages: [
        {
          title: 'خطوات الحل',
          steps,
        },
      ],
      finalAnswerLatex,
      finalAnswerText,
      footerCredit: 'منصة مِعيار',
    };
  }

  return {
    template: 'sequential_steps',
    methods: [
      {
        label: 'الحل التفصيلي',
        steps,
      },
    ],
    finalAnswerLatex,
    finalAnswerText,
    footerCredit: 'منصة مِعيار',
  };
}
