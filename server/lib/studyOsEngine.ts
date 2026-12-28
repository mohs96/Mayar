import crypto from 'crypto';
import { Type } from '@google/genai';
import { generateContentWithAutoDiscovery } from './geminiClient';
import type {
  ChapterProgressSummary,
  DailyMissionTask,
  DiagnosticQuestionItem,
  ExpectedScoreBreakdown,
  ScoreConfidenceLabelAr,
  SilentRescheduleNotice,
  StoredStudyOsState,
  StudentStudyProfile,
  UnitMasteryRecord,
  WeakPointAction,
} from '../../shared/studyOsTypes';
import type { PersonalMistakeRecord } from '../../shared/activeThinkingTypes';

export interface CurriculumUnitNode {
  id: string;
  chapterId: string;
  chapterTitle: string;
  title: string;
  orderIndex: number;
  chapterOrderIndex: number;
  exerciseCount: number;
  ministerialCount: number;
  flashcardCount: number;
  chunkCount: number;
  ministerialWeight: number;
}

export interface PublishedExerciseCandidate {
  id: string;
  unitId: string;
  chapterId: string;
  chapterTitle: string;
  lessonTitle: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'very_hard';
  isMinisterial: boolean;
  statement: string;
  finalAnswer: string;
  commonMistake?: string | null;
  orderIndex: number;
}

export const STUDY_OS_STATE_MAX_BYTES = 30000;

/**
 * Current local date in Iraq (Asia/Baghdad) as YYYY-MM-DD.
 */
export function getIraqDateIso(now: Date = new Date()): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Baghdad',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return fmt.format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const fromMs = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const toMs = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
  return Math.round((toMs - fromMs) / 86400000);
}

