import express from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '../lib/firebaseAdmin';
import { createRateLimiter, extractClientIp } from '../middleware/security';
import {
  ERROR_DNA_VALUES,
  ErrorDnaType,
  getSkillNode,
} from '../../src/lib/cortex/knowledgeGraph';
import {
  CortexInteractionInput,
  StudentCognitiveProfile,
  applyInteractionToProfile,
} from '../../src/lib/cortex/neuralEngine';
import {
  AuthenticatedRequest,
  authenticateFirebaseUser,
  requireRoles,
} from '../middleware/auth';
import {
  applyProposalToCurriculum,
  buildAnonymizedDktJsonl,
  computeCollectiveInsights,
  generateUpgradeProposalWithAi,
} from '../services/cortexOptimizer';
import { AiEngineError } from '../services/aiEngine/geminiClient';
import {
  escalateQaMemoryToProposal,
  listQaMemoryForAdmin,
  updateQaMemoryEntry,
} from '../services/qaMemoryService';

export const cortexRouter = express.Router();

const CORTEX_PROFILES_COLLECTION = 'cortex_student_profiles';
const STAFF_PROFILE_READ_ROLES = new Set(['teacher', 'admin', 'super_admin']);

const EPHEMERAL_FALLBACK_SALT = crypto.randomBytes(32).toString('hex');
const CORTEX_ANON_SALT = process.env.CORTEX_ANON_SALT || EPHEMERAL_FALLBACK_SALT;

const SAFE_ID_RE = /^[a-zA-Z0-9_:\-]{1,80}$/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_OR_LONG_NUM_RE = /(?:\+?\d[\d\s()-]{6,}\d)/g;

const cortexRateLimiter = createRateLimiter({
  name: 'cortex_events',
  windowMs: 60_000,
  maxRequests: 60,
  message: 'تم تجاوز معدل إرسال إشارات التعلم مؤقتاً.',
  keyGenerator: (req) => `cortex:${extractClientIp(req)}`,
});

const safeIdSchema = z.string().trim().min(1).max(80).regex(SAFE_ID_RE);
const errorDnaSchema = z.enum(ERROR_DNA_VALUES as unknown as [string, ...string[]]);

const searchQueryEventSchema = z.object({
  type: z.literal('search_query'),
  clientTs: z.number().finite().int().positive().max(4_102_444_800_000),
  payload: z.object({
    query: z.string().trim().min(2).max(120),
    resultCount: z.number().finite().int().min(0).max(10_000),
    clickedResultId: safeIdSchema.optional(),
    clickedResultType: z.enum(['lesson', 'question', 'ministerial', 'flashcard']).optional(),
    language: z.enum(['ar', 'en']).optional(),
  }),
});

const lessonRereadEventSchema = z.object({
  type: z.literal('lesson_section_reread'),
  clientTs: z.number().finite().int().positive().max(4_102_444_800_000),
  payload: z.object({
    lessonId: safeIdSchema,
    chapterId: safeIdSchema.optional(),
    skillId: safeIdSchema.optional(),
    sectionIndex: z.number().finite().int().min(0).max(50),
    dwellMs: z.number().finite().int().min(0).max(3_600_000),
    scrollBackCount: z.number().finite().int().min(0).max(500),
  }),
});

const questionAttemptEventSchema = z.object({
  type: z.literal('question_attempt_signal'),
  clientTs: z.number().finite().int().positive().max(4_102_444_800_000),
  payload: z.object({
    questionId: safeIdSchema,
    skillId: safeIdSchema.optional(),
    isCorrect: z.boolean(),
    hesitationMs: z.number().finite().int().min(0).max(3_600_000),
    totalTimeMs: z.number().finite().int().min(0).max(7_200_000),
    hintUsed: z.boolean(),
    errorDna: errorDnaSchema.optional(),
    source: z.enum(['question_view', 'exam']).optional(),
  }),
});

const aiTutorTopicEventSchema = z.object({
  type: z.literal('ai_tutor_topic_signal'),
  clientTs: z.number().finite().int().positive().max(4_102_444_800_000),
  payload: z.object({
    lessonId: safeIdSchema.optional(),
    chapterId: safeIdSchema.optional(),
    skillId: safeIdSchema.optional(),
    topicCluster: z.string().trim().min(2).max(80).regex(/^[a-zA-Z0-9_\-:\u0600-\u06FF\s]{2,80}$/),
    confusionLevel: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    teachingMode: z.string().trim().max(40).regex(/^[a-zA-Z0-9_\-]{1,40}$/).optional(),
  }),
});

