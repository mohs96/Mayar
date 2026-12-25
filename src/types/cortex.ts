import type { ErrorDnaType } from '../lib/cortex/knowledgeGraph';

export type CortexProposalStatus = 'pending' | 'approved' | 'applied' | 'dismissed';
export type CortexProposalTargetType = 'lesson' | 'question' | 'search_gap';

export interface CurriculumBottleneckItem {
  docId: string;
  entityType: 'lesson' | 'question' | 'ministerial' | 'exam';
  entityId: string;
  title: string;
  skillId?: string;
  skillTitleAr?: string;
  skillTitleEn?: string;
  chapterNumber?: number;
  chapterTitleAr?: string;
  chapterTitleEn?: string;
  confusionScore: number;
  rereadEvents: number;
  totalScrollBacks: number;
  avgDwellSec: number;
  aiTutorEscalations: number;
  attemptsCount: number;
  wrongAttempts: number;
  wrongRatePct: number;
  hintUses: number;
  avgHesitationSec: number;
  examDropOffs: number;
  totalActiveSeconds: number;
  updatedAt: string;
}

export interface SearchSignalItem {
  docId: string;
  query: string;
  language: 'ar' | 'en';
  totalSearches: number;
  zeroResultCount: number;
  clickCount: number;
  noClickCount: number;
  hasSearchGap: boolean;
  gapSeverity: 'high' | 'medium' | 'low';
  lastSeenAt: string;
}

export interface FocusHotspotItem {
  docId: string;
  entityType: 'lesson' | 'question' | 'ministerial' | 'exam';
  entityId: string;
  title: string;
  chapterNumber?: number;
  chapterTitleAr?: string;
  chapterTitleEn?: string;
  totalActiveSeconds: number;
  rereadEvents: number;
  attemptsCount: number;
}

export interface ChapterHeatmapCell {
  chapterNumber: 1 | 2 | 3 | 4 | 5 | 6;
  titleAr: string;
  titleEn: string;
  avgReadiness: number; // 0-100
  avgMasteryPct: number; // 0-100
  avgRetentionPct: number; // 0-100
  trackedProfiles: number;
  frictionCount: number;
  topErrorDna?: {
    type: ErrorDnaType;
    labelAr: string;
    labelEn: string;
    count: number;
  };
}

export interface ErrorDnaPlatformStat {
  type: ErrorDnaType;
  labelAr: string;
  labelEn: string;
  count: number;
  sharePct: number;
  remediationHintAr: string;
  remediationHintEn: string;
}

export interface ChapterErrorDnaRow {
  chapterNumber: 1 | 2 | 3 | 4 | 5 | 6;
  titleAr: string;
  titleEn: string;
  totalErrors: number;
  topTraps: Array<{
    type: ErrorDnaType;
    labelAr: string;
    labelEn: string;
    count: number;
  }>;
}

export interface CortexMicroDrillQuestion {
  questionText: string;
  options: string[];
  correctAnswer: string;
  hint: string;
  explanation: string;
}

export interface CortexTrapWarning {
  trapTitle: string;
  wrongApproachLatex: string;
  rightApproachLatex: string;
  goldenRule: string;
}

export interface CortexProposalContent {
  title: string;
  diagnosis: string;
  improvedExplanationPatch: string;
  ministerialTrapWarning: CortexTrapWarning;
  microDrillQuestions: CortexMicroDrillQuestion[];
}

export interface CortexUpgradeProposal extends CortexProposalContent {
  id: string;
  targetType: CortexProposalTargetType;
  targetId: string;
  targetTitle: string;
  skillId?: string;
  chapterNumber?: number;
  chapterTitleAr?: string;
  chapterTitleEn?: string;
  metricsSnapshot: {
    confusionScore?: number;
    rereadEvents?: number;
    aiTutorEscalations?: number;
    wrongRatePct?: number;
    totalSearches?: number;
    zeroResultCount?: number;
  };
  status: CortexProposalStatus;
  createdAt: string;
  createdByRole: string;
  updatedAt: string;
  reviewedByRole?: string;
  reviewedAt?: string;
  appliedToLessonId?: string;
  modelUsed?: string;
}

export interface CortexInsightsResponse {
  generatedAt: string;
  summary: {
    trackedStudentProfiles: number;
    avgPredictedReadiness: number;
    avgReadinessLow: number;
    avgReadinessHigh: number;
    totalBottlenecks: number;
    unmetSearchGapsCount: number;
    pendingProposalsCount: number;
    appliedProposalsCount: number;
    totalRecordedInteractions: number;
  };
  chapterHeatmap: ChapterHeatmapCell[];
  errorDnaBreakdown: ErrorDnaPlatformStat[];
  chapterErrorDnaMatrix: ChapterErrorDnaRow[];
  bottlenecks: CurriculumBottleneckItem[];
  topSearches: SearchSignalItem[];
  unmetSearchGaps: SearchSignalItem[];
  focusHotspots: FocusHotspotItem[];
  proposals: CortexUpgradeProposal[];
}

export type CortexQaMemoryStatus = 'auto_cached' | 'teacher_verified' | 'flagged' | 'disabled';

export interface CortexQaMemoryEntry {
  id: string;
  canonicalHash: string;
  mathSignature: string;
  hasMathTokens: boolean;
  originalQuestion: string;
  normalizedQuestion: string;
  answerMarkdown: string;
  chapterId?: string;
  chapterTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  skillId?: string;
  language: 'ar' | 'en';
  hitCount: number;
  uniqueStudentsCount: number;
  estimatedTokensSaved: number;
  tokensPerGeneration: number;
  status: CortexQaMemoryStatus;
  needsCurriculumReview: boolean;
  verifiedByName?: string;
  escalatedProposalId?: string;
  createdAt: string;
  lastAskedAt: string;
  updatedAt: string;
}

export interface CortexQaMemorySummary {
  totalSaved: number;
  totalHits: number;
  repeatHits: number;
  totalEstimatedTokensSaved: number;
  savingsRatioPct: number;
  teacherVerifiedCount: number;
  needsReviewCount: number;
}

export interface CortexQaMemoryListResponse {
  summary: CortexQaMemorySummary;
  entries: CortexQaMemoryEntry[];
}
