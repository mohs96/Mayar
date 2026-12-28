export type FocusPresetId = 'sprint_15' | 'pomodoro_25' | 'deep_45';

export interface FocusDayBucket {
  dateIso: string;
  minutes: number;
}

export interface FocusStatsState {
  totalFocusMinutes: number;
  completedSessions: number;
  todayDateIso: string;
  todayFocusMinutes: number;
  recentDays: FocusDayBucket[];
}

export interface MicroAudioScriptRequest {
  targetType: 'exercise' | 'chunk' | 'mistake';
  targetId: string;
  title: string;
  statementOrContent: string;
  solutionSummary?: string | null;
  commonMistake?: string | null;
  lessonTitle?: string | null;
}

export interface MicroAudioSegment {
  id: number;
  spokenArabicText: string;
  visualCueAr: string;
  mathLatex?: string | null;
}

export interface MicroAudioScriptResponse {
  targetId: string;
  titleAr: string;
  estimatedSeconds: number;
  spokenSegments: MicroAudioSegment[];
  takeawayAr: string;
  cached?: boolean;
}

export interface OfflineChapterPack {
  chapterId: string;
  textbookId: string;
  chapterTitle: string;
  savedAtIso: string;
  approxBytes: number;
  payload: any;
  cachedAudioScripts: Record<string, MicroAudioScriptResponse>;
}

export type OfflineSyncEndpoint =
  | '/api/student/study-os/practice-signal'
  | '/api/student/study-os/mission/complete-task'
  | '/api/student/focus-audio/log-focus';

export interface OfflineSyncEvent {
  id: string;
  endpoint: OfflineSyncEndpoint;
  payload: Record<string, any>;
  createdAtIso: string;
  retries: number;
}
