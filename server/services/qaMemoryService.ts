import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../lib/firebaseAdmin';
import {
  buildCanonicalHash,
  computeSemanticSimilarity,
  extractMathSignature,
  normalizeArabicQuestion,
  shouldBypassCache,
  tokenizeQuestion,
} from '../lib/mathSafeNormalizer';
import { inferPrimarySkillId } from '../../src/lib/cortex/knowledgeGraph';
import { generateUpgradeProposalWithAi } from './cortexOptimizer';
import type {
  CortexQaMemoryEntry,
  CortexQaMemoryStatus,
  CortexQaMemorySummary,
  CortexUpgradeProposal,
} from '../../src/types/cortex';

export const QA_MEMORY_COLLECTION = 'cortex_qa_memory';
const HIGH_DEMAND_REVIEW_THRESHOLD = 5;
const DEFAULT_EST_TOKENS_PER_ANSWER = 850;
const MIN_CACHEABLE_ANSWER_LENGTH = 60;

export interface QaMemoryLookupParams {
  question: string;
  conversationHistoryLength: number;
  hasImageAttachment: boolean;
  forceFresh?: boolean;
  chapterId?: string;
  lessonId?: string;
  chapterTitle?: string;
  lessonTitle?: string;
  language: 'ar' | 'en';
  studentId?: string;
}

export interface QaMemoryLookupResult {
  hit: boolean;
  bypassed: boolean;
  bypassReason?: string;
  matchTier?: 'exact' | 'semantic';
  similarity?: number;
  entry?: CortexQaMemoryEntry & { structuredResponse?: Record<string, any> };
}

function estimateTokensFromText(answerMarkdown: string, structured?: Record<string, any>): number {
  const payloadLen =
    String(answerMarkdown || '').length +
    (structured ? JSON.stringify(structured).length : 0);
  return Math.max(400, Math.round(payloadLen / 3.2) || DEFAULT_EST_TOKENS_PER_ANSWER);
}

function toPublicEntry(id: string, data: Record<string, any>): CortexQaMemoryEntry {
  return {
    id,
    canonicalHash: String(data.canonicalHash || ''),
    mathSignature: String(data.mathSignature || ''),
    hasMathTokens: Boolean(data.hasMathTokens),
    originalQuestion: String(data.originalQuestion || ''),
    normalizedQuestion: String(data.normalizedQuestion || ''),
    answerMarkdown: String(data.answerMarkdown || ''),
    chapterId: data.chapterId ? String(data.chapterId) : undefined,
    chapterTitle: data.chapterTitle ? String(data.chapterTitle) : undefined,
    lessonId: data.lessonId ? String(data.lessonId) : undefined,
    lessonTitle: data.lessonTitle ? String(data.lessonTitle) : undefined,
    skillId: data.skillId ? String(data.skillId) : undefined,
    language: data.language === 'en' ? 'en' : 'ar',
    hitCount: Number(data.hitCount || 1),
    uniqueStudentsCount: Number(data.uniqueStudentsCount || 1),
    estimatedTokensSaved: Number(data.estimatedTokensSaved || 0),
    tokensPerGeneration: Number(data.tokensPerGeneration || DEFAULT_EST_TOKENS_PER_ANSWER),
    status: (['auto_cached', 'teacher_verified', 'flagged', 'disabled'].includes(data.status)
      ? data.status
      : 'auto_cached') as CortexQaMemoryStatus,
    needsCurriculumReview: Boolean(data.needsCurriculumReview),
    verifiedByName: data.verifiedByName ? String(data.verifiedByName) : undefined,
    escalatedProposalId: data.escalatedProposalId ? String(data.escalatedProposalId) : undefined,
    createdAt: String(data.createdAt || ''),
    lastAskedAt: String(data.lastAskedAt || ''),
    updatedAt: String(data.updatedAt || ''),
  };
}

/**
 * 3-Tier Math-Safe Lookup:
 *  - Bypass check (image / contextual follow-up / forceFresh)
 *  - Tier 1: Exact canonical SHA-256 hash match
 *  - Tier 2: Math-guarded semantic match (exact mathSignature equality required whenever math tokens exist)
 */
