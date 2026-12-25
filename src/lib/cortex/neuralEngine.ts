/**
 * Miyar Cortex (نواة مِعيار العصبية) — Phase 2
 * Hybrid Neural-Probabilistic Knowledge Tracing + Ebbinghaus Decay + Graph Propagation.
 *
 * Designed with an explicit `CortexInferenceAdapter` contract so a trained ONNX/PyTorch
 * DKT/AKT model can replace the default feedforward adapter seamlessly in the future.
 *
 * Pure TypeScript module (zero runtime dependencies) safe for both browser & Node/Vercel runtimes.
 */

import {
  ERROR_DNA_TAXONOMY,
  ErrorDnaType,
  IRAQI_MATH_KNOWLEDGE_GRAPH,
  getDownstreamDependents,
  getSkillNode,
  getUpstreamPrerequisites,
} from './knowledgeGraph';

export const CORTEX_PROFILE_VERSION = 2;

export interface SkillMasteryState {
  skillId: string;
  mastery: number; // [0, 1] latent mastery probability
  retentionHalfLifeDays: number; // Ebbinghaus half-life in days
  attempts: number;
  correctCount: number;
  wrongCount: number;
  hintCount: number;
  avgHesitationMs: number;
  velocity: number; // Exponential moving mastery delta per interaction
  lastSeenAt: string; // ISO timestamp
  lastOutcome: 'correct' | 'wrong' | 'study' | 'tutor' | 'backprop';
}

export type CortexInteractionSource =
  | 'question_attempt'
  | 'lesson_reread'
  | 'ai_tutor'
  | 'focus_hotspot';

export interface CortexInteractionInput {
  skillId: string;
  source: CortexInteractionSource;
  isCorrect?: boolean;
  itemDifficulty?: number; // [0, 1], default 0.55
  hesitationMs?: number;
  totalTimeMs?: number;
  hintUsed?: boolean;
  errorDna?: ErrorDnaType;
  confusionLevel?: 1 | 2 | 3; // For AI Tutor escalations
  scrollBackCount?: number; // For lesson rereads
  dwellMs?: number; // For lesson rereads / study hotspots
  timestampMs?: number;
}

export interface PropagatedPenalty {
  skillId: string;
  depth: number;
  penalty: number;
  reason: ErrorDnaType | 'hesitation_gap';
}

export interface CortexInferenceOutput {
  inputVector: [number, number, number, number, number, number, number];
  neuralActivation: number;
  updatedMastery: number;
  learningVelocity: number;
  retentionHalfLifeDays: number;
  retentionNow: number;
  propagatedPenalties: PropagatedPenalty[];
}

export interface RootCauseWeakness {
  skillId: string;
  titleAr: string;
  titleEn: string;
  chapterTitleAr: string;
  chapterTitleEn: string;
  mastery: number; // [0, 1]
  effectiveMastery: number; // [0, 1] after Ebbinghaus decay
  downstreamBlockedCount: number;
  severityScore: number; // [0, 100]
  primaryErrorDna?: ErrorDnaType;
}

export interface ErrorDnaSummary {
  type: ErrorDnaType;
  labelAr: string;
  labelEn: string;
  count: number;
  remediationHintAr: string;
  remediationHintEn: string;
}

export interface ChapterReadinessScore {
  chapterNumber: 1 | 2 | 3 | 4 | 5 | 6;
  titleAr: string;
  titleEn: string;
  readiness: number; // [0, 100]
  masteryAvg: number; // [0, 1]
  retentionAvg: number; // [0, 1]
  trackedSkills: number;
  totalSkills: number;
}

export interface MinisterialReadinessPrediction {
  score: number; // Predicted /100
  low: number; // Confidence lower bound /100
  high: number; // Confidence upper bound /100
  confidence: number; // [0, 1]
  chapterScores: ChapterReadinessScore[];
}

export interface ZpdRecommendation {
  skillId: string;
  chapterNumber: 1 | 2 | 3 | 4 | 5 | 6;
  titleAr: string;
  titleEn: string;
  chapterTitleAr: string;
  chapterTitleEn: string;
  effectiveMastery: number;
  retention: number;
  zpdScore: number; // Higher = better score gain per study hour
  reasonType: 'zpd_sweet_spot' | 'retention_decay' | 'prerequisite_root_cause';
  reasonAr: string;
  reasonEn: string;
}

export interface StudentCognitiveProfile {
  schemaVersion: number;
  skillMasteryMap: Record<string, SkillMasteryState>;
  errorDnaCounts: Partial<Record<ErrorDnaType, number>>;
  topErrorDna: ErrorDnaSummary[];
  rootCauseWeaknesses: RootCauseWeakness[];
  focusTopics: ZpdRecommendation[];
  predictedMinisterialScore: MinisterialReadinessPrediction;
  learningVelocity: number; // Global EMA learning pace
  totalInteractions: number;
  /** Small calibrated online bias vector persisted for per-student personalization. */
  calibrationBias?: number;
  lastUpdatedAt: string;
}