const examFrictionEventSchema = z.object({
  type: z.literal('exam_friction_signal'),
  clientTs: z.number().finite().int().positive().max(4_102_444_800_000),
  payload: z.object({
    examId: safeIdSchema,
    droppedAtQuestionIndex: z.number().finite().int().min(0).max(500),
    totalQuestions: z.number().finite().int().min(0).max(500),
    timeRemainingSec: z.number().finite().int().min(0).max(86_400),
    answeredCount: z.number().finite().int().min(0).max(500),
    markedCount: z.number().finite().int().min(0).max(500),
  }),
});

const focusHotspotEventSchema = z.object({
  type: z.literal('focus_hotspot'),
  clientTs: z.number().finite().int().positive().max(4_102_444_800_000),
  payload: z.object({
    entityType: z.enum(['lesson', 'question', 'ministerial']),
    entityId: safeIdSchema,
    skillId: safeIdSchema.optional(),
    activeSeconds: z.number().finite().int().min(1).max(7_200),
  }),
});

const cortexEventSchema = z.discriminatedUnion('type', [
  searchQueryEventSchema,
  lessonRereadEventSchema,
  questionAttemptEventSchema,
  aiTutorTopicEventSchema,
  examFrictionEventSchema,
  focusHotspotEventSchema,
]);

const batchPayloadSchema = z.object({
  sessionId: z.string().trim().min(4).max(80).regex(/^[a-zA-Z0-9_\-]{4,80}$/).optional(),
  events: z.array(cortexEventSchema).min(1).max(30),
  // Optional bearer fallback exclusively for navigator.sendBeacon unload payloads (verified & never persisted)
  authToken: z.string().min(20).max(4096).optional(),
});