export async function lookupQaMemory(
  params: QaMemoryLookupParams
): Promise<QaMemoryLookupResult> {
  const bypassCheck = shouldBypassCache({
    message: params.question,
    conversationHistoryLength: params.conversationHistoryLength,
    hasImageAttachment: params.hasImageAttachment,
    forceFresh: params.forceFresh,
  });

  if (bypassCheck.bypass) {
    return { hit: false, bypassed: true, bypassReason: bypassCheck.reason };
  }

  if (!adminDb) {
    return { hit: false, bypassed: false };
  }

  const normalizedQuestion = normalizeArabicQuestion(params.question);
  if (normalizedQuestion.length < 4) {
    return { hit: false, bypassed: true, bypassReason: 'normalized_too_short' };
  }

  const mathInfo = extractMathSignature(params.question);
  const queryTokens = tokenizeQuestion(normalizedQuestion);
  const canonicalHash = buildCanonicalHash({
    normalizedQuestion,
    mathSignature: mathInfo.signature,
    chapterId: params.chapterId,
    lessonId: params.lessonId,
    language: params.language,
  });

  const col = adminDb.collection(QA_MEMORY_COLLECTION);

  try {
    // ── Tier 1: Exact Canonical Hash Match ──
    const exactSnap = await col.where('canonicalHash', '==', canonicalHash).limit(5).get();
    const activeExact = exactSnap.docs
      .map((d) => ({ id: d.id, data: d.data() as Record<string, any> }))
      .filter((item) => item.data.status !== 'disabled')
      .sort((a, b) =>
        a.data.status === 'teacher_verified'
          ? -1
          : b.data.status === 'teacher_verified'
            ? 1
            : Number(b.data.hitCount || 0) - Number(a.data.hitCount || 0)
      );

    if (activeExact.length > 0) {
      const winner = activeExact[0];
      // Double-check math signature safety even on exact hash match
      if (
        (!mathInfo.hasMathTokens && !winner.data.hasMathTokens) ||
        mathInfo.signature === String(winner.data.mathSignature || '')
      ) {
        void recordCacheHit(winner.id, winner.data, params.lessonId);
        return {
          hit: true,
          bypassed: false,
          matchTier: 'exact',
          similarity: 1.0,
          entry: {
            ...toPublicEntry(winner.id, winner.data),
            structuredResponse: winner.data.structuredResponse || undefined,
          },
        };
      }
    }

    // ── Tier 2: Math-Guarded Semantic Match ──
    let candidateQuery: FirebaseFirestore.Query = col;
    if (params.lessonId) {
      candidateQuery = col.where('lessonId', '==', params.lessonId).limit(60);
    } else if (params.chapterId) {
      candidateQuery = col.where('chapterId', '==', params.chapterId).limit(60);
    } else {
      candidateQuery = col.where('language', '==', params.language).limit(60);
    }

    const candSnap = await candidateQuery.get();
    if (candSnap.empty) {
      return { hit: false, bypassed: false };
    }

    const matches: Array<{
      id: string;
      data: Record<string, any>;
      similarity: number;
      isVerified: boolean;
    }> = [];

    for (const doc of candSnap.docs) {
      const d = doc.data() as Record<string, any>;
      if (d.status === 'disabled') continue;
      if ((d.language === 'en' ? 'en' : 'ar') !== params.language) continue;

      const candHasMath = Boolean(d.hasMathTokens);
      const candMathSig = String(d.mathSignature || '');

      // HARD MATH SAFETY RULE:
      // If either incoming or cached question contains ANY math tokens,
      // their canonical math signatures MUST be an exact 100% match.
      if (mathInfo.hasMathTokens || candHasMath) {
        if (!mathInfo.hasMathTokens || !candHasMath || mathInfo.signature !== candMathSig) {
          continue;
        }
      }

      const candTokens: string[] = Array.isArray(d.questionTokens)
        ? d.questionTokens
        : tokenizeQuestion(String(d.normalizedQuestion || ''));

      const similarity = computeSemanticSimilarity({
        normA: normalizedQuestion,
        tokensA: queryTokens,
        normB: String(d.normalizedQuestion || ''),
        tokensB: candTokens,
        embeddingB: Array.isArray(d.embedding) ? d.embedding : undefined,
      });

      const threshold = mathInfo.hasMathTokens ? 0.94 : 0.90;
      if (similarity >= threshold) {
        matches.push({
          id: doc.id,
          data: d,
          similarity,
          isVerified: d.status === 'teacher_verified',
        });
      }
    }

    if (matches.length === 0) {
      return { hit: false, bypassed: false };
    }

    matches.sort((a, b) => {
      if (a.isVerified !== b.isVerified) return a.isVerified ? -1 : 1;
      return b.similarity - a.similarity || Number(b.data.hitCount || 0) - Number(a.data.hitCount || 0);
    });

    const best = matches[0];
    void recordCacheHit(best.id, best.data, params.lessonId);

    return {
      hit: true,
      bypassed: false,
      matchTier: 'semantic',
      similarity: best.similarity,
      entry: {
        ...toPublicEntry(best.id, best.data),
        structuredResponse: best.data.structuredResponse || undefined,
      },
    };
  } catch (err: any) {
    console.warn('[QaMemory] Lookup skipped due to error:', err?.code || err?.message || 'Error');
    return { hit: false, bypassed: false };
  }
}