/**
 * Pluggable inference interface — allows swapping the default Hybrid Neural-Logistic
 * tracer with a compiled ONNX Runtime or external PyTorch DKT/AKT model service later.
 */
export interface CortexInferenceAdapter {
  readonly modelId: string;
  infer(params: {
    skillId: string;
    state: SkillMasteryState;
    interaction: CortexInteractionInput;
    prerequisiteAverageMastery: number;
    calibrationBias: number;
    nowMs: number;
  }): CortexInferenceOutput;
}

const DEFAULT_PRIOR_MASTERY = 0.42;
const DEFAULT_HALF_LIFE_DAYS = 5.0;
const MIN_MASTERY = 0.02;
const MAX_MASTERY = 0.99;

// Compact deterministic 2-layer feedforward weights (Input: 7 -> Hidden: 6 -> Output: 1)
// Input order:
// [0] priorMastery, [1] itemDifficulty, [2] normalizedHesitation, [3] hintPenalty,
// [4] timeDecaySinceLastSeen, [5] prerequisiteAverageMastery, [6] errorDnaSeverity
const W1: readonly (readonly number[])[] = [
  [1.45, -0.45, -0.35, -0.55, -0.65, 0.72, -0.5],
  [0.85, 0.95, -0.25, -0.45, -0.35, 0.55, -0.65],
  [-0.75, 0.3, 0.85, 0.65, 0.55, -0.6, 0.95],
  [1.1, -0.2, -0.55, -0.7, -0.4, 0.9, -0.45],
  [0.6, -0.75, -0.4, -0.35, -0.8, 0.4, -0.3],
  [-0.5, 0.45, 0.7, 0.8, 0.45, -0.55, 0.85],
];

const B1: readonly number[] = [-0.25, -0.15, -0.35, -0.2, 0.1, -0.3];
const W2: readonly number[] = [0.95, 0.6, -0.85, 0.75, 0.5, -0.75];
const B2 = -0.15;

const MS_PER_DAY = 86_400_000;
const LN2 = Math.LN2;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 4): number {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

function sigmoid(z: number): number {
  const clipped = clamp(z, -16, 16);
  return 1 / (1 + Math.exp(-clipped));
}

function daysBetween(lastSeenIso: string | undefined, nowMs: number): number {
  if (!lastSeenIso) return 0;
  const parsed = Date.parse(lastSeenIso);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, (nowMs - parsed) / MS_PER_DAY);
}

/**
 * Ebbinghaus retention factor R ∈ (0, 1] using half-life decay:
 * R(t) = 2^(-t / halfLifeDays) = exp(-ln(2) * t / halfLifeDays)
 */
export function computeEffectiveRetention(
  state: Pick<SkillMasteryState, 'retentionHalfLifeDays' | 'lastSeenAt'> | undefined,
  nowMs: number = Date.now()
): number {
  if (!state) return 1;
  const days = daysBetween(state.lastSeenAt, nowMs);
  if (days <= 0) return 1;
  const halfLife = clamp(state.retentionHalfLifeDays || DEFAULT_HALF_LIFE_DAYS, 1, 180);
  return clamp(Math.exp((-LN2 * days) / halfLife), 0.12, 1);
}

/**
 * Effective retrievable mastery blends latent mastery with current Ebbinghaus retention.
 */
export function computeEffectiveMastery(
  state: SkillMasteryState | undefined,
  nowMs: number = Date.now()
): number {
  if (!state) return DEFAULT_PRIOR_MASTERY;
  const retention = computeEffectiveRetention(state, nowMs);
  // Retain a small floor of procedural memory (35%) while decaying active recall (65%)
  return clamp(state.mastery * (0.35 + 0.65 * retention), MIN_MASTERY, MAX_MASTERY);
}

function computePrerequisiteAverage(
  skillId: string,
  skillMap: Record<string, SkillMasteryState>,
  nowMs: number
): number {
  const node = getSkillNode(skillId);
  if (!node || node.prerequisites.length === 0) return 0.55;
  let sum = 0;
  for (const prereqId of node.prerequisites) {
    sum += computeEffectiveMastery(skillMap[prereqId], nowMs);
  }
  return clamp(sum / node.prerequisites.length, MIN_MASTERY, MAX_MASTERY);
}

