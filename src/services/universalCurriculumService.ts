import { auth } from '../firebase/config';
import { getSupabaseClient } from '../lib/supabase/client';
import type {
  CurriculumCatalogResponse,
  ExerciseDetailResponse,
  ExerciseDifficulty,
  ExerciseSolution,
  ExerciseSolutionStep,
  TextbookTreeResponse,
  TextbookUnitTreeNode,
  VoteSolutionResponse,
} from '../../shared/curriculumTypes';

const SAVED_BOOKS_STORAGE_KEY = 'miyar_saved_textbooks_v1';
const VOTED_SOLUTIONS_STORAGE_KEY = 'miyar_solution_votes_v1';
const SAVED_BOOKS_EVENT = 'miyar:saved-textbooks-changed';

export class CurriculumApiError extends Error {
  status: number;
  debugCode?: string;

  constructor(message: string, status: number, debugCode?: string) {
    super(message);
    this.name = 'CurriculumApiError';
    this.status = status;
    this.debugCode = debugCode;
  }
}

async function fetchCurriculumJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      (payload && typeof payload.error === 'string' && payload.error) ||
      'تعذر تحميل البيانات الأكاديمية حالياً. يرجى المحاولة مجدداً.';
    const debugCode =
      payload && typeof payload.debugCode === 'string' ? payload.debugCode : undefined;
    throw new CurriculumApiError(message, response.status, debugCode);
  }

  return payload as T;
}

export function fetchCurriculumCatalog(signal?: AbortSignal): Promise<CurriculumCatalogResponse> {
  return fetchCurriculumJson<CurriculumCatalogResponse>('/api/curriculum/catalog', { signal });
}

export function fetchTextbookTree(
  textbookId: string,
  signal?: AbortSignal
): Promise<TextbookTreeResponse> {
  return fetchCurriculumJson<TextbookTreeResponse>(
    `/api/curriculum/textbooks/${encodeURIComponent(textbookId)}`,
    { signal }
  );
}

async function getOptionalAuthHeader(): Promise<Record<string, string>> {
  try {
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) return { Authorization: `Bearer ${token}` };
    }
    const sb = getSupabaseClient();
    if (sb) {
      const { data } = await sb.auth.getSession();
      if (data?.session?.access_token) {
        return { Authorization: `Bearer ${data.session.access_token}` };
      }
    }
  } catch {
    // Public guest read fallback
  }
  return {};
}

export async function fetchExerciseDetail(
  exerciseId: string,
  signal?: AbortSignal
): Promise<ExerciseDetailResponse> {
  const authHeaders = await getOptionalAuthHeader();
  return fetchCurriculumJson<ExerciseDetailResponse>(
    `/api/curriculum/exercises/${encodeURIComponent(exerciseId)}`,
    { signal, headers: authHeaders }
  );
}

export function voteOnSolution(
  solutionId: string,
  direction: 'up' | 'down'
): Promise<VoteSolutionResponse> {
  return fetchCurriculumJson<VoteSolutionResponse>(
    `/api/curriculum/solutions/${encodeURIComponent(solutionId)}/vote`,
    {
      method: 'POST',
      body: JSON.stringify({ direction }),
    }
  );
}

/* ── Saved Textbooks ("مكتبتي") via localStorage ── */

export function getSavedTextbookIds(): string[] {
  try {
    const raw = window.localStorage.getItem(SAVED_BOOKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)));
  } catch {
    return [];
  }
}

export function isTextbookSaved(textbookId: string): boolean {
  return getSavedTextbookIds().includes(textbookId);
}

export function toggleSavedTextbook(textbookId: string): { saved: boolean; ids: string[] } {
  const current = getSavedTextbookIds();
  const exists = current.includes(textbookId);
  const next = exists ? current.filter((id) => id !== textbookId) : [textbookId, ...current];
  try {
    window.localStorage.setItem(SAVED_BOOKS_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(SAVED_BOOKS_EVENT, { detail: { ids: next } }));
  } catch {
    // Ignore storage quota errors gracefully
  }
  return { saved: !exists, ids: next };
}