function scrubQuery(raw: string): string {
  return raw
    .replace(EMAIL_RE, '[redacted]')
    .replace(PHONE_OR_LONG_NUM_RE, (match) => {
      const digitsOnly = match.replace(/\D/g, '');
      return digitsOnly.length >= 7 ? '[redacted]' : match;
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

function hashId(value: string, len = 24): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, len);
}

function anonymizeActor(uid: string): string {
  return crypto.createHmac('sha256', CORTEX_ANON_SALT).update(uid).digest('hex').slice(0, 24);
}

/**
 * POST /api/cortex/events
 * Accepts up to 30 validated, anonymized behavioral telemetry events per batch.
 * Persists raw sequence events in `cortex_events` and updates lightweight aggregates in
 * `cortex_search_signals` and `cortex_content_friction` atomically.
 */
cortexRouter.post('/events', cortexRateLimiter, async (req, res) => {
  if (!adminAuth || !adminDb) {
    return res.status(503).json({
      error: 'Cortex telemetry storage is temporarily unavailable',
      code: 'CORTEX_UNAVAILABLE',
    });
  }

  const parsed = batchPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Invalid telemetry batch payload',
      code: 'INVALID_CORTEX_BATCH',
    });
  }

  // Resolve Firebase ID token from Authorization header (primary) or sendBeacon payload fallback
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const idToken = bearerToken || parsed.data.authToken || '';

  if (!idToken) {
    return res.status(401).json({
      error: 'Authentication required',
      code: 'MISSING_TOKEN',
    });
  }

  let verifiedUid: string;
  let actorHash: string;
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    verifiedUid = decoded.uid;
    actorHash = anonymizeActor(decoded.uid);
  } catch {
    return res.status(401).json({
      error: 'Invalid or expired authentication token',
      code: 'INVALID_TOKEN',
    });
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dateKey = nowIso.slice(0, 10);
  const sessionId = parsed.data.sessionId || 'ephemeral';

  const batch = adminDb.batch();
  const eventsCol = adminDb.collection('cortex_events');
  const searchCol = adminDb.collection('cortex_search_signals');
  const frictionCol = adminDb.collection('cortex_content_friction');

  // Coalesce per-document aggregate increments inside the batch to prevent duplicate updates
  const searchUpdates = new Map<
    string,
    {
      query: string;
      normalizedQuery: string;
      language: 'ar' | 'en';
      totalSearches: number;
      zeroResultCount: number;
      clickCount: number;
      noClickCount: number;
    }
  >();

  const frictionUpdates = new Map<
    string,
    {
      entityType: 'lesson' | 'question' | 'ministerial' | 'exam';
      entityId: string;
      skillId?: string;
      rereadEvents: number;
      totalScrollBacks: number;
      totalDwellMs: number;
      attemptsCount: number;
      wrongAttempts: number;
      hintUses: number;
      totalHesitationMs: number;
      aiTutorEscalations: number;
      examDropOffs: number;
      totalActiveSeconds: number;
      confusionScoreDelta: number;
    }
  >();

  const getFrictionBucket = (
    entityType: 'lesson' | 'question' | 'ministerial' | 'exam',
    entityId: string,
    skillId?: string
  ) => {
    const docId = `${entityType}_${entityId}`.slice(0, 120);
    let bucket = frictionUpdates.get(docId);
    if (!bucket) {
      bucket = {
        entityType,
        entityId,
        ...(skillId ? { skillId } : {}),
        rereadEvents: 0,
        totalScrollBacks: 0,
        totalDwellMs: 0,
        attemptsCount: 0,
        wrongAttempts: 0,
        hintUses: 0,
        totalHesitationMs: 0,
        aiTutorEscalations: 0,
        examDropOffs: 0,
        totalActiveSeconds: 0,
        confusionScoreDelta: 0,
      };
      frictionUpdates.set(docId, bucket);
    } else if (!bucket.skillId && skillId) {
      bucket.skillId = skillId;
    }
    return bucket;
  };

  const profileInteractions: CortexInteractionInput[] = [];
  let acceptedCount = 0;

  for (const ev of parsed.data.events) {
    let sanitizedPayload: Record<string, unknown>;

    if (ev.type === 'search_query') {
      const cleanQuery = scrubQuery(ev.payload.query);
      if (cleanQuery.length < 2) continue;
      const normalized = cleanQuery.toLowerCase();
      sanitizedPayload = {
        query: cleanQuery,
        normalizedQuery: normalized,
        resultCount: ev.payload.resultCount,
        ...(ev.payload.clickedResultId ? { clickedResultId: ev.payload.clickedResultId } : {}),
        ...(ev.payload.clickedResultType ? { clickedResultType: ev.payload.clickedResultType } : {}),
        language: ev.payload.language || 'ar',
      };

      const docId = hashId(normalized);
      const agg = searchUpdates.get(docId) || {
        query: cleanQuery,
        normalizedQuery: normalized,
        language: ev.payload.language || 'ar',
        totalSearches: 0,
        zeroResultCount: 0,
        clickCount: 0,
        noClickCount: 0,
      };

      if (ev.payload.clickedResultId) {
        agg.clickCount += 1;
      } else {
        agg.totalSearches += 1;
        if (ev.payload.resultCount === 0) {
          agg.zeroResultCount += 1;
          agg.noClickCount += 1;
        }
      }
      searchUpdates.set(docId, agg);
    } else if (ev.type === 'lesson_section_reread') {
      sanitizedPayload = { ...ev.payload };
      const f = getFrictionBucket('lesson', ev.payload.lessonId, ev.payload.skillId);
      f.rereadEvents += 1;
      f.totalScrollBacks += ev.payload.scrollBackCount;
      f.totalDwellMs += ev.payload.dwellMs;
      f.confusionScoreDelta += ev.payload.scrollBackCount * 2 + (ev.payload.dwellMs > 90_000 ? 1 : 0);
      if (ev.payload.skillId && getSkillNode(ev.payload.skillId)) {
        profileInteractions.push({
          skillId: ev.payload.skillId,
          source: 'lesson_reread',
          scrollBackCount: ev.payload.scrollBackCount,
          dwellMs: ev.payload.dwellMs,
          timestampMs: ev.clientTs,
        });
      }
    } else if (ev.type === 'question_attempt_signal') {
      sanitizedPayload = { ...ev.payload };
      const f = getFrictionBucket('question', ev.payload.questionId, ev.payload.skillId);
      f.attemptsCount += 1;
      if (!ev.payload.isCorrect) {
        f.wrongAttempts += 1;
        f.confusionScoreDelta += ev.payload.hintUsed ? 3 : 2;
      } else if (ev.payload.hintUsed) {
        f.confusionScoreDelta += 1;
      }
      if (ev.payload.hintUsed) f.hintUses += 1;
      f.totalHesitationMs += ev.payload.hesitationMs;
      if (ev.payload.skillId && getSkillNode(ev.payload.skillId)) {
        profileInteractions.push({
          skillId: ev.payload.skillId,
          source: 'question_attempt',
          isCorrect: ev.payload.isCorrect,
          hesitationMs: ev.payload.hesitationMs,
          totalTimeMs: ev.payload.totalTimeMs,
          hintUsed: ev.payload.hintUsed,
          errorDna: ev.payload.errorDna as ErrorDnaType | undefined,
          timestampMs: ev.clientTs,
        });
      }
    } else if (ev.type === 'ai_tutor_topic_signal') {
      const cleanCluster = scrubQuery(ev.payload.topicCluster).slice(0, 80);
      if (!cleanCluster) continue;
      sanitizedPayload = {
        ...ev.payload,
        topicCluster: cleanCluster,
      };
      if (ev.payload.lessonId) {
        const f = getFrictionBucket('lesson', ev.payload.lessonId, ev.payload.skillId);
        f.aiTutorEscalations += 1;
        f.confusionScoreDelta += ev.payload.confusionLevel;
      }
      const resolvedSkillId =
        ev.payload.skillId && getSkillNode(ev.payload.skillId)
          ? ev.payload.skillId
          : getSkillNode(cleanCluster)?.id;
      if (resolvedSkillId) {
        profileInteractions.push({
          skillId: resolvedSkillId,
          source: 'ai_tutor',
          confusionLevel: ev.payload.confusionLevel,
          timestampMs: ev.clientTs,
        });
      }
    } else if (ev.type === 'exam_friction_signal') {
      sanitizedPayload = { ...ev.payload };
      const f = getFrictionBucket('exam', ev.payload.examId);
      f.examDropOffs += 1;
      f.confusionScoreDelta += 4;
    } else {
      // focus_hotspot
      sanitizedPayload = { ...ev.payload };
      const f = getFrictionBucket(ev.payload.entityType, ev.payload.entityId, ev.payload.skillId);
      f.totalActiveSeconds += ev.payload.activeSeconds;
      if (ev.payload.skillId && getSkillNode(ev.payload.skillId)) {
        profileInteractions.push({
          skillId: ev.payload.skillId,
          source: 'focus_hotspot',
          dwellMs: ev.payload.activeSeconds * 1000,
          timestampMs: ev.clientTs,
        });
      }
    }

    batch.set(eventsCol.doc(), {
      schemaVersion: 1,
      actorHash,
      sessionId,
      type: ev.type,
      payload: sanitizedPayload,
      clientTs: ev.clientTs,
      serverTs: nowIso,
      dateKey,
    });
    acceptedCount += 1;
  }

  for (const [docId, agg] of searchUpdates.entries()) {
    const docRef = searchCol.doc(docId);
    batch.set(
      docRef,
      {
        query: agg.query,
        normalizedQuery: agg.normalizedQuery,
        language: agg.language,
        totalSearches: FieldValue.increment(agg.totalSearches),
        zeroResultCount: FieldValue.increment(agg.zeroResultCount),
        clickCount: FieldValue.increment(agg.clickCount),
        noClickCount: FieldValue.increment(agg.noClickCount),
        ...(agg.zeroResultCount > 0 ? { hasSearchGap: true } : {}),
        lastSeenAt: nowIso,
      },
      { merge: true }
    );
  }

  for (const [docId, f] of frictionUpdates.entries()) {
    const docRef = frictionCol.doc(docId);
    batch.set(
      docRef,
      {
        entityType: f.entityType,
        entityId: f.entityId,
        ...(f.skillId ? { skillId: f.skillId } : {}),
        rereadEvents: FieldValue.increment(f.rereadEvents),
        totalScrollBacks: FieldValue.increment(f.totalScrollBacks),
        totalDwellMs: FieldValue.increment(f.totalDwellMs),
        attemptsCount: FieldValue.increment(f.attemptsCount),
        wrongAttempts: FieldValue.increment(f.wrongAttempts),
        hintUses: FieldValue.increment(f.hintUses),
        totalHesitationMs: FieldValue.increment(f.totalHesitationMs),
        aiTutorEscalations: FieldValue.increment(f.aiTutorEscalations),
        examDropOffs: FieldValue.increment(f.examDropOffs),
        totalActiveSeconds: FieldValue.increment(f.totalActiveSeconds),
        confusionScore: FieldValue.increment(f.confusionScoreDelta),
        updatedAt: nowIso,
      },
      { merge: true }
    );
  }

  if (acceptedCount === 0) {
    return res.status(200).json({ ok: true, accepted: 0 });
  }

  try {
    // At most 1 Firestore read + 1 merged write per batch to keep quota flat
    if (profileInteractions.length > 0 && verifiedUid) {
      const profileRef = adminDb.collection(CORTEX_PROFILES_COLLECTION).doc(verifiedUid);
      const profileSnap = await profileRef.get();
      let currentProfile: StudentCognitiveProfile | null = profileSnap.exists
        ? (profileSnap.data() as StudentCognitiveProfile)
        : null;

      for (const interaction of profileInteractions) {
        const safeTs =
          typeof interaction.timestampMs === 'number' &&
          Number.isFinite(interaction.timestampMs) &&
          Math.abs(nowMs - interaction.timestampMs) <= 7 * 86_400_000
            ? interaction.timestampMs
            : nowMs;
        currentProfile = applyInteractionToProfile(currentProfile, interaction, safeTs);
      }

      if (currentProfile) {
        batch.set(profileRef, currentProfile, { merge: true });
      }
    }

    await batch.commit();
    return res.status(202).json({ ok: true, accepted: acceptedCount });
  } catch (err: any) {
    console.error('[Cortex] Batch commit failed:', err?.code || err?.message || 'Error');
    return res.status(500).json({
      error: 'Failed to persist telemetry batch',
      code: 'CORTEX_PERSIST_FAILED',
    });
  }
});