function createInitialSkillState(skillId: string, nowIso: string): SkillMasteryState {
  return {
    skillId,
    mastery: DEFAULT_PRIOR_MASTERY,
    retentionHalfLifeDays: DEFAULT_HALF_LIFE_DAYS,
    attempts: 0,
    correctCount: 0,
    wrongCount: 0,
    hintCount: 0,
    avgHesitationMs: 0,
    velocity: 0,
    lastSeenAt: nowIso,
    lastOutcome: 'study',
  };
}

/**
 * Default hybrid 2-layer feedforward neural-logistic knowledge tracer with
 * Ebbinghaus forgetting dynamics and graph backward error propagation.
 */
export class HybridNeuralKnowledgeTracer implements CortexInferenceAdapter {
  public readonly modelId = 'miyar-cortex-hybrid-nn-v2';

  public infer(params: {
    skillId: string;
    state: SkillMasteryState;
    interaction: CortexInteractionInput;
    prerequisiteAverageMastery: number;
    calibrationBias: number;
    nowMs: number;
  }): CortexInferenceOutput {
    const { skillId, state, interaction, prerequisiteAverageMastery, calibrationBias, nowMs } = params;

    const priorMastery = clamp(state.mastery, MIN_MASTERY, MAX_MASTERY);
    const retentionNow = computeEffectiveRetention(state, nowMs);
    const effPrior = clamp(priorMastery * (0.35 + 0.65 * retentionNow), MIN_MASTERY, MAX_MASTERY);

    const itemDifficulty = clamp(interaction.itemDifficulty ?? 0.55, 0.1, 0.98);
    const normalizedHesitation = clamp((interaction.hesitationMs ?? 0) / 90_000, 0, 1);
    const hintPenalty = interaction.hintUsed ? 1 : 0;
    const timeDecaySinceLastSeen = clamp(1 - retentionNow, 0, 1);
    const prereqAvg = clamp(prerequisiteAverageMastery, MIN_MASTERY, MAX_MASTERY);
    const errorMeta = interaction.errorDna ? ERROR_DNA_TAXONOMY[interaction.errorDna] : undefined;
    const errorDnaSeverity = errorMeta ? clamp((errorMeta.severityWeight - 1.0) / 1.0, 0.15, 1.0) : 0;

    const inputVector: [number, number, number, number, number, number, number] = [
      round(effPrior),
      round(itemDifficulty),
      round(normalizedHesitation),
      round(hintPenalty),
      round(timeDecaySinceLastSeen),
      round(prereqAvg),
      round(errorDnaSeverity),
    ];

    // Layer 1: hidden = tanh(W1 * x + b1)
    const hidden: number[] = new Array(W1.length);
    for (let j = 0; j < W1.length; j++) {
      let z = B1[j];
      const row = W1[j];
      for (let i = 0; i < inputVector.length; i++) {
        z += row[i] * inputVector[i];
      }
      hidden[j] = Math.tanh(z);
    }

    // Layer 2: neuralActivation = sigmoid(W2 * hidden + b2 + calibrationBias)
    let logit = B2 + clamp(calibrationBias, -0.8, 0.8);
    for (let j = 0; j < hidden.length; j++) {
      logit += W2[j] * hidden[j];
    }
    const neuralActivation = sigmoid(logit);

    // Hybrid posterior update conditioned on the interaction type
    let updatedMastery = effPrior;
    let nextHalfLife = clamp(state.retentionHalfLifeDays || DEFAULT_HALF_LIFE_DAYS, 1.5, 120);
    const propagatedPenalties: PropagatedPenalty[] = [];

    if (interaction.source === 'question_attempt') {
      const isCorrect = interaction.isCorrect === true;

      if (isCorrect) {
        // Confident solve yields strongest gain; hint-assisted or slow solve yields moderate gain
        const neuralLift = 0.04 + 0.06 * (1 - Math.abs(neuralActivation - effPrior));
        const difficultyBonus = 0.055 * itemDifficulty;
        const fluencyFactor = (1 - 0.35 * normalizedHesitation) * (hintPenalty ? 0.52 : 1.0);
        const surpriseFactor = clamp(1 - effPrior, 0.12, 1.0);
        const rawGain = (neuralLift + difficultyBonus) * fluencyFactor * (0.55 + 0.85 * surpriseFactor);
        updatedMastery = clamp(effPrior + Math.max(0.015, rawGain), MIN_MASTERY, MAX_MASTERY);

        // Spacing effect: successful recall strengthens memory half-life
        const growthMultiplier = hintPenalty ? 1.15 : 1.38 + 0.25 * itemDifficulty;
        nextHalfLife = clamp(nextHalfLife * growthMultiplier, 2, 120);
      } else {
        // Failure drops mastery proportional to error DNA severity, hint reliance, and easier-item surprise
        const severityBoost = errorMeta ? errorMeta.severityWeight : 1.15;
        const easeSurprise = 0.65 + 0.6 * (1 - itemDifficulty);
        const nnUncertainty = 0.85 + 0.3 * neuralActivation;
        const rawDrop = 0.085 * severityBoost * easeSurprise * nnUncertainty * (hintPenalty ? 1.15 : 1.0);
        updatedMastery = clamp(effPrior - Math.max(0.035, rawDrop), MIN_MASTERY, MAX_MASTERY);

        // Failed recall shortens half-life so skill surfaces sooner in ZPD review
        nextHalfLife = clamp(nextHalfLife * 0.72, 1.5, 90);

        // Graph backward propagation along prerequisites on high hesitation or diagnostic Error DNA
        if (interaction.errorDna || normalizedHesitation >= 0.35) {
          const upstream = getUpstreamPrerequisites(skillId, { maxDepth: 3 });
          const hesitationMult = 0.75 + 0.6 * normalizedHesitation;
          const dnaMult = errorMeta ? 0.65 + 0.45 * errorMeta.severityWeight : 0.75;
          const basePenalty = 0.055 * hesitationMult * dnaMult;
          const reason: ErrorDnaType | 'hesitation_gap' = interaction.errorDna || 'hesitation_gap';

          // Track exact BFS depth using a simple map
          const startNode = getSkillNode(skillId);
          const depthMap = new Map<string, number>();
          if (startNode) {
            for (const p of startNode.prerequisites) depthMap.set(p, 1);
          }

          for (const node of upstream) {
            const d = depthMap.get(node.id) ?? 2;
            for (const parentPrereq of node.prerequisites) {
              if (!depthMap.has(parentPrereq)) {
                depthMap.set(parentPrereq, d + 1);
              }
            }
            const penalty = clamp(round(basePenalty * Math.pow(0.55, d - 1)), 0.01, 0.14);
            propagatedPenalties.push({
              skillId: node.id,
              depth: d,
              penalty,
              reason,
            });
          }
        }
      }
    } else if (interaction.source === 'ai_tutor') {
      const level = interaction.confusionLevel ?? 2;
      // Escalating to AI Tutor indicates friction, tempered slightly by active learning
      const drop = level === 3 ? 0.065 : level === 2 ? 0.04 : 0.015;
      updatedMastery = clamp(effPrior - drop, MIN_MASTERY, MAX_MASTERY);
      nextHalfLife = clamp(nextHalfLife * (level === 3 ? 0.85 : 0.93), 1.5, 90);
    } else if (interaction.source === 'lesson_reread') {
      const scrollBacks = interaction.scrollBackCount ?? 1;
      const highFriction = scrollBacks >= 3 || (interaction.dwellMs ?? 0) > 120_000;
      updatedMastery = highFriction
        ? clamp(effPrior - 0.03, MIN_MASTERY, MAX_MASTERY)
        : clamp(effPrior + 0.015, MIN_MASTERY, MAX_MASTERY);
      if (!highFriction) {
        nextHalfLife = clamp(nextHalfLife * 1.08, 2, 100);
      }
    } else {
      // focus_hotspot — mild reinforcement from active study dwell
      const minutes = clamp((interaction.dwellMs ?? 60_000) / 60_000, 0.5, 25);
      updatedMastery = clamp(effPrior + Math.min(0.025, minutes * 0.004), MIN_MASTERY, MAX_MASTERY);
      nextHalfLife = clamp(nextHalfLife * 1.05, 2, 100);
    }

    const delta = updatedMastery - effPrior;
    const learningVelocity = clamp(0.65 * (state.velocity || 0) + 0.35 * delta, -0.5, 0.5);

    return {
      inputVector,
      neuralActivation: round(neuralActivation),
      updatedMastery: round(updatedMastery),
      learningVelocity: round(learningVelocity),
      retentionHalfLifeDays: round(nextHalfLife, 2),
      retentionNow: round(retentionNow),
      propagatedPenalties,
    };
  }
}