async function recordCacheHit(
  entryId: string,
  existingData: Record<string, any>,
  lessonId?: string
): Promise<void> {
  if (!adminDb) return;
  try {
    const nowIso = new Date().toISOString();
    const tokensSaved = Number(existingData.tokensPerGeneration || DEFAULT_EST_TOKENS_PER_ANSWER);
    const nextHits = Number(existingData.hitCount || 1) + 1;
    const escalate = nextHits >= HIGH_DEMAND_REVIEW_THRESHOLD && !existingData.needsCurriculumReview;

    const updates: Record<string, any> = {
      hitCount: FieldValue.increment(1),
      estimatedTokensSaved: FieldValue.increment(tokensSaved),
      lastAskedAt: nowIso,
      updatedAt: nowIso,
    };
    if (escalate) {
      updates.needsCurriculumReview = true;
    }

    const batch = adminDb.batch();
    batch.update(adminDb.collection(QA_MEMORY_COLLECTION).doc(entryId), updates);

    // Feed recurring question frequency back into Miyar Cortex friction radar
    const targetLessonId = lessonId || existingData.lessonId;
    if (targetLessonId) {
      batch.set(
        adminDb.collection('cortex_content_friction').doc(`lesson_${targetLessonId}`.slice(0, 120)),
        {
          entityType: 'lesson',
          entityId: targetLessonId,
          ...(existingData.skillId ? { skillId: existingData.skillId } : {}),
          aiTutorEscalations: FieldValue.increment(1),
          confusionScore: FieldValue.increment(escalate ? 3 : 1),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    await batch.commit();
  } catch (err: any) {
    console.warn('[QaMemory] Failed to record hit:', err?.code || err?.message || 'Error');
  }
}

/**
 * Tier 3 asynchronous storage: persists a high-quality standalone Gemini response
 * into `cortex_qa_memory` without blocking the student's HTTP response.
 */
export async function storeQaMemoryAsync(params: {
  question: string;
  answerMarkdown: string;
  structuredResponse: Record<string, any>;
  chapterId?: string;
  chapterTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  language: 'ar' | 'en';
  tokensUsed?: number;
  conversationHistoryLength: number;
  hasImageAttachment: boolean;
  forceFresh?: boolean;
}): Promise<void> {
  if (!adminDb) return;

  const bypass = shouldBypassCache({
    message: params.question,
    conversationHistoryLength: params.conversationHistoryLength,
    hasImageAttachment: params.hasImageAttachment,
    // Allow forceFresh answers? Don't overwrite cache automatically when student asked for alt phrasing
    forceFresh: params.forceFresh,
  });
  if (bypass.bypass) return;

  const cleanAnswer = String(params.answerMarkdown || '').trim();
  if (cleanAnswer.length < MIN_CACHEABLE_ANSWER_LENGTH) return;

  const normalizedQuestion = normalizeArabicQuestion(params.question);
  if (normalizedQuestion.length < 4) return;

  try {
    const mathInfo = extractMathSignature(params.question);
    const tokens = tokenizeQuestion(normalizedQuestion);
    const canonicalHash = buildCanonicalHash({
      normalizedQuestion,
      mathSignature: mathInfo.signature,
      chapterId: params.chapterId,
      lessonId: params.lessonId,
      language: params.language,
    });

    const skillId = inferPrimarySkillId({
      chapterId: params.chapterId,
      chapterTitle: params.chapterTitle,
      lessonTitle: params.lessonTitle,
      text: params.question,
    });

    const nowIso = new Date().toISOString();
    const docId = canonicalHash.slice(0, 32);
    const docRef = adminDb.collection(QA_MEMORY_COLLECTION).doc(docId);

    const existing = await docRef.get();
    if (existing.exists) {
      // Never overwrite a teacher-verified golden answer with an auto-cached reply
      const cur = existing.data() || {};
      if (cur.status === 'teacher_verified' || cur.status === 'disabled') return;
      await docRef.update({
        hitCount: FieldValue.increment(1),
        lastAskedAt: nowIso,
        updatedAt: nowIso,
      });
      return;
    }

    const tokensPerGen =
      params.tokensUsed && params.tokensUsed > 100
        ? Math.round(params.tokensUsed)
        : estimateTokensFromText(cleanAnswer, params.structuredResponse);

    await docRef.set({
      canonicalHash,
      mathSignature: mathInfo.signature,
      hasMathTokens: mathInfo.hasMathTokens,
      originalQuestion: params.question.trim().slice(0, 1000),
      normalizedQuestion: normalizedQuestion.slice(0, 1000),
      questionTokens: tokens,
      answerMarkdown: cleanAnswer.slice(0, 12000),
      structuredResponse: {
        intent: params.structuredResponse?.intent || '',
        answer: cleanAnswer.slice(0, 12000),
        steps: Array.isArray(params.structuredResponse?.steps)
          ? params.structuredResponse.steps.slice(0, 12)
          : [],
        hints: Array.isArray(params.structuredResponse?.hints)
          ? params.structuredResponse.hints.slice(0, 5)
          : [],
        citations: Array.isArray(params.structuredResponse?.citations)
          ? params.structuredResponse.citations.slice(0, 6)
          : [],
        hasSufficientSources: params.structuredResponse?.hasSufficientSources !== false,
        insufficientSourceNotice: params.structuredResponse?.insufficientSourceNotice || '',
        whiteboardCommands: Array.isArray(params.structuredResponse?.whiteboardCommands)
          ? params.structuredResponse.whiteboardCommands.slice(0, 10)
          : [],
        graphSpec: params.structuredResponse?.graphSpec || null,
        comprehensionCheck: params.structuredResponse?.comprehensionCheck || null,
      },
      ...(params.chapterId ? { chapterId: params.chapterId } : {}),
      ...(params.chapterTitle ? { chapterTitle: params.chapterTitle } : {}),
      ...(params.lessonId ? { lessonId: params.lessonId } : {}),
      ...(params.lessonTitle ? { lessonTitle: params.lessonTitle } : {}),
      ...(skillId ? { skillId } : {}),
      language: params.language,
      hitCount: 1,
      uniqueStudentsCount: 1,
      estimatedTokensSaved: 0,
      tokensPerGeneration: tokensPerGen,
      status: 'auto_cached' as CortexQaMemoryStatus,
      needsCurriculumReview: false,
      createdAt: nowIso,
      lastAskedAt: nowIso,
      updatedAt: nowIso,
    });
  } catch (err: any) {
    console.warn('[QaMemory] Async store skipped:', err?.code || err?.message || 'Error');
  }
}

export async function listQaMemoryForAdmin(options?: {
  status?: string;
  search?: string;
  limit?: number;
}): Promise<{ summary: CortexQaMemorySummary; entries: CortexQaMemoryEntry[] }> {
  if (!adminDb) {
    throw new Error('Firestore Admin DB is unavailable');
  }

  const snap = await adminDb
    .collection(QA_MEMORY_COLLECTION)
    .limit(Math.min(300, Math.max(20, options?.limit || 200)))
    .get();

  const allEntries = snap.docs
    .map((d) => toPublicEntry(d.id, d.data() as Record<string, any>))
    .sort((a, b) => b.hitCount - a.hitCount || b.lastAskedAt.localeCompare(a.lastAskedAt));

  let totalHits = 0;
  let totalEstimatedTokensSaved = 0;
  let teacherVerifiedCount = 0;
  let needsReviewCount = 0;

  for (const e of allEntries) {
    totalHits += e.hitCount;
    totalEstimatedTokensSaved += e.estimatedTokensSaved;
    if (e.status === 'teacher_verified') teacherVerifiedCount += 1;
    if (e.needsCurriculumReview && e.status !== 'disabled') needsReviewCount += 1;
  }

  const totalSaved = allEntries.length;
  const repeatHits = Math.max(0, totalHits - totalSaved);
  const savingsRatioPct = totalHits > 0 ? Math.round((repeatHits / totalHits) * 100) : 0;

  const statusFilter = String(options?.status || 'all').trim();
  const searchTerm = normalizeArabicQuestion(String(options?.search || ''));

  const filtered = allEntries.filter((e) => {
    if (statusFilter === 'needs_review') {
      if (!e.needsCurriculumReview || e.status === 'disabled') return false;
    } else if (statusFilter !== 'all' && e.status !== statusFilter) {
      return false;
    }
    if (searchTerm.length >= 2) {
      const hay = `${e.normalizedQuestion} ${normalizeArabicQuestion(e.chapterTitle || '')} ${normalizeArabicQuestion(e.lessonTitle || '')}`;
      if (!hay.includes(searchTerm)) return false;
    }
    return true;
  });

  return {
    summary: {
      totalSaved,
      totalHits,
      repeatHits,
      totalEstimatedTokensSaved,
      savingsRatioPct,
      teacherVerifiedCount,
      needsReviewCount,
    },
    entries: filtered,
  };
}

export async function updateQaMemoryEntry(params: {
  id: string;
  answerMarkdown?: string;
  status?: CortexQaMemoryStatus;
  reviewerName?: string;
}): Promise<CortexQaMemoryEntry> {
  if (!adminDb) {
    throw new Error('Firestore Admin DB is unavailable');
  }

  const ref = adminDb.collection(QA_MEMORY_COLLECTION).doc(params.id);
  const snap = await ref.get();
  if (!snap.exists) {
    const err: any = new Error('QA memory entry not found');
    err.status = 404;
    throw err;
  }

  const existing = snap.data() as Record<string, any>;
  const nowIso = new Date().toISOString();
  const updates: Record<string, any> = { updatedAt: nowIso };

  if (typeof params.answerMarkdown === 'string' && params.answerMarkdown.trim().length > 0) {
    const cleanAnswer = params.answerMarkdown.trim().slice(0, 12000);
    updates.answerMarkdown = cleanAnswer;
    updates.structuredResponse = {
      ...(existing.structuredResponse || {}),
      answer: cleanAnswer,
    };
  }

  if (params.status) {
    updates.status = params.status;
    if (params.status === 'teacher_verified') {
      updates.verifiedByName = params.reviewerName || 'فريق مِعيار الأكاديمي';
      updates.needsCurriculumReview = false;
    }
    if (params.status === 'disabled') {
      updates.needsCurriculumReview = false;
    }
  }

  await ref.set(updates, { merge: true });
  return toPublicEntry(ref.id, { ...existing, ...updates });
}

export async function escalateQaMemoryToProposal(params: {
  id: string;
  reviewerRole: string;
}): Promise<{ entry: CortexQaMemoryEntry; proposal: CortexUpgradeProposal }> {
  if (!adminDb) {
    throw new Error('Firestore Admin DB is unavailable');
  }

  const ref = adminDb.collection(QA_MEMORY_COLLECTION).doc(params.id);
  const snap = await ref.get();
  if (!snap.exists) {
    const err: any = new Error('QA memory entry not found');
    err.status = 404;
    throw err;
  }

  const data = snap.data() as Record<string, any>;
  const targetType = data.lessonId ? 'lesson' : 'search_gap';
  const targetId = String(data.lessonId || ref.id);
  const targetTitle = String(data.lessonTitle || data.originalQuestion || 'سؤال متكرر').slice(0, 160);

  const proposal = await generateUpgradeProposalWithAi({
    targetType,
    targetId,
    targetTitle,
    skillId: data.skillId ? String(data.skillId) : undefined,
    metricsSnapshot: {
      aiTutorEscalations: Number(data.hitCount || 1),
      totalSearches: Number(data.hitCount || 1),
    },
    createdByRole: params.reviewerRole,
  });

  const nowIso = new Date().toISOString();
  await ref.set(
    {
      escalatedProposalId: proposal.id,
      needsCurriculumReview: false,
      updatedAt: nowIso,
    },
    { merge: true }
  );

  return {
    entry: toPublicEntry(ref.id, {
      ...data,
      escalatedProposalId: proposal.id,
      needsCurriculumReview: false,
      updatedAt: nowIso,
    }),
    proposal,
  };
}