/**
 * GET /api/cortex/profile/me
 * Returns the authenticated caller's live Miyar Cortex cognitive profile.
 */
cortexRouter.get('/profile/me', authenticateFirebaseUser, async (req: AuthenticatedRequest, res) => {
  if (!adminDb) {
    return res.status(503).json({
      error: 'Cortex profile storage is temporarily unavailable',
      code: 'CORTEX_UNAVAILABLE',
    });
  }

  const uid = req.user?.uid;
  if (!uid) {
    return res.status(401).json({ error: 'Authentication required', code: 'MISSING_TOKEN' });
  }

  try {
    const snap = await adminDb.collection(CORTEX_PROFILES_COLLECTION).doc(uid).get();
    if (!snap.exists) {
      return res.status(200).json({ initialized: false, profile: null });
    }
    return res.status(200).json({
      initialized: true,
      profile: snap.data() as StudentCognitiveProfile,
    });
  } catch (err: any) {
    console.error('[Cortex] Failed to load own profile:', err?.code || err?.message || 'Error');
    return res.status(500).json({
      error: 'Failed to load cognitive profile',
      code: 'CORTEX_PROFILE_LOAD_FAILED',
    });
  }
});

/**
 * GET /api/cortex/profile/:studentId
 * Strictly authorized lookup for:
 *  - the student owner
 *  - teacher / admin / super_admin
 *  - an actively linked parent (parentStudentLinks/{callerUid}_{studentId}.status === 'active')
 */