export const defaultCortexAdapter: CortexInferenceAdapter = new HybridNeuralKnowledgeTracer();

const CHAPTER_TITLES: Record<1 | 2 | 3 | 4 | 5 | 6, { ar: string; en: string }> = {
  1: { ar: 'الأعداد المركبة', en: 'Complex Numbers' },
  2: { ar: 'القطوع المخروطية', en: 'Conic Sections' },
  3: { ar: 'التفاضل', en: 'Differentiation' },
  4: { ar: 'التكامل', en: 'Integration' },
  5: { ar: 'المعادلات التفاضلية', en: 'Differential Equations' },
  6: { ar: 'الهندسة الفضائية', en: 'Solid Geometry' },
};

/**
 * Iraqi 6th Preparatory Scientific Ministerial exam chapter weight distribution (sums to 1.0).
 */
const CHAPTER_EXAM_WEIGHTS: Record<1 | 2 | 3 | 4 | 5 | 6, number> = {
  1: 0.16,
  2: 0.16,
  3: 0.25,
  4: 0.22,
  5: 0.11,
  6: 0.10,
};

/**
 * Predicts the student's Iraqi Ministerial Exam readiness score (/100) with confidence bounds.
 */
export function predictMinisterialScore(
  skillMap: Record<string, SkillMasteryState>,
  nowMs: number = Date.now()
): MinisterialReadinessPrediction {
  const chapterNums: (1 | 2 | 3 | 4 | 5 | 6)[] = [1, 2, 3, 4, 5, 6];
  const chapterScores: ChapterReadinessScore[] = [];

  let weightedTotal = 0;
  let totalTrackedWeight = 0;
  let totalSkillWeight = 0;
  let totalObservations = 0;

  for (const chNum of chapterNums) {
    const nodes = IRAQI_MATH_KNOWLEDGE_GRAPH.filter((n) => n.chapterNumber === chNum);
    let chWeightSum = 0;
    let chMasterySum = 0;
    let chRetentionSum = 0;
    let trackedCount = 0;

    for (const node of nodes) {
      const state = skillMap[node.id];
      const w = node.ministerialWeight;
      chWeightSum += w;
      totalSkillWeight += w;

      if (state && (state.attempts > 0 || state.lastOutcome !== 'study')) {
        const ret = computeEffectiveRetention(state, nowMs);
        const eff = clamp(state.mastery * (0.35 + 0.65 * ret), MIN_MASTERY, MAX_MASTERY);
        chMasterySum += eff * w;
        chRetentionSum += ret * w;
        trackedCount += 1;
        totalTrackedWeight += w;
        totalObservations += Math.max(1, state.attempts);
      } else {
        // Conservative baseline prior for unpracticed skills
        chMasterySum += 0.38 * w;
        chRetentionSum += 0.7 * w;
      }
    }

    const masteryAvg = chWeightSum > 0 ? chMasterySum / chWeightSum : 0.38;
    const retentionAvg = chWeightSum > 0 ? chRetentionSum / chWeightSum : 0.7;
    const readiness = Math.round(clamp((masteryAvg * 0.85 + retentionAvg * 0.15) * 100, 0, 100));

    chapterScores.push({
      chapterNumber: chNum,
      titleAr: CHAPTER_TITLES[chNum].ar,
      titleEn: CHAPTER_TITLES[chNum].en,
      readiness,
      masteryAvg: round(masteryAvg, 3),
      retentionAvg: round(retentionAvg, 3),
      trackedSkills: trackedCount,
      totalSkills: nodes.length,
    });

    weightedTotal += readiness * CHAPTER_EXAM_WEIGHTS[chNum];
  }

  const coverageRatio = totalSkillWeight > 0 ? totalTrackedWeight / totalSkillWeight : 0;
  const observationFactor = clamp(totalObservations / 40, 0, 1);
  const confidence = round(clamp(0.3 + 0.45 * coverageRatio + 0.25 * observationFactor, 0.25, 0.96), 2);

  const halfSpread = Math.round(clamp(12 - 8.5 * confidence, 3, 12));
  const score = Math.round(clamp(weightedTotal, 0, 100));
  const low = Math.round(clamp(score - halfSpread, 0, score));
  const high = Math.round(clamp(score + halfSpread, score, 100));

  return {
    score,
    low,
    high,
    confidence,
    chapterScores,
  };
}

