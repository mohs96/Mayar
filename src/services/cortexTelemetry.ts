import { auth } from '../firebase/config';
import type { ErrorDnaType } from '../lib/cortex/knowledgeGraph';

/**
 * Miyar Cortex (نواة مِعيار العصبية) — Silent Client Telemetry Sensor
 *
 * Guarantees:
 * - Zero UI lag (pure in-memory buffer + 15s batched flush + keepalive/sendBeacon on hide/unload)
 * - Never throws unhandled errors or blocks navigation
 * - Strips PII (emails, phones, long digit runs) before buffering
 * - Uses ephemeral per-session ID (no persistent cross-login tracking)
 */

export type CortexEventType =
  | 'search_query'
  | 'lesson_section_reread'
  | 'question_attempt_signal'
  | 'ai_tutor_topic_signal'
  | 'exam_friction_signal'
  | 'focus_hotspot';

export interface SearchQueryPayload {
  query: string;
  resultCount: number;
  clickedResultId?: string;
  clickedResultType?: 'lesson' | 'question' | 'ministerial' | 'flashcard';
  language?: 'ar' | 'en';
}

export interface LessonSectionRereadPayload {
  lessonId: string;
  chapterId?: string;
  skillId?: string;
  sectionIndex: number;
  dwellMs: number;
  scrollBackCount: number;
}

export interface QuestionAttemptSignalPayload {
  questionId: string;
  skillId?: string;
  isCorrect: boolean;
  hesitationMs: number;
  totalTimeMs: number;
  hintUsed: boolean;
  errorDna?: ErrorDnaType;
  source?: 'question_view' | 'exam';
}

export interface AiTutorTopicSignalPayload {
  lessonId?: string;
  chapterId?: string;
  skillId?: string;
  topicCluster: string;
  confusionLevel: 1 | 2 | 3;
  teachingMode?: string;
}

export interface ExamFrictionSignalPayload {
  examId: string;
  droppedAtQuestionIndex: number;
  totalQuestions: number;
  timeRemainingSec: number;
  answeredCount: number;
  markedCount: number;
}

export interface FocusHotspotPayload {
  entityType: 'lesson' | 'question' | 'ministerial';
  entityId: string;
  skillId?: string;
  activeSeconds: number;
}

export type CortexEventPayloadMap = {
  search_query: SearchQueryPayload;
  lesson_section_reread: LessonSectionRereadPayload;
  question_attempt_signal: QuestionAttemptSignalPayload;
  ai_tutor_topic_signal: AiTutorTopicSignalPayload;
  exam_friction_signal: ExamFrictionSignalPayload;
  focus_hotspot: FocusHotspotPayload;
};

export interface CortexBufferedEvent<T extends CortexEventType = CortexEventType> {
  type: T;
  payload: CortexEventPayloadMap[T];
  clientTs: number;
}

const FLUSH_INTERVAL_MS = 15_000;
const MAX_BATCH_SIZE = 30;
const FLUSH_THRESHOLD = 20;
const MAX_BUFFER_CAP = 120;
const ENDPOINT = '/api/cortex/events';

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_OR_LONG_NUM_RE = /(?:\+?\d[\d\s()-]{6,}\d)/g;

/**
 * Strips emails, phone numbers, and long numeric sequences from short text signals.
 */