cortexRouter.get(
  '/profile/:studentId',
  authenticateFirebaseUser,
  async (req: AuthenticatedRequest, res) => {
    if (!adminDb) {
      return res.status(503).json({
        error: 'Cortex profile storage is temporarily unavailable',
        code: 'CORTEX_UNAVAILABLE',
      });
    }

    const callerUid = req.user?.uid;
    const studentId = String(req.params.studentId || '').trim();
    if (!callerUid) {
      return res.status(401).json({ error: 'Authentication required', code: 'MISSING_TOKEN' });
    }
    if (!SAFE_ID_RE.test(studentId)) {
      return res.status(400).json({ error: 'Invalid student identifier', code: 'INVALID_STUDENT_ID' });
    }

    try {
      let authorized = callerUid === studentId;

      if (!authorized) {
        const [roleSnap, linkSnap] = await Promise.all([
          adminDb.collection('userRoles').doc(callerUid).get(),
          adminDb.collection('parentStudentLinks').doc(`${callerUid}_${studentId}`).get(),
        ]);

        const role = String(roleSnap.exists ? roleSnap.data()?.role || '' : '').toLowerCase();
        if (STAFF_PROFILE_READ_ROLES.has(role)) {
          authorized = true;
        } else if (linkSnap.exists && linkSnap.data()?.status === 'active') {
          authorized = true;
        }
      }

      if (!authorized) {
        return res.status(403).json({
          error: 'Forbidden: not authorized to access this profile',
          code: 'FORBIDDEN',
        });
      }

      const snap = await adminDb.collection(CORTEX_PROFILES_COLLECTION).doc(studentId).get();
      if (!snap.exists) {
        return res.status(200).json({ initialized: false, profile: null });
      }
      return res.status(200).json({
        initialized: true,
        profile: snap.data() as StudentCognitiveProfile,
      });
    } catch (err: any) {
      console.error('[Cortex] Failed to load student profile:', err?.code || err?.message || 'Error');
      return res.status(500).json({
        error: 'Failed to load cognitive profile',
        code: 'CORTEX_PROFILE_LOAD_FAILED',
      });
    }
  }
);

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 3: SELF-HEALING CURRICULUM & EXECUTIVE CORTEX COMMAND CENTER
// ═══════════════════════════════════════════════════════════════════════════

const cortexAnalyzeRateLimiter = createRateLimiter({
  name: 'cortex_analyze',
  windowMs: 60_000,
  maxRequests: 15,
  message: 'تم تجاوز معدل تشغيل التحليل مؤقتاً، يرجى الانتظار قليلاً.',
  keyGenerator: (req) => `cortex_analyze:${(req as AuthenticatedRequest).user?.uid || extractClientIp(req)}`,
});

const cortexProposalAiRateLimiter = createRateLimiter({
  name: 'cortex_proposal_ai',
  windowMs: 60_000,
  maxRequests: 10,
  message: 'تم تجاوز معدل توليد المقترحات الذكية مؤقتاً.',
  keyGenerator: (req) => `cortex_prop_ai:${(req as AuthenticatedRequest).user?.uid || extractClientIp(req)}`,
});