/**
 * Selects optimal next skills in the Zone of Proximal Development (effective mastery 0.45–0.75)
 * or with decaying Ebbinghaus retention to maximize ministerial score gain per study hour.
 */
export function selectOptimalNextSkills(
  skillMap: Record<string, SkillMasteryState>,
  nowMs: number = Date.now(),
  limit = 4
): ZpdRecommendation[] {
  const candidates: ZpdRecommendation[] = [];

  for (const node of IRAQI_MATH_KNOWLEDGE_GRAPH) {
    const state = skillMap[node.id];
    const effMastery = computeEffectiveMastery(state, nowMs);
    const retention = computeEffectiveRetention(state, nowMs);
    const downstreamCount = getDownstreamDependents(node.id).length;
    const isPracticed = Boolean(state && (state.attempts > 0 || state.wrongCount > 0));

    // Distance score peaks inside the ZPD band [0.45, 0.75] (centered at 0.60)
    const inZpdBand = effMastery >= 0.45 && effMastery <= 0.75;
    const zpdProximity = inZpdBand
      ? 1.0 - Math.abs(effMastery - 0.6) / 0.35
      : effMastery < 0.45
      ? 0.55 + 0.35 * (effMastery / 0.45)
      : Math.max(0.05, 1.0 - (effMastery - 0.75) * 3.2);

    const decayUrgency = isPracticed && retention < 0.78 ? (1 - retention) * 1.15 : 0;
    const rootCauseBoost = isPracticed && effMastery < 0.55 && downstreamCount > 0
      ? Math.min(0.65, downstreamCount * 0.14)
      : 0;
    const examWeightBoost = (node.ministerialWeight / 5) * 0.45;
    const practicedBoost = isPracticed ? 0.35 : 0;

    const zpdScore = round(
      zpdProximity + decayUrgency + rootCauseBoost + examWeightBoost + practicedBoost,
      3
    );

    let reasonType: ZpdRecommendation['reasonType'] = 'zpd_sweet_spot';
    let reasonAr = `أقرب مهارة لتحقيق قفزة سريعة في ${node.chapterTitleAr}`;
    let reasonEn = `High-leverage next step in ${node.chapterTitleEn}`;

    if (rootCauseBoost >= 0.25 && effMastery < 0.55) {
      reasonType = 'prerequisite_root_cause';
      reasonAr = `أساس محوري يفتح فهم مهارات متقدمة في ${node.chapterTitleAr}`;
      reasonEn = `Core foundation unlocking advanced ${node.chapterTitleEn} skills`;
    } else if (decayUrgency >= 0.25) {
      reasonType = 'retention_decay';
      reasonAr = `مراجعة ذكية لتثبيت الحفظ قبل نسيان خطوات الحل`;
      reasonEn = `Timely refresh to reinforce memory before fade`;
    }

    candidates.push({
      skillId: node.id,
      chapterNumber: node.chapterNumber,
      titleAr: node.titleAr,
      titleEn: node.titleEn,
      chapterTitleAr: node.chapterTitleAr,
      chapterTitleEn: node.chapterTitleEn,
      effectiveMastery: round(effMastery, 3),
      retention: round(retention, 3),
      zpdScore,
      reasonType,
      reasonAr,
      reasonEn,
    });
  }

  return candidates
    .sort((a, b) => b.zpdScore - a.zpdScore)
    .slice(0, Math.max(1, limit));
}