export function scrubTelemetryText(raw: string, maxLen = 120): string {
  return String(raw || '')
    .replace(EMAIL_RE, '[redacted]')
    .replace(PHONE_OR_LONG_NUM_RE, (match) => {
      // Preserve simple 4-digit years like 2024; scrub 7+ digit sequences
      const digitsOnly = match.replace(/\D/g, '');
      return digitsOnly.length >= 7 ? '[redacted]' : match;
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function generateSessionId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fallback below
  }
  return `cx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

class CortexTelemetrySensor {
  private buffer: CortexBufferedEvent[] = [];
  private sessionId = generateSessionId();
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private isInitialized = false;
  private isFlushing = false;
  private cachedToken: string | null = null;
  private cachedTokenExpMs = 0;

  private ensureInitialized() {
    if (this.isInitialized || typeof window === 'undefined') return;
    this.isInitialized = true;

    try {
      this.flushTimer = setInterval(() => {
        void this.flush('interval');
      }, FLUSH_INTERVAL_MS);

      const handleHide = () => {
        if (document.visibilityState === 'hidden') {
          void this.flush('beacon');
        }
      };
      const handlePageHide = () => {
        void this.flush('beacon');
      };

      document.addEventListener('visibilitychange', handleHide, { passive: true });
      window.addEventListener('pagehide', handlePageHide, { passive: true });

      // Keep a fresh in-memory auth token cached for synchronous unload flushes
      auth.onIdTokenChanged(async (user) => {
        if (!user) {
          this.cachedToken = null;
          this.cachedTokenExpMs = 0;
          return;
        }
        try {
          const token = await user.getIdToken();
          this.cachedToken = token;
          this.cachedTokenExpMs = Date.now() + 45 * 60_000;
        } catch {
          // silent
        }
      });
    } catch {
      // silent
    }
  }

  private async getToken(): Promise<string | null> {
    try {
      const user = auth.currentUser;
      if (!user) return null;
      if (this.cachedToken && Date.now() < this.cachedTokenExpMs) {
        return this.cachedToken;
      }
      const token = await user.getIdToken();
      if (token) {
        this.cachedToken = token;
        this.cachedTokenExpMs = Date.now() + 45 * 60_000;
      }
      return token || null;
    } catch {
      return null;
    }
  }

  /**
   * Non-blocking event enqueue. Safe to call in render handlers, scroll handlers, or unmounts.
   */
  public track<T extends CortexEventType>(type: T, payload: CortexEventPayloadMap[T]): void {
    try {
      if (typeof window === 'undefined') return;
      if (!auth.currentUser) return;

      this.ensureInitialized();

      const safePayload = this.sanitizePayload(type, payload);
      if (!safePayload) return;

      if (this.buffer.length >= MAX_BUFFER_CAP) {
        this.buffer.shift();
      }

      this.buffer.push({
        type,
        payload: safePayload,
        clientTs: Date.now(),
      });

      if (this.buffer.length >= FLUSH_THRESHOLD) {
        void this.flush('threshold');
      }
    } catch {
      // Never throw or disrupt student UI
    }
  }

  private sanitizePayload<T extends CortexEventType>(
    type: T,
    payload: CortexEventPayloadMap[T]
  ): CortexEventPayloadMap[T] | null {
    if (!payload || typeof payload !== 'object') return null;

    if (type === 'search_query') {
      const p = payload as SearchQueryPayload;
      const cleanQuery = scrubTelemetryText(p.query, 100);
      if (cleanQuery.length < 2) return null;
      return {
        query: cleanQuery,
        resultCount: Math.max(0, Math.min(10_000, Math.round(Number(p.resultCount) || 0))),
        ...(p.clickedResultId ? { clickedResultId: String(p.clickedResultId).slice(0, 80) } : {}),
        ...(p.clickedResultType ? { clickedResultType: p.clickedResultType } : {}),
        ...(p.language === 'en' || p.language === 'ar' ? { language: p.language } : {}),
      } as CortexEventPayloadMap[T];
    }

    if (type === 'lesson_section_reread') {
      const p = payload as LessonSectionRereadPayload;
      if (!p.lessonId) return null;
      return {
        lessonId: String(p.lessonId).slice(0, 80),
        ...(p.chapterId ? { chapterId: String(p.chapterId).slice(0, 80) } : {}),
        ...(p.skillId ? { skillId: String(p.skillId).slice(0, 64) } : {}),
        sectionIndex: Math.max(0, Math.min(50, Math.round(Number(p.sectionIndex) || 0))),
        dwellMs: Math.max(0, Math.min(3_600_000, Math.round(Number(p.dwellMs) || 0))),
        scrollBackCount: Math.max(0, Math.min(500, Math.round(Number(p.scrollBackCount) || 0))),
      } as CortexEventPayloadMap[T];
    }

    if (type === 'question_attempt_signal') {
      const p = payload as QuestionAttemptSignalPayload;
      if (!p.questionId) return null;
      return {
        questionId: String(p.questionId).slice(0, 80),
        ...(p.skillId ? { skillId: String(p.skillId).slice(0, 64) } : {}),
        isCorrect: Boolean(p.isCorrect),
        hesitationMs: Math.max(0, Math.min(3_600_000, Math.round(Number(p.hesitationMs) || 0))),
        totalTimeMs: Math.max(0, Math.min(7_200_000, Math.round(Number(p.totalTimeMs) || 0))),
        hintUsed: Boolean(p.hintUsed),
        ...(p.errorDna ? { errorDna: p.errorDna } : {}),
        ...(p.source ? { source: p.source } : {}),
      } as CortexEventPayloadMap[T];
    }

    if (type === 'ai_tutor_topic_signal') {
      const p = payload as AiTutorTopicSignalPayload;
      const cluster = scrubTelemetryText(p.topicCluster, 80);
      if (!cluster) return null;
      const lvl = p.confusionLevel === 3 ? 3 : p.confusionLevel === 2 ? 2 : 1;
      return {
        ...(p.lessonId ? { lessonId: String(p.lessonId).slice(0, 80) } : {}),
        ...(p.chapterId ? { chapterId: String(p.chapterId).slice(0, 80) } : {}),
        ...(p.skillId ? { skillId: String(p.skillId).slice(0, 64) } : {}),
        topicCluster: cluster,
        confusionLevel: lvl,
        ...(p.teachingMode ? { teachingMode: String(p.teachingMode).slice(0, 40) } : {}),
      } as CortexEventPayloadMap[T];
    }

    if (type === 'exam_friction_signal') {
      const p = payload as ExamFrictionSignalPayload;
      if (!p.examId) return null;
      return {
        examId: String(p.examId).slice(0, 80),
        droppedAtQuestionIndex: Math.max(0, Math.min(500, Math.round(Number(p.droppedAtQuestionIndex) || 0))),
        totalQuestions: Math.max(0, Math.min(500, Math.round(Number(p.totalQuestions) || 0))),
        timeRemainingSec: Math.max(0, Math.min(86_400, Math.round(Number(p.timeRemainingSec) || 0))),
        answeredCount: Math.max(0, Math.min(500, Math.round(Number(p.answeredCount) || 0))),
        markedCount: Math.max(0, Math.min(500, Math.round(Number(p.markedCount) || 0))),
      } as CortexEventPayloadMap[T];
    }

    if (type === 'focus_hotspot') {
      const p = payload as FocusHotspotPayload;
      if (!p.entityId) return null;
      const activeSeconds = Math.max(0, Math.min(7_200, Math.round(Number(p.activeSeconds) || 0)));
      if (activeSeconds < 3) return null;
      return {
        entityType: p.entityType,
        entityId: String(p.entityId).slice(0, 80),
        ...(p.skillId ? { skillId: String(p.skillId).slice(0, 64) } : {}),
        activeSeconds,
      } as CortexEventPayloadMap[T];
    }

    return null;
  }

  public async flush(reason: 'interval' | 'threshold' | 'beacon' | 'manual' = 'manual'): Promise<void> {
    if (this.buffer.length === 0) return;
    if (reason !== 'beacon' && this.isFlushing) return;

    const batch = this.buffer.splice(0, MAX_BATCH_SIZE);
    if (batch.length === 0) return;

    // On page hide/unload, prefer navigator.sendBeacon with cached token or keepalive fetch
    if (reason === 'beacon') {
      const token = this.cachedToken;
      if (!token) {
        // Restore events briefly in case visibility returns to tab
        this.buffer.unshift(...batch);
        if (this.buffer.length > MAX_BUFFER_CAP) {
          this.buffer.length = MAX_BUFFER_CAP;
        }
        return;
      }

      const bodyStr = JSON.stringify({
        sessionId: this.sessionId,
        events: batch,
        authToken: token,
      });

      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const blob = new Blob([bodyStr], { type: 'application/json' });
          const queued = navigator.sendBeacon(ENDPOINT, blob);
          if (queued) return;
        }
      } catch {
        // Fall through to keepalive fetch
      }

      try {
        void fetch(ENDPOINT, {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            sessionId: this.sessionId,
            events: batch,
          }),
        }).catch(() => {});
      } catch {
        // silent
      }
      return;
    }

    this.isFlushing = true;
    try {
      const token = await this.getToken();
      if (!token) return;

      await fetch(ENDPOINT, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          sessionId: this.sessionId,
          events: batch,
        }),
      });
    } catch {
      // Telemetry is strictly best-effort; never interrupt or retry storm the client
    } finally {
      this.isFlushing = false;
    }
  }

  public disposeForTests(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    this.buffer = [];
    this.isInitialized = false;
  }
}

export const cortexTelemetry = new CortexTelemetrySensor();
