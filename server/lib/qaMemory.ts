import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { extractMathSignature, normalizeArabicQuestion } from './mathSafeNormalizer';
import { generateChunkEmbedding768 } from './visionIngestion';
import { verifySolutionWithCas, type CasVerificationResult } from './casVerifier';
import type { DomainProfile } from '../../shared/curriculumTypes';

/**
 * 3-Tier Math-Safe Q&A Memory (`server/lib/qaMemory.ts`)
 *
 * Tier 1: Exact normalized math expression hash lookup in `cortex_qa_memory`.
 * Tier 2: Semantic `pgvector` search scoped to `lesson_id` (`similarity >= 0.94`)
 *         WITH a strict Numeric/Symbolic Token Guard so `8+6i` NEVER matches `7+24i`
 *         and `x^2+4=0` NEVER matches `x^2-4=0`.
 * Tier 3: Grounded Gemini generation -> CAS verification -> max 1 self-correction retry
 *         -> persist verified entry into `cortex_qa_memory`.
 */

const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

export interface QaCitation {
  citationIndex: number;
  chunkId: string;
  pageNumber?: number | null;
  itemLabel: string;
  excerptMarkdown: string;
  sourceKind: 'textbook' | 'solutions' | 'ministerial' | 'student_note';
}

export interface QaMemoryLookupHit {
  tier: 1 | 2;
  id: string;
  answerMarkdown: string;
  citations: QaCitation[];
  casChecked: boolean;
  verificationStatus: 'pending' | 'verified' | 'flagged' | 'text_review';
  hitCount: number;
  similarity?: number;
}

/**
 * Extracts normalized numeric, sign, coefficient, operator, and algebraic symbol tokens.
 * Two math queries are allowed to share a Tier 2 semantic cache hit ONLY when their
 * extracted token multisets match 100% identically.
 */