export function selectOptimalNextSkill(
  skillMap: Record<string, SkillMasteryState>,
  nowMs: number = Date.now()
): ZpdRecommendation {
  return selectOptimalNextSkills(skillMap, nowMs, 1)[0];
}

function computeRootCauseWeaknesses(
  skillMap: Record<string, SkillMasteryState>,
  errorDnaCounts: Partial<Record<ErrorDnaType, number>>,
  nowMs: number
): RootCauseWeakness[] {
  const topDnaEntry = (Object.entries(errorDnaCounts) as Array<[ErrorDnaType, number]>)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])[0];

  const items: RootCauseWeakness[] = [];

  for (const state of Object.values(skillMap)) {
    const node = getSkillNode(state.skillId);
    if (!node) continue;
    const eff = computeEffectiveMastery(state, nowMs);
    if (eff >= 0.68 && state.wrongCount === 0) continue;

    const downstreamBlockedCount = getDownstreamDependents(state.skillId).length;
    const gap = clamp(1 - eff, 0, 1);
    const severityScore = Math.round(
      clamp(
        gap * 65 +
          Math.min(20, downstreamBlockedCount * 4) +
          Math.min(15, state.wrongCount * 3.5),
        0,
        100
      )
    );

    const matchedDna = node.commonErrorDnas.find((d) => (errorDnaCounts[d] || 0) > 0) || topDnaEntry?.[0];

    items.push({
      skillId: node.id,
      titleAr: node.titleAr,
      titleEn: node.titleEn,
      chapterTitleAr: node.chapterTitleAr,
      chapterTitleEn: node.chapterTitleEn,
      mastery: round(state.mastery, 3),
      effectiveMastery: round(eff, 3),
      downstreamBlockedCount,
      severityScore,
      ...(matchedDna ? { primaryErrorDna: matchedDna } : {}),
    });
  }

  return items.sort((a, b) => b.severityScore - a.severityScore).slice(0, 5);
}

function computeTopErrorDna(
  errorDnaCounts: Partial<Record<ErrorDnaType, number>>
): ErrorDnaSummary[] {
  return (Object.entries(errorDnaCounts) as Array<[ErrorDnaType, number]>)
    .filter(([type, count]) => count > 0 && Boolean(ERROR_DNA_TAXONOMY[type]))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([type, count]) => {
      const meta = ERROR_DNA_TAXONOMY[type];
      return {
        type,
        labelAr: meta.labelAr,
        labelEn: meta.labelEn,
        count,
        remediationHintAr: meta.remediationHintAr,
        remediationHintEn: meta.remediationHintEn,
      };
    });
}

