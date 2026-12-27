import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import type { DomainProfile } from '../../shared/curriculumTypes';

export interface StudioSourceItem {
  id: string;
  label: string;
  kind: 'textbook' | 'solutions' | 'ministerial' | 'student_note';
  chunkCount: number;
  selectedByDefault: boolean;
}

export interface StudioCitation {
  citationIndex: number;
  chunkId: string;
  pageNumber?: number | null;
  itemLabel: string;
  excerptMarkdown: string;
  sourceKind: 'textbook' | 'solutions' | 'ministerial' | 'student_note';
}

export interface StudioSourcesResponse {
  textbookId: string;
  title: string;
  domainProfile: DomainProfile;
  sources: StudioSourceItem[];
}

export interface AudioSegment {
  index: number;
  timestamp: string;
  speaker: 'teacher' | 'student';
  speakerName: string;
  text: string;
  chapterTitle?: string;
  citationIndex?: number;
  chunkId?: string | null;
  excerptMarkdown?: string;
}

export interface AudioOverviewPayload {
  title: string;
  durationLabel?: string;
  segments: AudioSegment[];
  ttsMode?: 'gemini_wav' | 'webspeech_fallback';
  audioWavBase64?: string;
}

export interface MindMapNode {
  id: string;
  parentId?: string | null;
  code?: string;
  title: string;
  unitType: string;
  mastery: number;
}

export interface MindMapPayload {
  title: string;
  nodes: MindMapNode[];
  edges: Array<{ from: string; to: string }>;
}

export interface StudioFlashcardItem {
  id: string;
  front: string;
  back: string;
  hint?: string;
}

export interface StudentSynthesisNote {
  id: string;
  textbook_id: string;
  unit_id?: string | null;
  title: string;
  content_markdown: string;
  promoted_to_source: boolean;
  created_at?: string;
}

export interface VerifiedFaqItem {
  id: string;
  original_query: string;
  answer_markdown: string;
  citations: StudioCitation[];
  cas_checked: boolean;
  verification_status: string;
  hit_count: number;
}

async function studioApiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders(init.headers as Record<string, string> | undefined);
  const res = await fetch(url, { ...init, headers });
  const data = await parseJsonResponse<any>(res);
  if (!res.ok) throw new Error(data?.error || 'تعذر تنفيذ الطلب في استوديو مِعيار.');
  return data as T;
}

export function fetchStudioSources(textbookId: string): Promise<StudioSourcesResponse> {
  return studioApiFetch<StudioSourcesResponse>(`/api/studio/sources/${encodeURIComponent(textbookId)}`);
}

export function fetchVerifiedFaqs(params: {
  textbookId?: string | null;
  lessonId?: string | null;
  exerciseId?: string | null;
}): Promise<{ faqs: VerifiedFaqItem[] }> {
  const qs = new URLSearchParams();
  if (params.textbookId) qs.set('textbookId', params.textbookId);
  if (params.lessonId) qs.set('lessonId', params.lessonId);
  if (params.exerciseId) qs.set('exerciseId', params.exerciseId);
  return studioApiFetch(`/api/studio/faqs?${qs.toString()}`);
}

export function generateStudioArtifact(payload: {
  textbookId: string;
  unitId?: string | null;
  artifactType: 'audio_overview' | 'mind_map' | 'flashcards' | 'study_guide';
  selectedSourceIds: string[];
  forceRegenerate?: boolean;
}): Promise<{ cached: boolean; artifactType: string; payload: any }> {
  return studioApiFetch('/api/studio/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchSynthesisNotes(textbookId: string): Promise<{ notes: StudentSynthesisNote[] }> {
  return studioApiFetch(`/api/studio/notes/${encodeURIComponent(textbookId)}`);
}

export function saveSynthesisNote(payload: {
  textbookId: string;
  unitId?: string | null;
  title: string;
  contentMarkdown: string;
}): Promise<{ note: StudentSynthesisNote }> {
  return studioApiFetch('/api/studio/notes', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function promoteSynthesisNote(noteId: string): Promise<{
  ok: boolean;
  note: StudentSynthesisNote;
  sourceId: string;
  embedded: boolean;
}> {
  return studioApiFetch(`/api/studio/notes/${encodeURIComponent(noteId)}/promote`, {
    method: 'POST',
  });
}

export function submitMasteryReview(payload: {
  textbookId: string;
  conceptId: string;
  conceptType: 'unit' | 'skill' | 'flashcard';
  outcome: 'known' | 'review';
}): Promise<{ ok: boolean; masteryScore: number }> {
  return studioApiFetch('/api/studio/mastery/review', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface ReasonSseCallbacks {
  onMeta?: (meta: {
    tier: 1 | 2 | 3;
    cacheHit: boolean;
    domainProfile: DomainProfile;
    citations: StudioCitation[];
    casChecked?: boolean;
    verificationStatus?: string;
  }) => void;
  onDelta?: (text: string) => void;
  onReplace?: (text: string, correctedByCas: boolean) => void;
  onDone?: (final: {
    tier: 1 | 2 | 3;
    cacheHit: boolean;
    answer: string;
    citations: StudioCitation[];
    casChecked?: boolean;
    verificationStatus?: string;
    hitCount?: number;
  }) => void;
  onError?: (message: string) => void;
}

/**
 * Streams grounded responses from POST /api/cortex/reason via SSE.
 */
export async function streamCortexReason(
  body: {
    textbookId: string;
    unitId?: string | null;
    exerciseId?: string | null;
    question: string;
    selectedSourceIds: string[];
    socraticMode?: boolean;
    currentStep?: string;
  },
  callbacks: ReasonSseCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const headers = await getAuthHeaders({ Accept: 'text/event-stream' });
  const res = await fetch('/api/cortex/reason', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const errPayload = await res.json().catch(() => null);
    callbacks.onError?.(errPayload?.error || 'تعذر الاتصال بمحرك استوديو مِعيار.');
    return;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    callbacks.onError?.('المتصفح لا يدعم استقبال البث المباشر.');
    return;
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';

    for (const block of parts) {
      let eventName = 'message';
      let dataLine = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      try {
        const parsed = JSON.parse(dataLine);
        if (eventName === 'meta') callbacks.onMeta?.(parsed);
        else if (eventName === 'delta' && typeof parsed.text === 'string') callbacks.onDelta?.(parsed.text);
        else if (eventName === 'replace' && typeof parsed.text === 'string') callbacks.onReplace?.(parsed.text, Boolean(parsed.correctedByCas));
        else if (eventName === 'done') callbacks.onDone?.(parsed);
        else if (eventName === 'error') callbacks.onError?.(parsed.error || 'حدث خطأ أثناء التوليد.');
      } catch {
        // Ignore malformed partial SSE frames safely
      }
    }
  }
}