export function addDaysIso(baseIso: string, days: number): string {
  const baseMs = Date.parse(`${baseIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(baseMs)) return baseIso.slice(0, 10);
  const d = new Date(baseMs + days * 86400000);
  return d.toISOString().slice(0, 10);
}

export function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function nextReviewDateForMastery(masteryPct: number, todayIso: string): string {
  if (masteryPct < 60) return addDaysIso(todayIso, 1);
  if (masteryPct < 80) return addDaysIso(todayIso, 3);
  return addDaysIso(todayIso, 7);
}

export function buildStudySuiteRoute(textbookId: string, chapterId: string): string {
  const params = new URLSearchParams();
  if (chapterId) params.set('chapter', chapterId);
  const qs = params.toString();
  return `/curriculum/textbooks/${encodeURIComponent(textbookId)}${qs ? `?${qs}` : ''}`;
}

/**
 * Compute realistic, deterministic Expected Ministerial Score (/100).
 * Never inflates 1 mastered lesson to 100/100; blends weighted mastery,
 * syllabus coverage, and ministerial-weighted accuracy honestly.
 */
export function computeExpectedMinisterialScore(
  textbookId: string,
  units: CurriculumUnitNode[],
  masteryMap: Record<string, UnitMasteryRecord>
): { scoreBreakdown: ExpectedScoreBreakdown; chapterProgress: ChapterProgressSummary[] } {
  if (units.length === 0) {
    return {
      scoreBreakdown: {
        expectedScore: 0,
        confidenceLabelAr: 'تقدير أولي',
        answeredCount: 0,
        ministerialReadinessPct: 0,
        syllabusCoveragePct: 0,
        topWeakPoints: [],
      },
      chapterProgress: [],
    };
  }

  let totalWeight = 0;
  let weightedMasterySum = 0;
  let coveredUnits = 0;
  let totalAnswered = 0;
  let ministerialWeightTotal = 0;
  let ministerialWeightedSum = 0;

  const chapterMap = new Map<
    string,
    {
      chapterId: string;
      title: string;
      orderIndex: number;
      weightSum: number;
      masteryWeightedSum: number;
      completedLessons: number;
      totalLessons: number;
    }
  >();

  const weakCandidates: Array<WeakPointAction & { sortPriority: number }> = [];

  for (const unit of units) {
    const w = Math.max(1, unit.ministerialWeight);
    const rec = masteryMap[unit.id];
    const mastery = rec ? clampPct(rec.masteryPct) : 0;
    const attempts = rec ? Math.max(0, rec.attempts) : 0;

    totalWeight += w;
    weightedMasterySum += mastery * w;
    totalAnswered += attempts;
    if (attempts > 0 || mastery > 0) coveredUnits += 1;

    if (unit.ministerialCount > 0) {
      const mw = w * (1 + unit.ministerialCount * 0.25);
      ministerialWeightTotal += mw;
      ministerialWeightedSum += mastery * mw;
    }

    const ch = chapterMap.get(unit.chapterId) || {
      chapterId: unit.chapterId,
      title: unit.chapterTitle,
      orderIndex: unit.chapterOrderIndex,
      weightSum: 0,
      masteryWeightedSum: 0,
      completedLessons: 0,
      totalLessons: 0,
    };
    ch.weightSum += w;
    ch.masteryWeightedSum += mastery * w;
    ch.totalLessons += 1;
    if (mastery >= 70) ch.completedLessons += 1;
    chapterMap.set(unit.chapterId, ch);

    if (mastery < 80) {
      const unitShare = totalWeight > 0 ? w : 1;
      weakCandidates.push({
        unitId: unit.id,
        chapterId: unit.chapterId,
        lessonTitle: unit.title,
        chapterTitle: unit.chapterTitle,
        currentMasteryPct: mastery,
        potentialScoreGain: 0, // computed once totalWeight is finalized
        targetRoute: buildStudySuiteRoute(textbookId, unit.chapterId),
        reasonAr:
          attempts > 0 && mastery < 60
            ? 'أداء منخفض في الأسئلة المقيّمة — يحتاج مراجعة مركّزة'
            : unit.ministerialCount > 0
            ? `درس عالي الأهمية الوزارية (${unit.ministerialCount} سؤال وزاري)`
            : attempts === 0
            ? 'لم يُختبَر بعد — إتقانه يرفع تغطيتك للمنهج'
            : 'قريب من الإتقان — دفعة قصيرة تثبّت الدرجة',
        sortPriority: (attempts > 0 && mastery < 60 ? 2 : 1) * unitShare * (85 - mastery),
      });
    }
  }

  const rawWeightedMastery = totalWeight > 0 ? weightedMasterySum / totalWeight : 0;
  const syllabusCoveragePct = clampPct((coveredUnits / units.length) * 100);
  const ministerialReadinessPct =
    ministerialWeightTotal > 0
      ? clampPct(ministerialWeightedSum / ministerialWeightTotal)
      : clampPct(rawWeightedMastery);

  // Honest blended expected score:
  // 65% weighted mastery across ALL published units (unpracticed units count as 0!)
  // 20% ministerial readiness
  // 15% syllabus coverage
  // Plus a gentle floor cap when answeredCount is tiny so 1 answer cannot look like 95/100.
  let blended = rawWeightedMastery * 0.65 + ministerialReadinessPct * 0.2 + syllabusCoveragePct * 0.15;
  if (totalAnswered === 0) {
    blended = 0;
  } else if (totalAnswered < 5) {
    blended = Math.min(blended, 45 + totalAnswered * 4);
  }
  const expectedScore = clampPct(blended);

  let confidenceLabelAr: ScoreConfidenceLabelAr = 'تقدير أولي';
  if (totalAnswered >= 20 && syllabusCoveragePct >= 45) {
    confidenceLabelAr = 'تقدير دقيق';
  } else if (totalAnswered >= 8) {
    confidenceLabelAr = 'تقدير متوسط';
  }

  // Finalize exact potentialScoreGain per weak point (raising mastery to 85%)
  const topWeakPoints: WeakPointAction[] = weakCandidates
    .map((c) => {
      const unit = units.find((u) => u.id === c.unitId);
      const w = unit ? Math.max(1, unit.ministerialWeight) : 1;
      const deltaMastery = Math.max(0, 85 - c.currentMasteryPct);
      const directShare = totalWeight > 0 ? (w / totalWeight) * deltaMastery * 0.85 : 0;
      const coverageBonus =
        c.currentMasteryPct === 0 && units.length > 0 ? (1 / units.length) * 15 : 0;
      const gain = Math.max(1, Math.round(directShare + coverageBonus));
      const { sortPriority: _ignore, ...clean } = c;
      return { ...clean, potentialScoreGain: Math.min(25, gain), _p: c.sortPriority };
    })
    .sort((a, b) => b._p - a._p)
    .slice(0, 3)
    .map(({ _p, ...item }) => item);

  const chapterProgress: ChapterProgressSummary[] = Array.from(chapterMap.values())
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((ch) => ({
      chapterId: ch.chapterId,
      title: ch.title,
      masteryPct: ch.weightSum > 0 ? clampPct(ch.masteryWeightedSum / ch.weightSum) : 0,
      completedLessons: ch.completedLessons,
      totalLessons: ch.totalLessons,
    }));

  return {
    scoreBreakdown: {
      expectedScore,
      confidenceLabelAr,
      answeredCount: totalAnswered,
      ministerialReadinessPct,
      syllabusCoveragePct,
      topWeakPoints,
    },
    chapterProgress,
  };
}

/**
 * Generate bounded daily mission strictly within profile.dailyMinutes.
 * Applies silent auto-rescheduling (never stacking overdue tasks) if missedDays >= 2.
 */
export function generateDailyMission(
  profile: StudentStudyProfile,
  units: CurriculumUnitNode[],
  masteryMap: Record<string, UnitMasteryRecord>,
  todayIso: string,
  previousNotice?: SilentRescheduleNotice | null,
  mistakeLog?: PersonalMistakeRecord[]
): {
  tasks: DailyMissionTask[];
  totalMinutes: number;
  rescheduleNotice: SilentRescheduleNotice | null;
} {
  if (units.length === 0) {
    return { tasks: [], totalMinutes: 0, rescheduleNotice: null };
  }

  const budget = Math.max(20, Math.min(180, Number(profile.dailyMinutes) || 45));
  const missedDays =
    profile.lastActiveDateIso ? Math.max(0, diffDaysIso(profile.lastActiveDateIso, todayIso)) : 0;
  const triggerReschedule = missedDays >= 2;

  const orderedUnits = [...units].sort(
    (a, b) => a.chapterOrderIndex - b.chapterOrderIndex || a.orderIndex - b.orderIndex
  );

  const tasks: DailyMissionTask[] = [];
  const usedUnits = new Set<string>();
  let remaining = budget;

  const addTask = (task: Omit<DailyMissionTask, 'targetRoute' | 'completed' | 'completedAtIso'>) => {
    if (tasks.length >= 4) return false;
    if (task.estimatedMinutes > remaining && tasks.length > 0) return false;
    const mins = Math.min(task.estimatedMinutes, Math.max(10, remaining));
    tasks.push({
      ...task,
      estimatedMinutes: mins,
      targetRoute: buildStudySuiteRoute(profile.textbookId, task.chapterId),
      completed: false,
      completedAtIso: null,
    });
    usedUnits.add(task.unitId);
    remaining -= mins;
    return true;
  };

  let rescheduleNotice: SilentRescheduleNotice | null = previousNotice || null;

  // Silent Auto-Rescheduling: put a calm 10-min quick-win review first, NO overdue pile-up
  if (triggerReschedule) {
    const quickWinUnit =
      orderedUnits.find((u) => {
        const m = masteryMap[u.id];
        return m && m.attempts > 0 && m.masteryPct >= 50;
      }) || orderedUnits[0];

    const quickWinTitle = `إحماء سريع: ${quickWinUnit.title}`;
    addTask({
      id: `qw-${todayIso}-${quickWinUnit.id.slice(0, 8)}`,
      kind: 'flashcard_review',
      title: quickWinTitle,
      subtitle: `${quickWinUnit.chapterTitle} — تنشيط الذاكرة بدون ضغط`,
      estimatedMinutes: 10,
      chapterId: quickWinUnit.chapterId,
      unitId: quickWinUnit.id,
      priorityReason: 'بداية سريعة بعد الغياب',
    });

    const daysLeft = Math.max(1, diffDaysIso(todayIso, profile.examDateIso));
    rescheduleNotice = {
      triggered: true,
      missedDays,
      messageAr: `عدنا بهدوء بعد غياب ${missedDays} أيام — أعدنا توزيع خطتك تلقائياً بدون تراكم على الـ ${daysLeft} يوماً المتبقية، وبدأنا لك بمهمة سريعة لمدة 10 دقائق.`,
      quickWinTitle,
    };
  }

  // 0. Due Personal Mistake Journal retests (highest priority weakness rescue!)
  const dueMistakes = (mistakeLog || []).filter(
    (m) => m && m.status !== 'eliminated' && m.nextRetestIso && m.nextRetestIso <= todayIso
  );
  if (dueMistakes.length > 0 && remaining >= 10 && tasks.length < 4) {
    const primary = dueMistakes[0];
    const mistakeCountLabel =
      dueMistakes.length === 1
        ? 'خطأ واحد'
        : dueMistakes.length === 2
        ? 'خطأين'
        : `${dueMistakes.length} أخطاء`;
    tasks.push({
      id: `mst-${todayIso}-due`,
      kind: 'weakness_rescue',
      title: `إغلاق أخطاء متكررة مستحقة اليوم (${mistakeCountLabel})`,
      subtitle: `${primary.lessonTitle} — اختبر نفسك وتخلّص من الخطأ نهائياً`,
      estimatedMinutes: 10,
      chapterId: primary.chapterId,
      unitId: primary.unitId,
      targetRoute: '/student/mistakes',
      priorityReason: 'سجل الأخطاء الحيّ',
      completed: false,
      completedAtIso: null,
    });
    remaining -= 10;
  }

  // 1. Due spaced-repetition reviews (nextReviewIso <= todayIso)
  const dueReviews = orderedUnits
    .filter((u) => {
      if (usedUnits.has(u.id)) return false;
      const m = masteryMap[u.id];
      return Boolean(m && m.attempts > 0 && m.nextReviewIso && m.nextReviewIso <= todayIso);
    })
    .sort((a, b) => (masteryMap[a.id]?.masteryPct || 0) - (masteryMap[b.id]?.masteryPct || 0));

  for (const unit of dueReviews) {
    if (remaining < 10 || tasks.length >= 4) break;
    addTask({
      id: `rev-${todayIso}-${unit.id.slice(0, 8)}`,
      kind: 'flashcard_review',
      title: `مراجعة قبل النسيان: ${unit.title}`,
      subtitle: unit.chapterTitle,
      estimatedMinutes: Math.min(15, Math.max(10, Math.round(budget * 0.25))),
      chapterId: unit.chapterId,
      unitId: unit.id,
      priorityReason: 'مراجعة قبل النسيان',
    });
  }

  // 2. Top weakness rescue (practiced units with masteryPct < 60)
  const weakUnits = orderedUnits
    .filter((u) => {
      if (usedUnits.has(u.id)) return false;
      const m = masteryMap[u.id];
      return Boolean(m && m.attempts > 0 && m.masteryPct < 60);
    })
    .sort((a, b) => {
      const ma = masteryMap[a.id]?.masteryPct ?? 0;
      const mb = masteryMap[b.id]?.masteryPct ?? 0;
      return b.ministerialWeight - a.ministerialWeight || ma - mb;
    });

  for (const unit of weakUnits) {
    if (remaining < 15 || tasks.length >= 4) break;
    addTask({
      id: `fix-${todayIso}-${unit.id.slice(0, 8)}`,
      kind: 'weakness_rescue',
      title: `إغلاق نقطة ضعف: ${unit.title}`,
      subtitle: `${unit.chapterTitle} — إتقانك الحالي ${masteryMap[unit.id]?.masteryPct ?? 0}%`,
      estimatedMinutes: Math.min(25, Math.max(15, Math.round(budget * 0.4))),
      chapterId: unit.chapterId,
      unitId: unit.id,
      priorityReason: 'إغلاق نقطة ضعف',
    });
  }

  // 3. Next unmastered lesson in curriculum order
  const unmastered = orderedUnits.filter((u) => {
    if (usedUnits.has(u.id)) return false;
    const m = masteryMap[u.id];
    return !m || m.masteryPct < 75;
  });

  const nextLesson =
    profile.studentTrack === 'revision'
      ? [...unmastered].sort((a, b) => b.ministerialWeight - a.ministerialWeight)[0]
      : unmastered[0];

  if (nextLesson && remaining >= 10 && tasks.length < 4) {
    const conceptMins = Math.min(25, Math.max(10, Math.round(remaining * 0.55)));
    addTask({
      id: `les-${todayIso}-${nextLesson.id.slice(0, 8)}`,
      kind: 'lesson_concept',
      title: `درس اليوم: ${nextLesson.title}`,
      subtitle: `${nextLesson.chapterTitle} — شرح متدرّج وحلول موثّقة`,
      estimatedMinutes: conceptMins,
      chapterId: nextLesson.chapterId,
      unitId: nextLesson.id,
      priorityReason: profile.studentTrack === 'revision' ? 'مراجعة وزارية' : 'درس جديد',
    });

    if (remaining >= 10 && tasks.length < 4 && nextLesson.exerciseCount > 0) {
      addTask({
        id: `prac-${todayIso}-${nextLesson.id.slice(0, 8)}`,
        kind: 'guided_practice',
        title: `تطبيق وحل تمارين: ${nextLesson.title}`,
        subtitle:
          nextLesson.ministerialCount > 0
            ? `${nextLesson.exerciseCount} تمريناً (منها ${nextLesson.ministerialCount} وزاري)`
            : `${nextLesson.exerciseCount} تمريناً موثّقاً`,
        estimatedMinutes: Math.min(25, Math.max(10, remaining)),
        chapterId: nextLesson.chapterId,
        unitId: nextLesson.id,
        priorityReason: 'تثبيت الفهم بالحل',
      });
    }
  }

  // Fallback if all units are already >= 75% mastery
  if (tasks.length === 0) {
    const topUnit = [...orderedUnits].sort((a, b) => b.ministerialWeight - a.ministerialWeight)[0];
    addTask({
      id: `mast-${todayIso}-${topUnit.id.slice(0, 8)}`,
      kind: 'guided_practice',
      title: `تدريب وزاري متقدم: ${topUnit.title}`,
      subtitle: topUnit.chapterTitle,
      estimatedMinutes: Math.min(25, budget),
      chapterId: topUnit.chapterId,
      unitId: topUnit.id,
      priorityReason: 'حفاظ على القمة',
    });
  }

  const totalMinutes = tasks.reduce((sum, t) => sum + t.estimatedMinutes, 0);
  return { tasks, totalMinutes, rescheduleNotice };
}

/**
 * Seeded pseudo-random shuffle so diagnostic option order is reproducible per exerciseId
 * even across stateless serverless restarts.
 */
function seededShuffle<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  const hash = crypto.createHash('sha256').update(seedStr).digest();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = hash[i % hash.length] % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Generate 3 mathematically plausible, distinct distractors deterministically
 * from a verified final answer string (supports integers, decimals, fractions,
 * signs, i-complex terms, and LaTeX expressions).
 */
export function generateDeterministicDistractors(rawAnswer: string, seed: string): string[] {
  const clean = String(rawAnswer || '').trim();
  const candidates = new Set<string>();
  const addCandidate = (v: string) => {
    const s = v.trim();
    if (!s || s === clean || s.length > 140) return;
    candidates.add(s);
  };

  // Sign flip perturbation
  if (clean.includes('+')) addCandidate(clean.replace('+', '-'));
  if (clean.includes('-')) {
    addCandidate(clean.replace(/^-/, ''));
    addCandidate(clean.replace('-', '+'));
  }

  // Numeric perturbations inside plain numbers or LaTeX expressions
  const numMatches = [...clean.matchAll(/-?\d+(?:\.\d+)?/g)];
  if (numMatches.length > 0) {
    const target = numMatches[numMatches.length - 1];
    const val = Number(target[0]);
    const idx = target.index ?? 0;
    const prefix = clean.slice(0, idx);
    const suffix = clean.slice(idx + target[0].length);

    if (Number.isFinite(val)) {
      const deltas = Number.isInteger(val) ? [1, -1, 2, -2, val === 0 ? 3 : -val] : [0.5, -0.5, 1, -1];
      for (const d of deltas) {
        const nextVal = d === -val ? -val : Number((val + d).toFixed(2));
        if (nextVal !== val) {
          addCandidate(`${prefix}${nextVal}${suffix}`);
        }
      }
      if (val !== 0 && val !== 1 && val !== -1) {
        addCandidate(`${prefix}${val * 2}${suffix}`);
      }
    }
  }

  // Fallbacks for symbolic/verbal answers
  if (clean.includes('i')) {
    addCandidate(clean.replace(/i\b/g, '2i'));
    addCandidate(`-${clean.replace(/^-/, '')}`);
  }
  if (candidates.size < 3) {
    const extras = seededShuffle(
      [
        `${clean} (مع إشارة معاكسة)`,
        clean.includes('=') ? clean.replace(/=.*$/, '= 0') : `\\frac{${clean.replace(/^\$|\$$/g, '')}}{2}`,
        '0',
        '1',
        '-1',
        '2',
        'غير معرّف',
      ],
      seed
    );
    for (const e of extras) {
      if (candidates.size >= 3) break;
      addCandidate(e);
    }
  }

  return Array.from(candidates).slice(0, 3);
}

/**
 * Deterministic option assembly for a single exercise (also used to re-grade
 * server-side without ever trusting client correctOptionIndex).
 */
export function buildDeterministicOptionsForExercise(
  exerciseId: string,
  finalAnswer: string
): { options: string[]; correctOptionIndex: number } {
  const distractors = generateDeterministicDistractors(finalAnswer, exerciseId);
  const raw = [finalAnswer, ...distractors].slice(0, 4);
  const shuffled = seededShuffle(raw, `diag-opt-${exerciseId}`);
  const correctOptionIndex = shuffled.indexOf(finalAnswer);
  return {
    options: shuffled,
    correctOptionIndex: correctOptionIndex >= 0 ? correctOptionIndex : 0,
  };
}

/**
 * Pick up to `count` diverse real published exercises across lessons/chapters,
 * spanning easy -> medium -> hard.
 */
export function selectDiagnosticExercises(
  candidates: PublishedExerciseCandidate[],
  count = 8
): PublishedExerciseCandidate[] {
  if (candidates.length === 0) return [];
  const cap = Math.max(1, Math.min(count, candidates.length));

  // Group by unit for broad syllabus coverage
  const byUnit = new Map<string, PublishedExerciseCandidate[]>();
  for (const c of candidates) {
    const list = byUnit.get(c.unitId) || [];
    list.push(c);
    byUnit.set(c.unitId, list);
  }

  const diffRank: Record<string, number> = {
    easy: 1,
    medium: 2,
    hard: 3,
    very_hard: 4,
  };

  // Sort within each unit: prefer exercises with concise finalAnswer and ministerial flag
  for (const list of byUnit.values()) {
    list.sort((a, b) => {
      const aOk = a.finalAnswer.length > 0 && a.finalAnswer.length <= 80 ? 0 : 1;
      const bOk = b.finalAnswer.length > 0 && b.finalAnswer.length <= 80 ? 0 : 1;
      return aOk - bOk || (b.isMinisterial ? 1 : 0) - (a.isMinisterial ? 1 : 0) || a.orderIndex - b.orderIndex;
    });
  }

  const picked: PublishedExerciseCandidate[] = [];
  const usedIds = new Set<string>();
  const unitLists = Array.from(byUnit.values());

  // Round-robin across units
  let round = 0;
  while (picked.length < cap) {
    let addedInRound = false;
    for (const list of unitLists) {
      if (picked.length >= cap) break;
      if (round < list.length) {
        const item = list[round];
        if (!usedIds.has(item.id)) {
          picked.push(item);
          usedIds.add(item.id);
          addedInRound = true;
        }
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  return picked.sort(
    (a, b) => (diffRank[a.difficulty] || 2) - (diffRank[b.difficulty] || 2)
  );
}

/**
 * Build diagnostic questions with a single batched call to the unified self-healing
 * Gemini client for plausible distractors, gracefully falling back to deterministic
 * algebraic perturbations if Gemini is rate-limited or unavailable.
 */
export async function buildDiagnosticQuestionsWithFallback(
  selected: PublishedExerciseCandidate[],
  options?: { allowGemini?: boolean }
): Promise<{ questions: DiagnosticQuestionItem[]; sourceMode: 'gemini' | 'deterministic' | 'mixed' }> {
  if (selected.length === 0) {
    return { questions: [], sourceMode: 'deterministic' };
  }

  const aiDistractorsMap = new Map<string, string[]>();

  if (options?.allowGemini !== false) {
    try {
      const promptItems = selected.map((ex, i) => ({
        index: i,
        exerciseId: ex.id,
        statement: ex.statement.slice(0, 320),
        correctAnswer: ex.finalAnswer.slice(0, 120),
      }));

      const { response } = await generateContentWithAutoDiscovery(
        () => ({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `أنت مصمم اختبارات تشخيصية لمنهج الرياضيات العراقي (السادس العلمي).\nلكل سؤال أدناه، اقترح 3 خيارات خاطئة (distractors) مقنعة علمياً ومختلفة عن الإجابة الصحيحة وعن بعضها البعض، تمثّل أخطاء شائعة حقيقية يقع فيها الطالب (مثل خطأ إشارة أو نسيان معامل أو خطأ جذر).\nأعد JSON فقط.\n\nالأسئلة:\n${JSON.stringify(promptItems)}`,
                },
              ],
            },
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      exerciseId: { type: Type.STRING },
                      distractors: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: ['exerciseId', 'distractors'],
                  },
                },
              },
              required: ['items'],
            },
          },
        }),
        { contextLabel: 'StudyOsDiagnostic', timeoutMs: 12000 }
      );

      const text = typeof response?.text === 'string' ? response.text : '';
      if (text) {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed?.items)) {
          for (const it of parsed.items) {
            if (it?.exerciseId && Array.isArray(it?.distractors)) {
              const cleaned = Array.from(
                new Set<string>(
                  it.distractors
                    .map((d: any) => String(d || '').trim())
                    .filter((d: string) => d.length > 0 && d.length <= 140)
                )
              ).slice(0, 3);
              if (cleaned.length === 3) {
                aiDistractorsMap.set(String(it.exerciseId), cleaned);
              }
            }
          }
        }
      }
    } catch {
      // Fall back cleanly to deterministic algebraic distractors
    }
  }

  let geminiHits = 0;
  let detHits = 0;

  const questions: DiagnosticQuestionItem[] = selected.map((ex) => {
    const aiD = aiDistractorsMap.get(ex.id)?.filter((d) => d !== ex.finalAnswer);
    let distractors: string[];
    if (aiD && aiD.length === 3) {
      distractors = aiD;
      geminiHits += 1;
    } else {
      distractors = generateDeterministicDistractors(ex.finalAnswer, ex.id);
      detHits += 1;
    }

    const rawOptions = [ex.finalAnswer, ...distractors].slice(0, 4);
    const shuffled = seededShuffle(rawOptions, `diag-opt-${ex.id}`);
    const correctOptionIndex = Math.max(0, shuffled.indexOf(ex.finalAnswer));

    return {
      exerciseId: ex.id,
      chapterId: ex.chapterId,
      chapterTitle: ex.chapterTitle,
      unitId: ex.unitId,
      lessonTitle: ex.lessonTitle,
      difficulty: ex.difficulty,
      isMinisterial: ex.isMinisterial,
      statement: ex.statement,
      options: shuffled,
      correctOptionIndex,
      finalAnswer: ex.finalAnswer,
      commonMistake: ex.commonMistake || null,
    };
  });

  const sourceMode =
    geminiHits === questions.length
      ? 'gemini'
      : detHits === questions.length
      ? 'deterministic'
      : 'mixed';

  return { questions, sourceMode };
}

/**
 * Compact persisted Study OS state strictly under STUDY_OS_STATE_MAX_BYTES (14 KB).
 */
export function compactStudyOsState(state: StoredStudyOsState): StoredStudyOsState {
  const next: StoredStudyOsState = {
    version: 1,
    profile: { ...state.profile },
    masteryByUnit: { ...state.masteryByUnit },
    dailyMissionDateIso: state.dailyMissionDateIso,
    dailyMissionTasks: state.dailyMissionTasks.slice(0, 6).map((t) => ({
      ...t,
      title: t.title.slice(0, 90),
      subtitle: t.subtitle.slice(0, 110),
      priorityReason: t.priorityReason.slice(0, 45),
    })),
    lastRescheduleDateIso: state.lastRescheduleDateIso ?? null,
    lastRescheduleMissedDays: state.lastRescheduleMissedDays ?? null,
    totalPracticeSignals: state.totalPracticeSignals ?? 0,
    mistakeLog: Array.isArray(state.mistakeLog)
      ? [...state.mistakeLog]
          .sort((a, b) => {
            const rank = (s: string) => (s === 'active' ? 0 : s === 'improving' ? 1 : 2);
            return rank(a.status) - rank(b.status) || String(b.lastSeenIso).localeCompare(String(a.lastSeenIso));
          })
          .slice(0, 50)
          .map((m) => ({
            ...m,
            lessonTitle: String(m.lessonTitle || '').slice(0, 50),
            titleAr: String(m.titleAr || '').slice(0, 65),
            whatWentWrongAr: String(m.whatWentWrongAr || '').slice(0, 120),
            howToAvoidAr: String(m.howToAvoidAr || '').slice(0, 120),
          }))
      : [],
    repairedPrerequisites: Array.isArray(state.repairedPrerequisites)
      ? state.repairedPrerequisites.slice(0, 30).map((r) => ({
          skillId: r.skillId,
          titleAr: String(r.titleAr || '').slice(0, 60),
          repairedAtIso: String(r.repairedAtIso || ''),
        }))
      : [],
    examHistory: Array.isArray(state.examHistory)
      ? state.examHistory.slice(0, 12)
      : [],
    ...(state.focusStats
      ? {
          focusStats: {
            totalFocusMinutes: Math.max(0, Math.round(Number(state.focusStats.totalFocusMinutes) || 0)),
            completedSessions: Math.max(0, Math.round(Number(state.focusStats.completedSessions) || 0)),
            todayDateIso: String(state.focusStats.todayDateIso || '').slice(0, 10),
            todayFocusMinutes: Math.max(0, Math.round(Number(state.focusStats.todayFocusMinutes) || 0)),
            recentDays: Array.isArray(state.focusStats.recentDays)
              ? state.focusStats.recentDays
                  .filter((d) => d && typeof d.dateIso === 'string')
                  .slice(-14)
                  .map((d) => ({
                    dateIso: d.dateIso.slice(0, 10),
                    minutes: Math.max(0, Math.round(Number(d.minutes) || 0)),
                  }))
              : [],
          },
        }
      : {}),
    updatedAtIso: new Date().toISOString(),
  };

  // Truncate unit titles & prune oldest entries only if exceeding 14 KB
  for (const [k, v] of Object.entries(next.masteryByUnit)) {
    next.masteryByUnit[k] = {
      ...v,
      title: String(v.title || '').slice(0, 60),
    };
  }

  let json = JSON.stringify(next);
  if (Buffer.byteLength(json, 'utf8') > STUDY_OS_STATE_MAX_BYTES) {
    const entries = Object.entries(next.masteryByUnit).sort((a, b) =>
      String(b[1].lastPracticedIso || '').localeCompare(String(a[1].lastPracticedIso || ''))
    );
    next.masteryByUnit = {};
    for (const [k, v] of entries) {
      next.masteryByUnit[k] = v;
      if (Buffer.byteLength(JSON.stringify(next), 'utf8') > STUDY_OS_STATE_MAX_BYTES - 1024) {
        delete next.masteryByUnit[k];
        break;
      }
    }
    json = JSON.stringify(next);
  }

  return JSON.parse(json) as StoredStudyOsState;
}