export function buildEmptyCognitiveProfile(nowIso: string = new Date().toISOString()): StudentCognitiveProfile {
  const nowMs = Date.parse(nowIso) || Date.now();
  return {
    schemaVersion: CORTEX_PROFILE_VERSION,
    skillMasteryMap: {},
    errorDnaCounts: {},
    topErrorDna: [],
    rootCauseWeaknesses: [],
    focusTopics: selectOptimalNextSkills({}, nowMs, 4),
    predictedMinisterialScore: predictMinisterialScore({}, nowMs),
    learningVelocity: 0,
    totalInteractions: 0,
    calibrationBias: 0,
    lastUpdatedAt: nowIso,
  };
}

/**
 * Pure state-transition function that updates a student's cognitive profile with a single
 * learning interaction using the active `CortexInferenceAdapter` (defaults to Hybrid NN).
 */
export function applyInteractionToProfile(
  existing: StudentCognitiveProfile | null | undefined,
  interaction: CortexInteractionInput,
  nowMs: number = interaction.timestampMs ?? Date.now(),
  adapter: CortexInferenceAdapter = defaultCortexAdapter
): StudentCognitiveProfile {
  const nowIso = new Date(nowMs).toISOString();
  const base = existing || buildEmptyCognitiveProfile(nowIso);

  const skillId = interaction.skillId;
  if (!getSkillNode(skillId)) {
    return base;
  }

  const nextSkillMap: Record<string, SkillMasteryState> = {};
  for (const [k, v] of Object.entries(base.skillMasteryMap || {})) {
    nextSkillMap[k] = { ...v };
  }

  const nextErrorCounts: Partial<Record<ErrorDnaType, number>> = {
    ...(base.errorDnaCounts || {}),
  };

  const prevState = nextSkillMap[skillId] || createInitialSkillState(skillId, nowIso);
  const prereqAvg = computePrerequisiteAverage(skillId, nextSkillMap, nowMs);
  const calibrationBias = clamp(base.calibrationBias ?? 0, -0.6, 0.6);

  const inference = adapter.infer({
    skillId,
    state: prevState,
    interaction,
    prerequisiteAverageMastery: prereqAvg,
    calibrationBias,
    nowMs,
  });

  const isAttempt = interaction.source === 'question_attempt';
  const nextAttempts = prevState.attempts + (isAttempt ? 1 : 0);
  const prevHesAvg = prevState.avgHesitationMs || 0;
  const nextHesAvg =
    isAttempt && interaction.hesitationMs !== undefined
      ? Math.round(
          nextAttempts > 1
            ? (prevHesAvg * (nextAttempts - 1) + interaction.hesitationMs) / nextAttempts
            : interaction.hesitationMs
        )
      : prevHesAvg;

  nextSkillMap[skillId] = {
    skillId,
    mastery: inference.updatedMastery,
    retentionHalfLifeDays: inference.retentionHalfLifeDays,
    attempts: nextAttempts,
    correctCount: prevState.correctCount + (isAttempt && interaction.isCorrect ? 1 : 0),
    wrongCount: prevState.wrongCount + (isAttempt && interaction.isCorrect === false ? 1 : 0),
    hintCount: prevState.hintCount + (interaction.hintUsed ? 1 : 0),
    avgHesitationMs: nextHesAvg,
    velocity: inference.learningVelocity,
    lastSeenAt: nowIso,
    lastOutcome:
      interaction.source === 'question_attempt'
        ? interaction.isCorrect
          ? 'correct'
          : 'wrong'
        : interaction.source === 'ai_tutor'
        ? 'tutor'
        : 'study',
  };

  // Record Error DNA frequency
  if (interaction.errorDna && ERROR_DNA_TAXONOMY[interaction.errorDna]) {
    nextErrorCounts[interaction.errorDna] = (nextErrorCounts[interaction.errorDna] || 0) + 1;
  }

  // Graph Backward Propagation: gently lower upstream prerequisite mastery so root cause surfaces
  for (const prop of inference.propagatedPenalties) {
    const upstreamPrev = nextSkillMap[prop.skillId] || createInitialSkillState(prop.skillId, nowIso);
    const decayedPrior = computeEffectiveMastery(upstreamPrev, nowMs);
    nextSkillMap[prop.skillId] = {
      ...upstreamPrev,
      mastery: round(clamp(decayedPrior - prop.penalty, MIN_MASTERY, MAX_MASTERY)),
      lastOutcome: 'backprop',
      lastSeenAt: upstreamPrev.lastSeenAt || nowIso,
    };
  }

  // Online gradient calibration of student-specific bias on question attempts
  let nextBias = calibrationBias;
  if (isAttempt && typeof interaction.isCorrect === 'boolean') {
    const target = interaction.isCorrect ? 1 : 0;
    const err = target - inference.neuralActivation;
    const lr = 0.04;
    nextBias = round(clamp(calibrationBias + lr * err, -0.6, 0.6));
  }

  const nextGlobalVelocity = round(
    clamp(0.75 * (base.learningVelocity || 0) + 0.25 * inference.learningVelocity, -0.5, 0.5)
  );

  return {
    schemaVersion: CORTEX_PROFILE_VERSION,
    skillMasteryMap: nextSkillMap,
    errorDnaCounts: nextErrorCounts,
    topErrorDna: computeTopErrorDna(nextErrorCounts),
    rootCauseWeaknesses: computeRootCauseWeaknesses(nextSkillMap, nextErrorCounts, nowMs),
    focusTopics: selectOptimalNextSkills(nextSkillMap, nowMs, 4),
    predictedMinisterialScore: predictMinisterialScore(nextSkillMap, nowMs),
    learningVelocity: nextGlobalVelocity,
    totalInteractions: (base.totalInteractions || 0) + 1,
    calibrationBias: nextBias,
    lastUpdatedAt: nowIso,
  };
}