export function subscribeSavedTextbooks(callback: (ids: string[]) => void): () => void {
  const onCustom = (evt: Event) => {
    const custom = evt as CustomEvent<{ ids?: string[] }>;
    callback(Array.isArray(custom.detail?.ids) ? custom.detail.ids : getSavedTextbookIds());
  };
  const onStorage = (evt: StorageEvent) => {
    if (evt.key === SAVED_BOOKS_STORAGE_KEY) {
      callback(getSavedTextbookIds());
    }
  };
  window.addEventListener(SAVED_BOOKS_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SAVED_BOOKS_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

/* ── Local Vote Tracking (prevents accidental double-clicking in same browser) ── */

export function getRecordedSolutionVote(solutionId: string): 'up' | 'down' | null {
  try {
    const raw = window.localStorage.getItem(VOTED_SOLUTIONS_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    const v = map?.[solutionId];
    return v === 'up' || v === 'down' ? v : null;
  } catch {
    return null;
  }
}

export function recordSolutionVote(solutionId: string, direction: 'up' | 'down'): void {
  try {
    const raw = window.localStorage.getItem(VOTED_SOLUTIONS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[solutionId] = direction;
    window.localStorage.setItem(VOTED_SOLUTIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors gracefully
  }
}

/* ── Domain-Safe Field Mappers (supports canonical snake_case + optional future aliases) ── */

export function getDifficultyLabel(difficulty: ExerciseDifficulty | string | undefined): {
  label: string;
  className: string;
} {
  switch (difficulty) {
    case 'easy':
      return {
        label: 'أساسي',
        className: 'bg-[#EEF7F2] text-[#1C5D3B] border-[#CBE6D6]',
      };
    case 'hard':
      return {
        label: 'متقدّم',
        className: 'bg-[#FDF4E7] text-[#6B3B0A] border-[#F3D2A5]',
      };
    case 'very_hard':
      return {
        label: 'وزاري دقيق',
        className: 'bg-[#F3EEF9] text-[#4D3C82] border-[#D8CFE8]',
      };
    case 'medium':
    default:
      return {
        label: 'متوسط',
        className: 'bg-[#F2F1FA] text-[#443A78] border-[#DDDAEE]',
      };
  }
}

export function getStepWhyText(step: ExerciseSolutionStep): string {
  const anyStep = step as ExerciseSolutionStep & { whyAr?: string; why_ar?: string };
  return String(step.why_explanation || anyStep.whyAr || anyStep.why_ar || '').trim();
}

export function getStepCasChecked(step: ExerciseSolutionStep): boolean {
  const anyStep = step as ExerciseSolutionStep & { casChecked?: boolean };
  return Boolean(step.cas_checked ?? anyStep.casChecked);
}

export function getSolutionFinalAnswer(solution: ExerciseSolution): string {
  const anySol = solution as ExerciseSolution & { final_result_markdown?: string; finalResultMarkdown?: string };
  return String(solution.final_answer || anySol.final_result_markdown || anySol.finalResultMarkdown || '').trim();
}

export function getSolutionCommonMistake(solution: ExerciseSolution): string {
  const anySol = solution as ExerciseSolution & { common_mistake_ar?: string; commonMistakeAr?: string };
  return String(solution.common_mistake || anySol.common_mistake_ar || anySol.commonMistakeAr || '').trim();
}

export function getSolutionCasChecked(solution: ExerciseSolution): boolean {
  const anySol = solution as ExerciseSolution & { casChecked?: boolean };
  return Boolean(solution.cas_checked ?? anySol.casChecked);
}

export function isEnrichmentUnit(unit: TextbookUnitTreeNode): boolean {
  const anyUnit = unit as TextbookUnitTreeNode & { is_enrichment?: boolean };
  if (anyUnit.is_enrichment) return true;
  const hay = `${unit.title || ''} ${unit.summary || ''}`;
  return /للاطلاع|إثراء|اثرائي|اثراء/i.test(hay);
}

export function formatExercisePillLabel(code?: string | null, orderIndex?: number): string {
  const raw = String(code || '').trim();
  if (raw) {
    // Normalize common formats like Q1 / 1 / س1 gracefully without stripping sub-parts like 3(a)
    if (/^س/i.test(raw)) return raw;
    if (/^Q\s*/i.test(raw)) return `س${raw.replace(/^Q\s*/i, '')}`;
    return raw.length <= 10 ? `س${raw}` : raw;
  }
  return `س${(orderIndex ?? 0) + 1}`;
}

export function getSetTypeLabel(setType?: string): string {
  switch (setType) {
    case 'examples':
      return 'أمثلة محلولة';
    case 'ministerial':
      return 'أسئلة وزارية';
    case 'review':
      return 'مراجعة الفصل';
    case 'quiz':
      return 'اختبار ذاتي';
    case 'exercises':
    default:
      return 'تمارين الكتاب';
  }
}

export function getDomainProfileLabel(profile?: string): string {
  switch (profile) {
    case 'stem_physics_chem':
      return 'علوم فيزيائية وكيميائية';
    case 'life_sciences':
      return 'علوم الحياة';
    case 'languages_humanities':
      return 'لغات وإنسانيات';
    case 'stem_math':
    default:
      return 'رياضيات ومنهج علمي';
  }
}
