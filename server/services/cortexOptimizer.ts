import { Schema, ThinkingLevel, Type } from '@google/genai';
import { adminDb } from '../lib/firebaseAdmin';
import { generateStructuredWithGemini } from './aiEngine/geminiClient';
import {
  ERROR_DNA_TAXONOMY,
  ErrorDnaType,
  IRAQI_MATH_KNOWLEDGE_GRAPH,
  getSkillNode,
} from '../../src/lib/cortex/knowledgeGraph';
import type { StudentCognitiveProfile } from '../../src/lib/cortex/neuralEngine';
import type {
  ChapterErrorDnaRow,
  ChapterHeatmapCell,
  CortexInsightsResponse,
  CortexProposalContent,
  CortexProposalTargetType,
  CortexUpgradeProposal,
  CurriculumBottleneckItem,
  ErrorDnaPlatformStat,
  FocusHotspotItem,
  SearchSignalItem,
} from '../../src/types/cortex';

const CHAPTER_META: Record<1 | 2 | 3 | 4 | 5 | 6, { ar: string; en: string }> = {
  1: { ar: 'الأعداد المركبة', en: 'Complex Numbers' },
  2: { ar: 'القطوع المخروطية', en: 'Conic Sections' },
  3: { ar: 'التفاضل', en: 'Differentiation' },
  4: { ar: 'التكامل', en: 'Integration' },
  5: { ar: 'المعادلات التفاضلية', en: 'Differential Equations' },
  6: { ar: 'الهندسة الفضائية', en: 'Solid Geometry' },
};

const CHAPTER_NUMS: (1 | 2 | 3 | 4 | 5 | 6)[] = [1, 2, 3, 4, 5, 6];

const proposalResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: {
      type: Type.STRING,
      description: 'عنوان عربي مختصر ومهني لمقترح التطوير',
    },
    diagnosis: {
      type: Type.STRING,
      description: 'تشخيص علمي دقيق باللغة العربية يوضح سبب تعثّر الطلاب مستنداً للأرقام الفعلية',
    },
    improvedExplanationPatch: {
      type: Type.STRING,
      description: 'شرح بديل مبسّط مع تشبيه بصري واستخدام KaTeX بصيغة $...$ و $$...$$',
    },
    ministerialTrapWarning: {
      type: Type.OBJECT,
      properties: {
        trapTitle: { type: Type.STRING },
        wrongApproachLatex: { type: Type.STRING },
        rightApproachLatex: { type: Type.STRING },
        goldenRule: { type: Type.STRING },
      },
      required: ['trapTitle', 'wrongApproachLatex', 'rightApproachLatex', 'goldenRule'],
    },
    microDrillQuestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionText: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          correctAnswer: { type: Type.STRING },
          hint: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
        required: ['questionText', 'options', 'correctAnswer', 'hint', 'explanation'],
      },
    },
  },
  required: [
    'title',
    'diagnosis',
    'improvedExplanationPatch',
    'ministerialTrapWarning',
    'microDrillQuestions',
  ],
};

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function resolveEntityLabels(
  entityType: string,
  entityId: string,
  resolvedTitles: Map<string, string>,
  skillId?: string
): { title: string; chapterNumber?: number; chapterTitleAr?: string; chapterTitleEn?: string; skillTitleAr?: string; skillTitleEn?: string } {
  const node = skillId ? getSkillNode(skillId) : undefined;
  const fallbackTitle =
    resolvedTitles.get(`${entityType}:${entityId}`) ||
    (node ? node.titleAr : entityType === 'lesson' ? `درس (${entityId.slice(0, 12)})` : entityType === 'exam' ? `امتحان (${entityId.slice(0, 12)})` : `سؤال (${entityId.slice(0, 12)})`);

  return {
    title: fallbackTitle,
    chapterNumber: node?.chapterNumber,
    chapterTitleAr: node?.chapterTitleAr,
    chapterTitleEn: node?.chapterTitleEn,
    skillTitleAr: node?.titleAr,
    skillTitleEn: node?.titleEn,
  };
}