/**
 * Formats a concise, strictly privacy-safe cognitive guidance block for the AI Tutor system prompt.
 * Explicitly instructs the tutor NOT to mention telemetry, tracking, algorithms, or data collection.
 */
export function formatCortexTutorContextBlock(
  profile: StudentCognitiveProfile | null | undefined,
  language: 'ar' | 'en' = 'ar'
): string {
  if (!profile || profile.totalInteractions < 1) return '';

  const weakList = (profile.rootCauseWeaknesses || []).slice(0, 3);
  const topTraps = (profile.topErrorDna || []).slice(0, 3);
  const pace =
    profile.learningVelocity > 0.04
      ? language === 'en' ? 'Accelerating steadily' : 'يتقدّم بثبات وسرعة متصاعدة'
      : profile.learningVelocity < -0.02
      ? language === 'en' ? 'Needs calm step-by-step reinforcement' : 'يحتاج تثبيتاً هادئاً وخطوات تدريجية'
      : language === 'en' ? 'Steady balanced pace' : 'وتيرة تعلم متوازنة';

  const lines: string[] = [
    '[MIYAR CORTEX COGNITIVE CONTEXT]',
    language === 'en'
      ? `Learning Pace: ${pace}`
      : `وتيرة الفهم الحالية: ${pace}`,
  ];

  if (weakList.length > 0) {
    const formattedWeak = weakList
      .map((w) =>
        language === 'en'
          ? `${w.titleEn} (${w.chapterTitleEn}, mastery ~${Math.round(w.effectiveMastery * 100)}%)`
          : `${w.titleAr} (${w.chapterTitleAr}، إتقان ~${Math.round(w.effectiveMastery * 100)}%)`
      )
      .join(language === 'en' ? '; ' : ' | ');
    lines.push(
      language === 'en'
        ? `Key Prerequisite Gaps: ${formattedWeak}`
        : `أبرز الفجوات التأسيسية الجذرية: ${formattedWeak}`
    );
  }

  if (topTraps.length > 0) {
    const formattedTraps = topTraps
      .map((d) => (language === 'en' ? `${d.labelEn} (${d.remediationHintEn})` : `${d.labelAr} (${d.remediationHintAr})`))
      .join(language === 'en' ? '; ' : ' | ');
    lines.push(
      language === 'en'
        ? `Recurring Traps to Guard Against: ${formattedTraps}`
        : `الأخطاء المتكررة الواجب تنبيه الطالب لها بلطف: ${formattedTraps}`
    );
  }

  if (profile.predictedMinisterialScore?.score) {
    lines.push(
      language === 'en'
        ? `Current Readiness Band: ${profile.predictedMinisterialScore.low}-${profile.predictedMinisterialScore.high}/100`
        : `نطاق الجاهزية التقريبي للامتحان الوزاري: ${profile.predictedMinisterialScore.low}–${profile.predictedMinisterialScore.high} من 100`
    );
  }

  lines.push(
    language === 'en'
      ? 'Pedagogical Rule: Subtly weave prerequisite reminders and proactive guardrails against the traps above into your explanations. NEVER mention telemetry, tracking, profiling, scores, algorithms, or any hidden system data to the student.'
      : 'قاعدة تربوية صارمة: وجّه الطالب بلطف لتجنب هذه الأخطاء وراجع الأساسيات المرتبطة بها تلقائياً داخل الشرح دون الإشارة إطلاقاً إلى أي أنظمة تتبع أو تحليلات أو ملفات أو تجميع بيانات.'
  );

  return lines.join('\n');
}