const generateProposalSchema = z.object({
  targetType: z.enum(['lesson', 'question', 'search_gap']),
  targetId: z.string().trim().min(1).max(120),
  targetTitle: z.string().trim().min(2).max(180),
  skillId: safeIdSchema.optional(),
  metricsSnapshot: z
    .object({
      confusionScore: z.number().finite().min(0).max(1_000_000).optional(),
      rereadEvents: z.number().finite().min(0).max(1_000_000).optional(),
      aiTutorEscalations: z.number().finite().min(0).max(1_000_000).optional(),
      wrongRatePct: z.number().finite().min(0).max(100).optional(),
      totalSearches: z.number().finite().min(0).max(1_000_000).optional(),
      zeroResultCount: z.number().finite().min(0).max(1_000_000).optional(),
    })
    .default({}),
});

const microDrillSchema = z.object({
  questionText: z.string().trim().min(2).max(1500),
  options: z.array(z.string().trim().min(1).max(500)).min(2).max(6),
  correctAnswer: z.string().trim().min(1).max(500),
  hint: z.string().trim().max(800).default(''),
  explanation: z.string().trim().max(1500).default(''),
});

const updateProposalSchema = z.object({
  action: z.enum(['approve_apply', 'edit', 'dismiss']),
  editedContent: z
    .object({
      title: z.string().trim().min(2).max(200).optional(),
      diagnosis: z.string().trim().min(2).max(2500).optional(),
      improvedExplanationPatch: z.string().trim().min(2).max(6000).optional(),
      ministerialTrapWarning: z
        .object({
          trapTitle: z.string().trim().min(1).max(250),
          wrongApproachLatex: z.string().trim().max(1500),
          rightApproachLatex: z.string().trim().max(1500),
          goldenRule: z.string().trim().max(1000),
        })
        .optional(),
      microDrillQuestions: z.array(microDrillSchema).max(2).optional(),
    })
    .optional(),
});

/**
 * GET /api/cortex/insights
 * Anonymized collective intelligence for Admin / Super Admin / Teacher command center.
 * Zero student UIDs, names, or emails are returned.
 */
cortexRouter.get(
  '/insights',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin', 'teacher']),
  async (_req: AuthenticatedRequest, res) => {
    if (!adminDb) {
      return res.status(503).json({
        error: 'Cortex insights storage is temporarily unavailable',
        code: 'CORTEX_UNAVAILABLE',
      });
    }
    try {
      const insights = await computeCollectiveInsights({ persistSnapshot: false });
      return res.status(200).json(insights);
    } catch (err: any) {
      console.error('[Cortex] Failed to fetch insights:', err?.code || err?.message || 'Error');
      return res.status(500).json({
        error: 'تعذر تجميع مؤشرات نواة مِعيار حالياً.',
        code: 'CORTEX_INSIGHTS_FAILED',
      });
    }
  }
);

/**
 * POST /api/cortex/analyze
 * Runs collective aggregation and saves an executive snapshot.
 */
cortexRouter.post(
  '/analyze',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin', 'teacher']),
  cortexAnalyzeRateLimiter,
  async (_req: AuthenticatedRequest, res) => {
    if (!adminDb) {
      return res.status(503).json({
        error: 'Cortex analysis storage is temporarily unavailable',
        code: 'CORTEX_UNAVAILABLE',
      });
    }
    try {
      const insights = await computeCollectiveInsights({ persistSnapshot: true });
      return res.status(200).json(insights);
    } catch (err: any) {
      console.error('[Cortex] Collective analyze failed:', err?.code || err?.message || 'Error');
      return res.status(500).json({
        error: 'تعذر تشغيل التحليل الجماعي حالياً.',
        code: 'CORTEX_ANALYZE_FAILED',
      });
    }
  }
);

/**
 * POST /api/cortex/proposals/generate
 * Generates a Gemini-powered Arabic + KaTeX curriculum upgrade proposal
 * for a detected bottleneck or unmet search gap.
 */
cortexRouter.post(
  '/proposals/generate',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin', 'teacher']),
  cortexProposalAiRateLimiter,
  async (req: AuthenticatedRequest, res) => {
    if (!adminDb) {
      return res.status(503).json({
        error: 'Cortex proposal storage is temporarily unavailable',
        code: 'CORTEX_UNAVAILABLE',
      });
    }

    const parsed = generateProposalSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'بيانات طلب المقترح غير صالحة.',
        code: 'INVALID_PROPOSAL_REQUEST',
      });
    }

    try {
      const proposal = await generateUpgradeProposalWithAi({
        ...parsed.data,
        createdByRole: String(req.userRole || 'admin'),
      });
      return res.status(201).json({ proposal });
    } catch (err: any) {
      if (err instanceof AiEngineError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error('[Cortex] Proposal generation failed:', err?.code || err?.message || 'Error');
      return res.status(500).json({
        error: 'تعذر توليد مقترح التطوير الذكي حالياً.',
        code: 'CORTEX_PROPOSAL_GEN_FAILED',
      });
    }
  }
);