/**
 * Aggregates anonymized collective intelligence from:
 *  - cortex_content_friction (bottlenecks & focus hotspots)
 *  - cortex_search_signals (top demands & unmet zero-result gaps)
 *  - cortex_student_profiles (strictly anonymized chapter & Error DNA aggregates)
 *  - cortex_upgrade_proposals (self-healing human-in-the-loop queue)
 */
export async function computeCollectiveInsights(options?: {
  persistSnapshot?: boolean;
}): Promise<CortexInsightsResponse> {
  if (!adminDb) {
    throw new Error('Firestore Admin DB is unavailable');
  }

  const [frictionSnap, searchSnap, profilesSnap, proposalsSnap] = await Promise.all([
    adminDb.collection('cortex_content_friction').limit(200).get(),
    adminDb.collection('cortex_search_signals').limit(200).get(),
    adminDb.collection('cortex_student_profiles').limit(300).get(),
    adminDb.collection('cortex_upgrade_proposals').limit(60).get(),
  ]);

  // Collect up to 25 lesson/question IDs to resolve clean Arabic titles in one batched getAll call
  const lessonIds = new Set<string>();
  const questionIds = new Set<string>();
  const examIds = new Set<string>();

  const frictionRaw: Array<Record<string, any>> = frictionSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Record<string, any>),
  }));
  const sortedForLookup = [...frictionRaw].sort(
    (a, b) => safeNum(b.confusionScore) - safeNum(a.confusionScore)
  );

  for (const row of sortedForLookup.slice(0, 25)) {
    const eType = String(row.entityType || '');
    const eId = String(row.entityId || '');
    if (!eId) continue;
    if (eType === 'lesson' && lessonIds.size < 18) lessonIds.add(eId);
    else if ((eType === 'question' || eType === 'ministerial') && questionIds.size < 10) questionIds.add(eId);
    else if (eType === 'exam' && examIds.size < 6) examIds.add(eId);
  }

  const resolvedTitles = new Map<string, string>();
  const lookupRefs: Array<{ key: string; ref: FirebaseFirestore.DocumentReference }> = [];
  for (const id of lessonIds) {
    lookupRefs.push({ key: `lesson:${id}`, ref: adminDb.collection('lessons').doc(id) });
  }
  for (const id of questionIds) {
    lookupRefs.push({ key: `question:${id}`, ref: adminDb.collection('questions').doc(id) });
    lookupRefs.push({ key: `ministerial:${id}`, ref: adminDb.collection('questions').doc(id) });
  }
  for (const id of examIds) {
    lookupRefs.push({ key: `exam:${id}`, ref: adminDb.collection('exams').doc(id) });
  }

  if (lookupRefs.length > 0) {
    try {
      const uniqueRefsMap = new Map<string, FirebaseFirestore.DocumentReference>();
      for (const item of lookupRefs) {
        uniqueRefsMap.set(item.ref.path, item.ref);
      }
      const uniqueRefs = Array.from(uniqueRefsMap.values());
      const snaps = await adminDb.getAll(...uniqueRefs);
      const pathTitleMap = new Map<string, string>();
      for (const s of snaps) {
        if (!s.exists) continue;
        const data = s.data() || {};
        const t = String(
          data.title || data.topic || data.questionText || data.name || ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 90);
        if (t) pathTitleMap.set(s.ref.path, t);
      }
      for (const item of lookupRefs) {
        const found = pathTitleMap.get(item.ref.path);
        if (found) resolvedTitles.set(item.key, found);
      }
    } catch {
      // Non-fatal: fallback labels remain clean if title resolution fails
    }
  }

  // 1. Curriculum Bottlenecks & Focus Hotspots
  const chapterFrictionCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };

  const allFrictionItems: CurriculumBottleneckItem[] = frictionRaw.map((row) => {
    const entityType = (['lesson', 'question', 'ministerial', 'exam'].includes(row.entityType)
      ? row.entityType
      : 'lesson') as CurriculumBottleneckItem['entityType'];
    const entityId = String(row.entityId || row.id);
    const skillId = typeof row.skillId === 'string' ? row.skillId : undefined;
    const labels = resolveEntityLabels(entityType, entityId, resolvedTitles, skillId);

    if (labels.chapterNumber && chapterFrictionCounts[labels.chapterNumber] !== undefined) {
      chapterFrictionCounts[labels.chapterNumber] += safeNum(row.confusionScore) > 0 ? 1 : 0;
    }

    const attempts = safeNum(row.attemptsCount);
    const wrong = safeNum(row.wrongAttempts);
    const rereads = safeNum(row.rereadEvents);
    const dwellMs = safeNum(row.totalDwellMs);
    const hesitationMs = safeNum(row.totalHesitationMs);

    return {
      docId: row.id,
      entityType,
      entityId,
      title: labels.title,
      skillId,
      skillTitleAr: labels.skillTitleAr,
      skillTitleEn: labels.skillTitleEn,
      chapterNumber: labels.chapterNumber,
      chapterTitleAr: labels.chapterTitleAr,
      chapterTitleEn: labels.chapterTitleEn,
      confusionScore: Math.round(safeNum(row.confusionScore)),
      rereadEvents: rereads,
      totalScrollBacks: safeNum(row.totalScrollBacks),
      avgDwellSec: rereads > 0 ? Math.round(dwellMs / rereads / 1000) : 0,
      aiTutorEscalations: safeNum(row.aiTutorEscalations),
      attemptsCount: attempts,
      wrongAttempts: wrong,
      wrongRatePct: attempts > 0 ? Math.round((wrong / attempts) * 100) : 0,
      hintUses: safeNum(row.hintUses),
      avgHesitationSec: attempts > 0 ? Math.round(hesitationMs / attempts / 1000) : 0,
      examDropOffs: safeNum(row.examDropOffs),
      totalActiveSeconds: safeNum(row.totalActiveSeconds),
      updatedAt: String(row.updatedAt || ''),
    };
  });

  const bottlenecks = [...allFrictionItems]
    .filter((i) => i.confusionScore > 0 || i.wrongAttempts > 0 || i.aiTutorEscalations > 0 || i.rereadEvents > 0)
    .sort((a, b) => b.confusionScore - a.confusionScore || b.wrongRatePct - a.wrongRatePct)
    .slice(0, 20);

  const focusHotspots: FocusHotspotItem[] = [...allFrictionItems]
    .filter((i) => i.totalActiveSeconds > 0 || i.attemptsCount > 0)
    .sort((a, b) => b.totalActiveSeconds - a.totalActiveSeconds || b.attemptsCount - a.attemptsCount)
    .slice(0, 12)
    .map((i) => ({
      docId: i.docId,
      entityType: i.entityType,
      entityId: i.entityId,
      title: i.title,
      chapterNumber: i.chapterNumber,
      chapterTitleAr: i.chapterTitleAr,
      chapterTitleEn: i.chapterTitleEn,
      totalActiveSeconds: i.totalActiveSeconds,
      rereadEvents: i.rereadEvents,
      attemptsCount: i.attemptsCount,
    }));

  // 2. Search Signals & Unmet Search Gaps
  const searchItems: SearchSignalItem[] = searchSnap.docs
    .map((d): SearchSignalItem => {
      const row = d.data() || {};
      const totalSearches = safeNum(row.totalSearches);
      const zeroResultCount = safeNum(row.zeroResultCount);
      const clickCount = safeNum(row.clickCount);
      const noClickCount = safeNum(row.noClickCount);
      const hasSearchGap = Boolean(row.hasSearchGap || zeroResultCount > 0);
      const gapRatio = totalSearches > 0 ? zeroResultCount / totalSearches : zeroResultCount > 0 ? 1 : 0;
      const language: 'ar' | 'en' = row.language === 'en' ? 'en' : 'ar';
      const gapSeverity: 'high' | 'medium' | 'low' =
        zeroResultCount >= 5 || gapRatio >= 0.65
          ? 'high'
          : zeroResultCount >= 2 || gapRatio >= 0.35
            ? 'medium'
            : 'low';

      return {
        docId: d.id,
        query: String(row.query || row.normalizedQuery || '').slice(0, 100),
        language,
        totalSearches,
        zeroResultCount,
        clickCount,
        noClickCount,
        hasSearchGap,
        gapSeverity,
        lastSeenAt: String(row.lastSeenAt || ''),
      };
    })
    .filter((s) => s.query.length >= 2);

  const topSearches = [...searchItems]
    .sort((a, b) => b.totalSearches + b.clickCount - (a.totalSearches + a.clickCount))
    .slice(0, 20);

  const unmetSearchGaps = [...searchItems]
    .filter((s) => s.hasSearchGap || (s.totalSearches >= 2 && s.clickCount === 0))
    .sort((a, b) => b.zeroResultCount - a.zeroResultCount || b.noClickCount - a.noClickCount || b.totalSearches - a.totalSearches)
    .slice(0, 20);

  // 3. Anonymized Cognitive Profile Aggregation (ZERO student UIDs/names/emails!)
  const chapterAgg = CHAPTER_NUMS.reduce(
    (acc, ch) => {
      acc[ch] = {
        readinessSum: 0,
        masterySum: 0,
        retentionSum: 0,
        count: 0,
        errorCounts: {} as Partial<Record<ErrorDnaType, number>>,
      };
      return acc;
    },
    {} as Record<
      1 | 2 | 3 | 4 | 5 | 6,
      {
        readinessSum: number;
        masterySum: number;
        retentionSum: number;
        count: number;
        errorCounts: Partial<Record<ErrorDnaType, number>>;
      }
    >
  );

  const globalErrorCounts: Partial<Record<ErrorDnaType, number>> = {};
  let trackedProfiles = 0;
  let readinessScoreSum = 0;
  let readinessLowSum = 0;
  let readinessHighSum = 0;
  let totalInteractions = 0;

  for (const doc of profilesSnap.docs) {
    const profile = doc.data() as StudentCognitiveProfile;
    if (!profile || safeNum(profile.totalInteractions) < 1) continue;

    trackedProfiles += 1;
    totalInteractions += safeNum(profile.totalInteractions);

    if (profile.predictedMinisterialScore) {
      readinessScoreSum += safeNum(profile.predictedMinisterialScore.score);
      readinessLowSum += safeNum(profile.predictedMinisterialScore.low);
      readinessHighSum += safeNum(profile.predictedMinisterialScore.high);

      for (const ch of profile.predictedMinisterialScore.chapterScores || []) {
        const chNum = ch.chapterNumber as 1 | 2 | 3 | 4 | 5 | 6;
        if (!chapterAgg[chNum]) continue;
        if (safeNum(ch.trackedSkills) > 0) {
          chapterAgg[chNum].readinessSum += safeNum(ch.readiness);
          chapterAgg[chNum].masterySum += safeNum(ch.masteryAvg) * 100;
          chapterAgg[chNum].retentionSum += safeNum(ch.retentionAvg) * 100;
          chapterAgg[chNum].count += 1;
        }
      }
    }

    // Aggregate global Error DNA counts
    for (const [dnaKey, count] of Object.entries(profile.errorDnaCounts || {})) {
      const k = dnaKey as ErrorDnaType;
      const c = safeNum(count);
      if (c > 0 && ERROR_DNA_TAXONOMY[k]) {
        globalErrorCounts[k] = (globalErrorCounts[k] || 0) + c;
      }
    }

    // Attribute root-cause weaknesses' primaryErrorDna to their Iraqi Math chapter
    for (const weak of profile.rootCauseWeaknesses || []) {
      const node = getSkillNode(weak.skillId);
      const chNum = node?.chapterNumber;
      const dna = weak.primaryErrorDna;
      if (chNum && dna && ERROR_DNA_TAXONOMY[dna] && chapterAgg[chNum]) {
        chapterAgg[chNum].errorCounts[dna] = (chapterAgg[chNum].errorCounts[dna] || 0) + 1;
      }
    }
  }

  const chapterHeatmap: ChapterHeatmapCell[] = CHAPTER_NUMS.map((chNum) => {
    const agg = chapterAgg[chNum];
    const topErrEntry = (Object.entries(agg.errorCounts) as Array<[ErrorDnaType, number]>)
      .sort((a, b) => b[1] - a[1])[0];
    const topErrMeta = topErrEntry ? ERROR_DNA_TAXONOMY[topErrEntry[0]] : undefined;

    return {
      chapterNumber: chNum,
      titleAr: CHAPTER_META[chNum].ar,
      titleEn: CHAPTER_META[chNum].en,
      avgReadiness: agg.count > 0 ? Math.round(agg.readinessSum / agg.count) : 0,
      avgMasteryPct: agg.count > 0 ? Math.round(agg.masterySum / agg.count) : 0,
      avgRetentionPct: agg.count > 0 ? Math.round(agg.retentionSum / agg.count) : 0,
      trackedProfiles: agg.count,
      frictionCount: chapterFrictionCounts[chNum] || 0,
      ...(topErrEntry && topErrMeta
        ? {
            topErrorDna: {
              type: topErrEntry[0],
              labelAr: topErrMeta.labelAr,
              labelEn: topErrMeta.labelEn,
              count: topErrEntry[1],
            },
          }
        : {}),
    };
  });

  const totalErrorEvents = Object.values(globalErrorCounts).reduce((s, v) => s + safeNum(v), 0);
  const errorDnaBreakdown: ErrorDnaPlatformStat[] = (
    Object.entries(globalErrorCounts) as Array<[ErrorDnaType, number]>
  )
    .filter(([k, count]) => count > 0 && Boolean(ERROR_DNA_TAXONOMY[k]))
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => {
      const meta = ERROR_DNA_TAXONOMY[type];
      return {
        type,
        labelAr: meta.labelAr,
        labelEn: meta.labelEn,
        count,
        sharePct: totalErrorEvents > 0 ? Math.round((count / totalErrorEvents) * 100) : 0,
        remediationHintAr: meta.remediationHintAr,
        remediationHintEn: meta.remediationHintEn,
      };
    });

  const chapterErrorDnaMatrix: ChapterErrorDnaRow[] = CHAPTER_NUMS.map((chNum) => {
    const entries = (Object.entries(chapterAgg[chNum].errorCounts) as Array<[ErrorDnaType, number]>)
      .filter(([k, c]) => c > 0 && Boolean(ERROR_DNA_TAXONOMY[k]))
      .sort((a, b) => b[1] - a[1]);
    return {
      chapterNumber: chNum,
      titleAr: CHAPTER_META[chNum].ar,
      titleEn: CHAPTER_META[chNum].en,
      totalErrors: entries.reduce((sum, [, c]) => sum + c, 0),
      topTraps: entries.slice(0, 3).map(([type, count]) => ({
        type,
        labelAr: ERROR_DNA_TAXONOMY[type].labelAr,
        labelEn: ERROR_DNA_TAXONOMY[type].labelEn,
        count,
      })),
    };
  });

  // 4. Upgrade Proposals Queue
  const proposals: CortexUpgradeProposal[] = proposalsSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<CortexUpgradeProposal, 'id'>) }))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  const generatedAt = new Date().toISOString();
  const payload: CortexInsightsResponse = {
    generatedAt,
    summary: {
      trackedStudentProfiles: trackedProfiles,
      avgPredictedReadiness: trackedProfiles > 0 ? Math.round(readinessScoreSum / trackedProfiles) : 0,
      avgReadinessLow: trackedProfiles > 0 ? Math.round(readinessLowSum / trackedProfiles) : 0,
      avgReadinessHigh: trackedProfiles > 0 ? Math.round(readinessHighSum / trackedProfiles) : 0,
      totalBottlenecks: bottlenecks.length,
      unmetSearchGapsCount: unmetSearchGaps.length,
      pendingProposalsCount: proposals.filter((p) => p.status === 'pending').length,
      appliedProposalsCount: proposals.filter((p) => p.status === 'applied' || p.status === 'approved').length,
      totalRecordedInteractions: totalInteractions,
    },
    chapterHeatmap,
    errorDnaBreakdown,
    chapterErrorDnaMatrix,
    bottlenecks,
    topSearches,
    unmetSearchGaps,
    focusHotspots,
    proposals,
  };

  if (options?.persistSnapshot) {
    await adminDb
      .collection('cortex_collective_snapshots')
      .doc('latest')
      .set(
        {
          generatedAt,
          summary: payload.summary,
          chapterHeatmap: payload.chapterHeatmap,
          errorDnaBreakdown: payload.errorDnaBreakdown,
          bottlenecksCount: bottlenecks.length,
          unmetSearchGapsCount: unmetSearchGaps.length,
        },
        { merge: true }
      );
  }

  return payload;
}

