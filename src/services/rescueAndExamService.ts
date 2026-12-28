import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import type {
  BranchSubmissionResult,
  ExamHistoryResponse,
  MinisterialExamMode,
  MinisterialExamPaper,
  MinisterialExamSummary,
  PrerequisiteRescueCard,
  PrerequisiteSkillId,
} from '../../shared/rescueAndExamTypes';

export class RescueExamApiError extends Error {
  code?: string;
  detail?: string;
  status: number;
  constructor(message: string, status: number, code?: string, detail?: string) {
    super(message);
    this.name = 'RescueExamApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) {
    throw new RescueExamApiError(
      data?.error || 'حدث خطأ أثناء تنفيذ العملية.',
      res.status,
      data?.code,
      data?.detail
    );
  }
  return data as T;
}

export async function fetchPrerequisiteRescueCard(payload: {
  skillId?: PrerequisiteSkillId;
  exerciseId?: string;
  mistakeCategory?: string;
  mistakeText?: string;
  statement?: string;
  lessonTitle?: string;
}): Promise<PrerequisiteRescueCard> {
  return postJson<PrerequisiteRescueCard>('/api/student/rescue-exam/rescue/card', payload);
}

export async function completePrerequisiteRescue(payload: {
  skillId: PrerequisiteSkillId;
  skillTitleAr: string;
  unitId?: string;
  chapterId?: string;
  textbookId?: string;
  correctDrills: number;
  totalDrills: number;
}): Promise<{ repaired: boolean; repairedCount: number; updatedExpectedScore?: number }> {
  return postJson('/api/student/rescue-exam/rescue/complete', payload);
}

export async function generateMinisterialExam(payload: {
  textbookId: string;
  mode: MinisterialExamMode;
  chapterUnitId?: string | null;
  allowAiFillRemaining?: boolean;
}): Promise<MinisterialExamPaper> {
  return postJson<MinisterialExamPaper>('/api/student/rescue-exam/exam/generate', payload);
}

export async function gradeMinisterialBranchPaper(payload: {
  branchId: string;
  statement: string;
  referenceFinalAnswer: string;
  referenceSteps: any[];
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}): Promise<BranchSubmissionResult> {
  return postJson<BranchSubmissionResult>('/api/student/rescue-exam/exam/grade-branch', payload);
}

export async function submitMinisterialExam(payload: {
  examId: string;
  textbookId: string;
  mode: MinisterialExamMode;
  elapsedMinutes: number;
  totalQuestionsInPaper: number;
  skippedQuestionNumber: number | null;
  skippedBranchIds: string[];
  branchResults: Array<
    BranchSubmissionResult & {
      questionNumber: number;
      unitId: string;
      chapterId: string;
      chapterTitle: string;
      lessonTitle: string;
      exerciseId?: string | null;
    }
  >;
}): Promise<MinisterialExamSummary> {
  return postJson<MinisterialExamSummary>('/api/student/rescue-exam/exam/submit', payload);
}

export async function fetchMinisterialExamHistory(): Promise<ExamHistoryResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/student/rescue-exam/exam/history', { headers });
  const data = await parseJsonResponse(res);
  if (!res.ok) {
    throw new RescueExamApiError(
      data?.error || 'تعذر تحميل سجل الامتحانات الوزارية.',
      res.status,
      data?.code,
      data?.detail
    );
  }
  return data as ExamHistoryResponse;
}