/**
 * PATCH /api/cortex/proposals/:id
 * Human-in-the-Loop review workflow:
 *  - admin / super_admin: edit, dismiss, or approve_apply to live curriculum
 *  - teacher: edit / dismiss classroom insights only (cannot apply live curriculum patches)
 */
cortexRouter.patch(
  '/proposals/:id',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin', 'teacher']),
  async (req: AuthenticatedRequest, res) => {
    if (!adminDb) {
      return res.status(503).json({
        error: 'Cortex proposal storage is temporarily unavailable',
        code: 'CORTEX_UNAVAILABLE',
      });
    }

    const proposalId = String(req.params.id || '').trim();
    if (!SAFE_ID_RE.test(proposalId)) {
      return res.status(400).json({ error: 'معرّف المقترح غير صالح.', code: 'INVALID_PROPOSAL_ID' });
    }

    const parsed = updateProposalSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات تحديث المقترح غير صالحة.', code: 'INVALID_PROPOSAL_UPDATE' });
    }

    const { action, editedContent } = parsed.data;
    const role = String(req.userRole || '');

    // Strict admin-only lock for live curriculum patching
    if (action === 'approve_apply' && role !== 'admin' && role !== 'super_admin') {
      return res.status(403).json({
        error: 'تطبيق التعديلات مباشرة على المنهج متاح لإدارة المنصة فقط.',
        code: 'ADMIN_APPLY_ONLY',
      });
    }

    try {
      if (action === 'approve_apply') {
        const proposal = await applyProposalToCurriculum({
          proposalId,
          reviewerRole: role,
          editedContent,
        });
        return res.status(200).json({ proposal });
      }

      const propRef = adminDb.collection('cortex_upgrade_proposals').doc(proposalId);
      const snap = await propRef.get();
      if (!snap.exists) {
        return res.status(404).json({ error: 'المقترح غير موجود.', code: 'PROPOSAL_NOT_FOUND' });
      }

      const existing = snap.data() as Record<string, any>;
      const nowIso = new Date().toISOString();
      const updated = {
        ...existing,
        ...(editedContent?.title ? { title: editedContent.title } : {}),
        ...(editedContent?.diagnosis ? { diagnosis: editedContent.diagnosis } : {}),
        ...(editedContent?.improvedExplanationPatch
          ? { improvedExplanationPatch: editedContent.improvedExplanationPatch }
          : {}),
        ...(editedContent?.ministerialTrapWarning
          ? { ministerialTrapWarning: editedContent.ministerialTrapWarning }
          : {}),
        ...(Array.isArray(editedContent?.microDrillQuestions)
          ? { microDrillQuestions: editedContent.microDrillQuestions }
          : {}),
        ...(action === 'dismiss'
          ? { status: 'dismissed', reviewedByRole: role, reviewedAt: nowIso }
          : {}),
        updatedAt: nowIso,
      };

      await propRef.set(updated, { merge: true });
      return res.status(200).json({ proposal: { id: propRef.id, ...updated } });
    } catch (err: any) {
      const status = Number(err?.status || 500);
      console.error('[Cortex] Proposal update failed:', err?.code || err?.message || 'Error');
      return res.status(status).json({
        error: status === 404 ? 'المقترح غير موجود.' : 'تعذر تحديث المقترح حالياً.',
        code: 'CORTEX_PROPOSAL_UPDATE_FAILED',
      });
    }
  }
);

/**
 * GET /api/cortex/export-dkt-dataset
 * Strictly admin / super_admin only.
 * Exports anonymized interaction sequences as JSONL ready for PyTorch/ONNX DKT/SAINT+ training.
 */