/**
 * Generates an Iraqi 6th Scientific Math Arabic + KaTeX curriculum upgrade proposal
 * grounded in real friction metrics using the existing Gemini backend service.
 */
export async function generateUpgradeProposalWithAi(params: {
  targetType: CortexProposalTargetType;
  targetId: string;
  targetTitle: string;
  skillId?: string;
  metricsSnapshot: CortexUpgradeProposal['metricsSnapshot'];
  createdByRole: string;
}): Promise<CortexUpgradeProposal> {
  if (!adminDb) {
    throw new Error('Firestore Admin DB is unavailable');
  }

  const node = params.skillId ? getSkillNode(params.skillId) : undefined;
  let lessonExcerpt = '';

  if (params.targetType === 'lesson' && params.targetId) {
    try {
      const lessonSnap = await adminDb.collection('lessons').doc(params.targetId).get();
      if (lessonSnap.exists) {
        const d = lessonSnap.data() || {};
        lessonExcerpt = String(
          d.structuredContent?.coreConcept ||
            d.structuredContent?.detailedExplanation ||
            d.content ||
            d.description ||
            ''
        ).slice(0, 1800);
      }
    } catch {
      lessonExcerpt = '';
    }
  }

  const metricsSummary = JSON.stringify(params.metricsSnapshot);
  const systemInstruction = `أنت كبير مهندسي المناهج في منصة «مِعيار» لرياضيات السادس الإعدادي العلمي (المنهج العراقي الرسمي).
مهمتك: توليد مقترح تطوير منهجي ذاتي (Self-Healing Curriculum Patch) عالي الدقة باللغة العربية الأكاديمية الواضحة مع صياغة رياضية قياسية باستخدام KaTeX ($...$ و $$...$$).

القواعد الإلزامية:
1. التزم حصراً بالمنهج العراقي الرسمي للسادس العلمي (الأعداد المركبة، القطوع المخروطية، التفاضل، التكامل، المعادلات التفاضلية، الهندسة الفضائية).
2. استند في التشخيص (diagnosis) مباشرة إلى الأرقام الفعلية المرسلة دون اختلاق إحصائيات.
3. اجعل improvedExplanationPatch شرحاً بديلاً مبسطاً + تشبيهاً بصرياً يسهل فهمه من أول قراءة.
4. ضع في ministerialTrapWarning الفخ الوزاري الأخطر مع مقارنة واضحة بين الخطأ والصواب بصيغة LaTeX.
5. أنتج بالضبط سؤالين قصيرين مستهدفين في microDrillQuestions، لكل سؤال 4 خيارات متقنة، وإجابة صحيحة مطابقة حرفياً لأحد الخيارات، وتلميح وتفسير مختصر.`;

  const userPrompt = `نوع الهدف: ${params.targetType === 'search_gap' ? 'فجوة بحث غير مغطاة' : params.targetType === 'lesson' ? 'اختناق في درس منهجي' : 'اختناق في سؤال'}
عنوان الهدف: ${params.targetTitle}
${node ? `المهارة المرتبطة: ${node.titleAr} — ${node.chapterTitleAr}` : ''}
المؤشرات السلوكية الفعلية: ${metricsSummary}
${lessonExcerpt ? `مقتطف من الشرح الحالي للدرس:\n${lessonExcerpt}` : 'لا يوجد شرح حالي مرفوع — اقترح محتوى تأسيسياً جديداً.'}

أنتج مقترح التطوير الكامل بصيغة JSON المطلوبة.`;

  const result = await generateStructuredWithGemini<CortexProposalContent>({
    systemInstruction,
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    responseSchema: proposalResponseSchema,
    thinkingLevel: ThinkingLevel.LOW,
    timeoutMs: 50000,
  });

  const aiData = result.data;
  const microDrills = Array.isArray(aiData.microDrillQuestions)
    ? aiData.microDrillQuestions.slice(0, 2).map((q) => ({
        questionText: String(q.questionText || '').trim(),
        options: Array.isArray(q.options) ? q.options.map((o) => String(o || '').trim()).filter(Boolean) : [],
        correctAnswer: String(q.correctAnswer || '').trim(),
        hint: String(q.hint || '').trim(),
        explanation: String(q.explanation || '').trim(),
      }))
    : [];

  const nowIso = new Date().toISOString();
  const docRef = adminDb.collection('cortex_upgrade_proposals').doc();

  const proposalRecord: Omit<CortexUpgradeProposal, 'id'> = {
    targetType: params.targetType,
    targetId: params.targetId,
    targetTitle: params.targetTitle,
    ...(params.skillId ? { skillId: params.skillId } : {}),
    ...(node ? { chapterNumber: node.chapterNumber, chapterTitleAr: node.chapterTitleAr, chapterTitleEn: node.chapterTitleEn } : {}),
    title: String(aiData.title || `مقترح تطوير: ${params.targetTitle}`).trim(),
    diagnosis: String(aiData.diagnosis || '').trim(),
    improvedExplanationPatch: String(aiData.improvedExplanationPatch || '').trim(),
    ministerialTrapWarning: {
      trapTitle: String(aiData.ministerialTrapWarning?.trapTitle || '').trim(),
      wrongApproachLatex: String(aiData.ministerialTrapWarning?.wrongApproachLatex || '').trim(),
      rightApproachLatex: String(aiData.ministerialTrapWarning?.rightApproachLatex || '').trim(),
      goldenRule: String(aiData.ministerialTrapWarning?.goldenRule || '').trim(),
    },
    microDrillQuestions: microDrills,
    metricsSnapshot: params.metricsSnapshot,
    status: 'pending',
    createdAt: nowIso,
    createdByRole: params.createdByRole,
    updatedAt: nowIso,
    modelUsed: result.modelUsed,
  };

  await docRef.set(proposalRecord);

  return {
    id: docRef.id,
    ...proposalRecord,
  };
}