export function extractNumericSymbolicTokens(rawQuery: string): string[] {
  const normalized = String(rawQuery || '')
    .replace(/[٠-٩۰-۹]/g, (d) => ARABIC_DIGITS[d] ?? d)
    .replace(/[−–—]/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/π/g, 'pi')
    .replace(/θ/g, 'theta')
    .replace(/ω/g, 'omega')
    .toLowerCase();

  const matches = normalized.match(
    /(?:\d+(?:\.\d+)?|[+-]=?|[=^/*<>]|\\(?:sqrt|frac|sin|cos|tan|pi|theta|omega|int|lim)|(?<![a-z])[xyzwrijkabcn](?![a-z]))/g
  );

  if (!matches) return [];
  return matches.map((t) => t.trim()).filter(Boolean).sort();
}

export function tokensMatchExactly(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  for (let i = 0; i < sa.length; i++) {
    if (sa[i] !== sb[i]) return false;
  }
  return true;
}

export function computeExactQaHash(params: {
  query: string;
  lessonId?: string | null;
  textbookId?: string | null;
}): { exactHash: string; normalizedQuery: string; tokens: string[] } {
  const normalizedQuery = normalizeArabicQuestion(params.query);
  const sig = extractMathSignature(params.query).signature;
  const tokens = extractNumericSymbolicTokens(params.query);
  const payload = JSON.stringify({
    q: normalizedQuery,
    sig,
    tokens,
    lesson: params.lessonId || '',
    book: params.textbookId || '',
  });
  const exactHash = crypto.createHash('sha256').update(payload).digest('hex');
  return { exactHash, normalizedQuery, tokens };
}

/**
 * Tier 1 & Tier 2 Lookup with mandatory Numeric/Symbolic Token Guard.
 */
export async function lookupQaMemory(
  supabase: SupabaseClient | null,
  params: {
    query: string;
    textbookId?: string | null;
    lessonId?: string | null;
  }
): Promise<QaMemoryLookupHit | null> {
  if (!supabase) return null;

  const { exactHash, tokens } = computeExactQaHash(params);

  try {
    // Tier 1: Exact hash match
    let t1 = supabase
      .from('cortex_qa_memory')
      .select('id, answer_markdown, citations, cas_checked, verification_status, hit_count, numeric_symbolic_tokens')
      .eq('exact_hash', exactHash)
      .in('verification_status', ['verified', 'text_review'])
      .limit(1);

    if (params.lessonId) t1 = t1.eq('lesson_id', params.lessonId);
    if (params.textbookId) t1 = t1.eq('textbook_id', params.textbookId);

    const { data: exactRows, error: t1Err } = await t1;
    if (!t1Err && Array.isArray(exactRows) && exactRows[0]) {
      const row = exactRows[0] as any;
      // Fire-and-forget hit count increment
      const nextHit = Number(row.hit_count || 0) + 1;
      supabase
        .from('cortex_qa_memory')
        .update({
          hit_count: nextHit,
          is_public_brainly_faq: nextHit >= 2 || row.verification_status === 'verified',
        })
        .eq('id', row.id)
        .then(() => undefined, () => undefined);

      return {
        tier: 1,
        id: row.id,
        answerMarkdown: row.answer_markdown,
        citations: Array.isArray(row.citations) ? row.citations : [],
        casChecked: Boolean(row.cas_checked),
        verificationStatus: row.verification_status,
        hitCount: nextHit,
      };
    }

    // Tier 2: Semantic pgvector lookup (similarity >= 0.94) + Numeric/Symbolic Token Guard
    const queryEmbedding = await generateChunkEmbedding768(params.query).catch(() => null);
    if (!queryEmbedding) return null;

    const rpc = await supabase.rpc('match_qa_memory_768', {
      query_embedding: queryEmbedding,
      filter_lesson_id: params.lessonId || null,
      filter_textbook_id: params.textbookId || null,
      min_similarity: 0.94,
      match_count: 5,
    });

    if (rpc.error || !Array.isArray(rpc.data)) return null;

    for (const row of rpc.data as any[]) {
      const cachedTokens = Array.isArray(row.numeric_symbolic_tokens)
        ? row.numeric_symbolic_tokens.map((t: unknown) => String(t))
        : extractNumericSymbolicTokens(row.original_query || '');

      // MANDATORY GUARD: reject semantic cache hit if ANY number/coefficient/symbol differs
      if (!tokensMatchExactly(tokens, cachedTokens)) {
        continue;
      }

      const nextHit = Number(row.hit_count || 0) + 1;
      supabase
        .from('cortex_qa_memory')
        .update({
          hit_count: nextHit,
          is_public_brainly_faq: nextHit >= 2 || row.verification_status === 'verified',
        })
        .eq('id', row.id)
        .then(() => undefined, () => undefined);

      return {
        tier: 2,
        id: row.id,
        answerMarkdown: row.answer_markdown,
        citations: Array.isArray(row.citations) ? row.citations : [],
        casChecked: Boolean(row.cas_checked),
        verificationStatus: row.verification_status,
        hitCount: nextHit,
        similarity: Number(row.similarity || 0),
      };
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Extracts inline equality expressions from an Arabic/LaTeX markdown answer for CAS sanity-checking.
 */
export function extractEquationsFromAnswer(answerMarkdown: string): Array<{ stepNo: number; sympyExpr: string }> {
  const blocks: string[] = [];
  const displayRe = /\$\$([^$]+)\$\$/g;
  let m: RegExpExecArray | null;
  while ((m = displayRe.exec(answerMarkdown)) !== null) {
    if (m[1].includes('=')) blocks.push(m[1].trim());
  }
  return blocks.slice(0, 8).map((expr, idx) => ({
    stepNo: idx + 1,
    sympyExpr: expr,
  }));
}

export async function runCasGateForAnswer(params: {
  domainProfile: DomainProfile;
  answerMarkdown: string;
  authHeader?: string;
}): Promise<CasVerificationResult> {
  const eqs = extractEquationsFromAnswer(params.answerMarkdown);
  return verifySolutionWithCas({
    domainProfile: params.domainProfile,
    steps: eqs,
    authHeader: params.authHeader,
  });
}

/**
 * Tier 3 Persistence: saves verified answer + 768-dim embedding into `cortex_qa_memory`.
 */
export async function persistQaMemoryEntry(
  supabase: SupabaseClient | null,
  params: {
    query: string;
    textbookId?: string | null;
    lessonId?: string | null;
    exerciseId?: string | null;
    domainProfile: DomainProfile;
    answerMarkdown: string;
    citations: QaCitation[];
    casResult: CasVerificationResult;
  }
): Promise<string | null> {
  if (!supabase || !params.answerMarkdown.trim()) return null;

  const { exactHash, normalizedQuery, tokens } = computeExactQaHash({
    query: params.query,
    lessonId: params.lessonId,
    textbookId: params.textbookId,
  });

  const embedding = await generateChunkEmbedding768(params.query).catch(() => null);

  try {
    const insertRow: Record<string, any> = {
      exact_hash: exactHash,
      normalized_query: normalizedQuery,
      original_query: params.query.trim().slice(0, 1000),
      numeric_symbolic_tokens: tokens,
      textbook_id: params.textbookId || null,
      lesson_id: params.lessonId || null,
      exercise_id: params.exerciseId || null,
      domain_profile: params.domainProfile,
      answer_markdown: params.answerMarkdown.trim(),
      citations: params.citations,
      cas_checked: params.casResult.casChecked,
      verification_status: params.casResult.overallStatus,
      verification_log: params.casResult.diagnostics,
      hit_count: 1,
      is_public_brainly_faq:
        params.casResult.overallStatus === 'verified' ||
        params.casResult.overallStatus === 'text_review',
    };
    if (embedding) insertRow.embedding = embedding;

    const { data, error } = await supabase
      .from('cortex_qa_memory')
      .insert(insertRow)
      .select('id')
      .maybeSingle();

    if (error) return null;
    return data?.id || null;
  } catch {
    return null;
  }
}

export async function listPublicVerifiedFaqs(
  supabase: SupabaseClient | null,
  params: {
    textbookId?: string | null;
    lessonId?: string | null;
    exerciseId?: string | null;
    limit?: number;
  }
) {
  if (!supabase) return [];
  let query = supabase
    .from('cortex_qa_memory')
    .select('id, original_query, answer_markdown, citations, cas_checked, verification_status, hit_count, updated_at')
    .eq('is_public_brainly_faq', true)
    .in('verification_status', ['verified', 'text_review'])
    .order('hit_count', { ascending: false })
    .limit(Math.max(1, Math.min(params.limit || 8, 20)));

  if (params.exerciseId) {
    query = query.eq('exercise_id', params.exerciseId);
  } else if (params.lessonId) {
    query = query.eq('lesson_id', params.lessonId);
  } else if (params.textbookId) {
    query = query.eq('textbook_id', params.textbookId);
  }

  const { data, error } = await query;
  if (error || !Array.isArray(data)) return [];
  return data;
}