cortexRouter.get(
  '/export-dkt-dataset',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin']),
  async (req: AuthenticatedRequest, res) => {
    if (!adminDb) {
      return res.status(503).json({
        error: 'Cortex dataset storage is temporarily unavailable',
        code: 'CORTEX_UNAVAILABLE',
      });
    }
    try {
      const requestedLimit = Number(req.query.limit || 5000);
      const { jsonl, rowCount } = await buildAnonymizedDktJsonl(
        Number.isFinite(requestedLimit) ? requestedLimit : 5000
      );
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="miyar-dkt-dataset-${stamp}.jsonl"`);
      res.setHeader('X-Cortex-Row-Count', String(rowCount));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(jsonl);
    } catch (err: any) {
      console.error('[Cortex] DKT dataset export failed:', err?.code || err?.message || 'Error');
      return res.status(500).json({
        error: 'تعذر تصدير مجموعة البيانات حالياً.',
        code: 'CORTEX_EXPORT_FAILED',
      });
    }
  }
);

// ═══════════════════════════════════════════════════════════════════════════
// SMART Q&A MEMORY ("ذاكرة مِعيار الذكية") MANAGEMENT
// ═══════════════════════════════════════════════════════════════════════════

const qaMemoryUpdateSchema = z.object({
  answerMarkdown: z.string().trim().min(5).max(12_000).optional(),
  status: z.enum(['auto_cached', 'teacher_verified', 'flagged', 'disabled']).optional(),
});

/**
 * GET /api/cortex/qa-memory
 * Lists cached Q&A memory entries sorted by hitCount + live token savings summary.
 */
cortexRouter.get(
  '/qa-memory',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin', 'teacher']),
  async (req: AuthenticatedRequest, res) => {
    if (!adminDb) {
      return res.status(503).json({
        error: 'QA memory storage is temporarily unavailable',
        code: 'CORTEX_UNAVAILABLE',
      });
    }
    try {
      const result = await listQaMemoryForAdmin({
        status: typeof req.query.status === 'string' ? req.query.status : 'all',
        search: typeof req.query.search === 'string' ? req.query.search : '',
      });
      return res.status(200).json(result);
    } catch (err: any) {
      console.error('[Cortex] Failed to list QA memory:', err?.code || err?.message || 'Error');
      return res.status(500).json({
        error: 'تعذر تحميل ذاكرة الأسئلة الذكية.',
        code: 'QA_MEMORY_LIST_FAILED',
      });
    }
  }
);

/**
 * PATCH /api/cortex/qa-memory/:id
 * Allows teachers and admins to edit an answer, verify it as a golden answer
 * (`teacher_verified`), flag, or disable it from cache lookup.
 */
cortexRouter.patch(
  '/qa-memory/:id',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin', 'teacher']),
  async (req: AuthenticatedRequest, res) => {
    if (!adminDb) {
      return res.status(503).json({
        error: 'QA memory storage is temporarily unavailable',
        code: 'CORTEX_UNAVAILABLE',
      });
    }

    const id = String(req.params.id || '').trim();
    if (!SAFE_ID_RE.test(id)) {
      return res.status(400).json({ error: 'معرّف السؤال غير صالح.', code: 'INVALID_QA_ID' });
    }

    const parsed = qaMemoryUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات تحديث الإجابة غير صالحة.', code: 'INVALID_QA_UPDATE' });
    }

    try {
      const reviewerName = String(
        req.user?.name || req.user?.email?.split('@')[0] || 'فريق مِعيار الأكاديمي'
      );
      const entry = await updateQaMemoryEntry({
        id,
        answerMarkdown: parsed.data.answerMarkdown,
        status: parsed.data.status,
        reviewerName,
      });
      return res.status(200).json({ entry });
    } catch (err: any) {
      const status = Number(err?.status || 500);
      console.error('[Cortex] Failed to update QA memory:', err?.code || err?.message || 'Error');
      return res.status(status).json({
        error: status === 404 ? 'السؤال غير موجود في الذاكرة.' : 'تعذر تحديث الإجابة المحفوظة.',
        code: 'QA_MEMORY_UPDATE_FAILED',
      });
    }
  }
);

/**
 * POST /api/cortex/qa-memory/:id/escalate-proposal
 * Converts a recurring Q&A memory entry directly into a Self-Healing Curriculum Upgrade Proposal.
 */
cortexRouter.post(
  '/qa-memory/:id/escalate-proposal',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin', 'teacher']),
  cortexProposalAiRateLimiter,
  async (req: AuthenticatedRequest, res) => {
    if (!adminDb) {
      return res.status(503).json({
        error: 'QA memory storage is temporarily unavailable',
        code: 'CORTEX_UNAVAILABLE',
      });
    }

    const id = String(req.params.id || '').trim();
    if (!SAFE_ID_RE.test(id)) {
      return res.status(400).json({ error: 'معرّف السؤال غير صالح.', code: 'INVALID_QA_ID' });
    }

    try {
      const result = await escalateQaMemoryToProposal({
        id,
        reviewerRole: String(req.userRole || 'admin'),
      });
      return res.status(201).json(result);
    } catch (err: any) {
      if (err instanceof AiEngineError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      const status = Number(err?.status || 500);
      console.error('[Cortex] Failed to escalate QA memory:', err?.code || err?.message || 'Error');
      return res.status(status).json({
        error: status === 404 ? 'السؤال غير موجود في الذاكرة.' : 'تعذر تحويل السؤال إلى مقترح تطوير.',
        code: 'QA_MEMORY_ESCALATE_FAILED',
      });
    }
  }
);