/**
 * Applies an approved upgrade proposal to the live lesson document in Firestore
 * (admin / super_admin only — caller enforces RBAC).
 */
export async function applyProposalToCurriculum(params: {
  proposalId: string;
  reviewerRole: string;
  editedContent?: Partial<CortexProposalContent>;
}): Promise<CortexUpgradeProposal> {
  if (!adminDb) {
    throw new Error('Firestore Admin DB is unavailable');
  }

  const propRef = adminDb.collection('cortex_upgrade_proposals').doc(params.proposalId);
  const propSnap = await propRef.get();
  if (!propSnap.exists) {
    const err: any = new Error('Proposal not found');
    err.status = 404;
    throw err;
  }

  const existing = propSnap.data() as Omit<CortexUpgradeProposal, 'id'>;
  const nowIso = new Date().toISOString();

  const merged: Omit<CortexUpgradeProposal, 'id'> = {
    ...existing,
    ...(params.editedContent?.title ? { title: params.editedContent.title.trim() } : {}),
    ...(params.editedContent?.diagnosis ? { diagnosis: params.editedContent.diagnosis.trim() } : {}),
    ...(params.editedContent?.improvedExplanationPatch
      ? { improvedExplanationPatch: params.editedContent.improvedExplanationPatch.trim() }
      : {}),
    ...(params.editedContent?.ministerialTrapWarning
      ? { ministerialTrapWarning: params.editedContent.ministerialTrapWarning }
      : {}),
    ...(Array.isArray(params.editedContent?.microDrillQuestions)
      ? { microDrillQuestions: params.editedContent.microDrillQuestions.slice(0, 2) }
      : {}),
    updatedAt: nowIso,
    reviewedByRole: params.reviewerRole,
    reviewedAt: nowIso,
  };

  let appliedToLessonId: string | undefined;

  if (existing.targetType === 'lesson' && existing.targetId) {
    const lessonRef = adminDb.collection('lessons').doc(existing.targetId);
    const lessonSnap = await lessonRef.get();

    if (lessonSnap.exists) {
      const lessonData = lessonSnap.data() || {};
      const currentStructured = lessonData.structuredContent || {};
      const currentLevels = currentStructured.explanationLevels || {};
      const existingTraps = Array.isArray(currentStructured.ministerialTraps)
        ? currentStructured.ministerialTraps
        : [];
      const existingQuiz = Array.isArray(currentStructured.miniQuiz)
        ? currentStructured.miniQuiz
        : [];

      const nextTraps = merged.ministerialTrapWarning?.trapTitle
        ? [...existingTraps, merged.ministerialTrapWarning]
        : existingTraps;

      const nextQuiz =
        merged.microDrillQuestions.length > 0
          ? [...existingQuiz, ...merged.microDrillQuestions]
          : existingQuiz;

      const updatedStructured = {
        ...currentStructured,
        explanationLevels: {
          quick: currentLevels.quick || '',
          simplified: merged.improvedExplanationPatch || currentLevels.simplified || '',
          detailed: currentLevels.detailed || '',
          advanced: currentLevels.advanced || '',
        },
        ministerialTraps: nextTraps,
        miniQuiz: nextQuiz,
      };

      const batch = adminDb.batch();
      batch.set(
        lessonRef,
        {
          structuredContent: updatedStructured,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      appliedToLessonId = existing.targetId;
      merged.status = 'applied';
      merged.appliedToLessonId = appliedToLessonId;
      batch.set(propRef, merged, { merge: true });
      await batch.commit();

      return { id: propRef.id, ...merged };
    }
  }

  // Search gaps or non-existent target docs are marked approved so staff can promote them in Content Studio
  merged.status = 'approved';
  await propRef.set(merged, { merge: true });
  return { id: propRef.id, ...merged };
}

/**
 * Generates strictly anonymized JSONL interaction sequences ready for PyTorch/ONNX
 * Deep Knowledge Tracing (DKT / SAINT+) training.
 */
export async function buildAnonymizedDktJsonl(maxRows = 5000): Promise<{
  jsonl: string;
  rowCount: number;
}> {
  if (!adminDb) {
    throw new Error('Firestore Admin DB is unavailable');
  }

  const safeLimit = Math.min(Math.max(10, maxRows), 5000);
  const snap = await adminDb
    .collection('cortex_events')
    .where('type', '==', 'question_attempt_signal')
    .limit(safeLimit)
    .get();

  const records = snap.docs
    .map((doc) => {
      const d = doc.data() || {};
      const p = d.payload || {};
      const skillId = typeof p.skillId === 'string' && p.skillId ? p.skillId : 'unknown';
      const node = getSkillNode(skillId);
      return {
        studentHash: String(d.actorHash || 'anon'),
        timestamp: safeNum(d.clientTs, Date.parse(String(d.serverTs || '')) || 0),
        skillId,
        chapterNumber: node?.chapterNumber ?? null,
        prerequisites: node ? node.prerequisites : [],
        isCorrect: p.isCorrect === true ? 1 : 0,
        hesitationMs: Math.max(0, Math.round(safeNum(p.hesitationMs))),
        hintUsed: p.hintUsed === true ? 1 : 0,
        errorDna: typeof p.errorDna === 'string' ? p.errorDna : null,
      };
    })
    .sort((a, b) => a.studentHash.localeCompare(b.studentHash) || a.timestamp - b.timestamp);

  const jsonl = records.map((r) => JSON.stringify(r)).join('\n');
  return { jsonl, rowCount: records.length };
}

export { IRAQI_MATH_KNOWLEDGE_GRAPH };
