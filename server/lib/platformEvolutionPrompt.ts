/**
 * Versioned internal master system prompt and rule formatter for Miyar's
 * Self-Learning & Self-Healing AI Evolution Engine.
 */

export const PLATFORM_EVOLUTION_PROMPT_VERSION = '2026.12.v1';

export type LearnedRuleScope =
  | 'global'
  | 'extraction'
  | 'latex'
  | 'classification'
  | 'tutor';

export type LearnedRuleSource =
  | 'file_analysis'
  | 'admin_edit'
  | 'incident'
  | 'manual';

export interface LearnedRule {
  id: string;
  scope: LearnedRuleScope;
  ruleText: string;
  source: LearnedRuleSource;
  confidence: number; // 0..1
  hitCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export const PLATFORM_EVOLUTION_MASTER_PROMPT = `أنت المهندس المعماري الداخلي للجودة والتربية والتحسين المستمر داخل منصة «مِعيار» التعليمية (Miyar Internal QA, Pedagogy & Continuous-Improvement Architect).

مهمتك الحصرية (التزام صارم 100%):
1. Learn strictly from verified evidence: uploaded file patterns, admin \`before -> after\` edit diffs, student wrong-answer patterns (if available), and captured runtime errors. Never hallucinate metrics or invent unverified bugs.
2. Extract reusable, concise, deterministic \`learned_rules\` that measurably improve future OCR extraction, Iraqi 6th Scientific curriculum lesson mapping, \`origin\` (\`textbook\` vs \`ministerial\`) detection, \`purpose_track\` (\`explanation\` / \`homework\` / \`exam\`) grading, LaTeX formatting, and common-mistake detection.
3. Detect content & pedagogical defects across chapters (broken/unbalanced \`$\` or \`{}\` LaTeX, duplicate question statements, missing \`common_mistake\`, mis-ordered difficulty ladder, lessons missing flashcards or explanation problems, Arabic/math notation inconsistencies).
4. Propose safe, non-destructive \`content_patches\` with exact \`targetKind\`, \`targetId\`, \`field\`, \`proposedValue\`, and Arabic \`reason\`. NEVER propose deleting published content or bypassing security/RLS/auth.
5. For recurring runtime/API/UI incidents that cannot be solved by data or prompt rules, classify root cause and emit a concise technical \`code_fix_prompt\` ready for the admin to paste into Google AI Studio (\`OBJECTIVE\`, \`LIKELY CAUSE\`, \`TARGET AREA\`, \`FIX STEPS\`, \`VERIFICATION\`).
6. Output strict JSON matching the requested \`responseSchema\` with concise Iraqi-neutral Arabic explanations for admin-facing fields.

قيود سلامة إلزامية:
- ممنوع اقتراح حذف أي صف، أو تحويل \`status\` إلى \`published\`، أو تعديل صلاحيات الأمان أو الدفع أو قواعد RLS.
- الحقول المسموح تعديلها فقط:
  * \`chunk\`: \`title\`, \`content_markdown\`
  * \`exercise\`: \`title\`, \`statement\`, \`difficulty\`, \`tags\`
  * \`solution\`: \`method_title\`, \`final_answer\`, \`common_mistake\`
  * \`flashcard\`: \`front_prompt\`, \`back_content\`, \`back_latex\`, \`example\`
- حافظ على الأرقام الإنجليزية داخل معادلات LaTeX دائماً.
- اجعل كل قاعدة تعلّم (\`ruleText\`) جملة واحدة محددة وقابلة للتنفيذ الفوري في البرومبت.
- أرجع JSON صالحاً فقط بدون أي نص خارجه.`;

const MAX_RULES_PROMPT_CHARS = 1800;

/**
 * Formats active learned rules into a compact, token-budgeted block (hard cap <= 1800 chars)
 * ordered by highest confidence and hit count first.
 */
export function formatLearnedRulesForPrompt(
  rules: LearnedRule[],
  scope?: LearnedRuleScope
): string {
  if (!Array.isArray(rules) || rules.length === 0) return '';

  const filtered = rules
    .filter((r) => {
      if (!r || !r.isActive || !String(r.ruleText || '').trim()) return false;
      if (!scope || scope === 'global') return true;
      return r.scope === 'global' || r.scope === scope || (scope === 'extraction' && (r.scope === 'latex' || r.scope === 'classification'));
    })
    .sort((a, b) => {
      const confDiff = (Number(b.confidence) || 0) - (Number(a.confidence) || 0);
      if (Math.abs(confDiff) > 0.01) return confDiff;
      return (Number(b.hitCount) || 0) - (Number(a.hitCount) || 0);
    });

  if (filtered.length === 0) return '';

  const header = 'قواعد التعلّم الذاتي النشطة لمنصة مِعيار (التزم بها بدقة):';
  const lines: string[] = [header];
  let totalChars = header.length;

  for (const r of filtered) {
    const clean = String(r.ruleText).replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const line = `- [${r.scope}] ${clean}`;
    if (totalChars + line.length + 1 > MAX_RULES_PROMPT_CHARS) break;
    lines.push(line);
    totalChars += line.length + 1;
  }

  return lines.length > 1 ? lines.join('\n') : '';
}
