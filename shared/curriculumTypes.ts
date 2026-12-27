/**
 * Shared Universal Academic Hierarchy Types for Miyar (مِعيار)
 *
 * Maps directly to the Supabase PostgreSQL schema:
 * academic_stages -> academic_grades -> subjects -> textbooks -> textbook_units (recursive)
 * -> problem_sets -> exercises -> exercise_solutions / study_flashcards
 */

export type DomainProfile =
  | 'stem_math'
  | 'stem_physics_chem'
  | 'life_sciences'
  | 'languages_humanities';

import type { ExerciseAccessGate } from './subscriptionTypes';

export const DOMAIN_PROFILES: readonly DomainProfile[] = [
  'stem_math',
  'stem_physics_chem',
  'life_sciences',
  'languages_humanities',
] as const;

export type AcademicUnitType = 'chapter' | 'section' | 'lesson' | 'topic';
export type CurriculumPublishStatus = 'draft' | 'published' | 'archived';
export type ExerciseDifficulty = 'easy' | 'medium' | 'hard' | 'very_hard';
export type SolutionStepType =
  | 'concept'
  | 'derivation'
  | 'substitution'
  | 'calculation'
  | 'conclusion'
  | 'warning';

export interface AcademicStage {
  id: string;
  slug: string;
  name: string;
  name_en?: string | null;
  description?: string | null;
  order_index: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface AcademicGrade {
  id: string;
  stage_id: string;
  slug: string;
  name: string;
  name_en?: string | null;
  branch?: string | null;
  description?: string | null;
  order_index: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface AcademicSubject {
  id: string;
  stage_id?: string | null;
  grade_id?: string | null;
  slug?: string | null;
  title: string;
  grade_level: string;
  branch: string;
  domain_profile: DomainProfile;
  description?: string | null;
  order_index?: number;
  is_active?: boolean;
  status: CurriculumPublishStatus;
  created_at?: string;
  updated_at?: string;
}

export interface AcademicTextbook {
  id: string;
  subject_id?: string | null;
  grade_id?: string | null;
  title: string;
  edition_year?: number | null;
  edition_label?: string | null;
  cover_url?: string | null;
  storage_bucket?: string | null;
  storage_path?: string | null;
  public_url?: string | null;
  file_size_bytes?: number | null;
  page_count?: number | null;
  authors?: string | null;
  chapter_count?: number;
  exercise_count?: number;
  verified_solution_count?: number;
  order_index?: number;
  is_active?: boolean;
  status: CurriculumPublishStatus;
  created_at?: string;
  updated_at?: string;
}

export interface TextbookUnit {
  id: string;
  textbook_id: string;
  parent_unit_id?: string | null;
  unit_code?: string | null;
  unit_type: AcademicUnitType;
  title: string;
  summary?: string | null;
  page_start?: number | null;
  page_end?: number | null;
  order_index: number;
  status: CurriculumPublishStatus;
  created_at?: string;
  updated_at?: string;
}

export interface ProblemSet {
  id: string;
  unit_id: string;
  textbook_id: string;
  title: string;
  set_type: 'exercises' | 'examples' | 'ministerial' | 'review' | 'quiz';
  description?: string | null;
  order_index: number;
  status: CurriculumPublishStatus;
  created_at?: string;
  updated_at?: string;
}

export interface CurriculumExercise {
  id: string;
  problem_set_id: string;
  unit_id: string;
  textbook_id: string;
  exercise_code?: string | null;
  title?: string | null;
  statement: string;
  difficulty: ExerciseDifficulty;
  marks?: number | null;
  is_ministerial: boolean;
  source_label?: string | null;
  source_year?: number | null;
  source_round?: string | null;
  tags: string[];
  order_index: number;
  status: CurriculumPublishStatus;
  created_at?: string;
  updated_at?: string;
}

export interface ExerciseSolutionStep {
  step_number: number;
  title: string;
  body: string;
  math_latex?: string;
  why_explanation?: string;
  step_type?: SolutionStepType;
  cas_checked?: boolean;
}

export interface ExerciseSolution {
  id: string;
  exercise_id: string;
  author_label?: string | null;
  method_title: string;
  steps: ExerciseSolutionStep[];
  final_answer?: string | null;
  common_mistake?: string | null;
  is_primary: boolean;
  is_verified: boolean;
  cas_checked?: boolean;
  upvotes: number;
  downvotes: number;
  status: CurriculumPublishStatus;
  created_at?: string;
  updated_at?: string;
}

export interface StudyFlashcard {
  id: string;
  unit_id?: string | null;
  exercise_id?: string | null;
  textbook_id?: string | null;
  front_prompt: string;
  back_content: string;
  back_latex?: string | null;
  example?: string | null;
  tags: string[];
  order_index: number;
  status: CurriculumPublishStatus;
  created_at?: string;
  updated_at?: string;
}

/* ── Composed API Response Trees ── */

export interface CatalogSubjectNode extends AcademicSubject {
  textbooks: AcademicTextbook[];
}

export interface CatalogGradeNode extends AcademicGrade {
  subjects: CatalogSubjectNode[];
}

export interface CatalogStageNode extends AcademicStage {
  grades: CatalogGradeNode[];
}

export interface CurriculumCatalogResponse {
  stages: CatalogStageNode[];
  unassignedSubjects: CatalogSubjectNode[];
  counts: {
    stages: number;
    grades: number;
    subjects: number;
    textbooks: number;
  };
}

export interface ProblemSetExerciseSummary {
  id: string;
  exercise_code?: string | null;
  title?: string | null;
  order_index: number;
  difficulty: ExerciseDifficulty;
  is_ministerial: boolean;
  has_verified_solution: boolean;
  solution_count?: number;
  cas_checked?: boolean;
}

export interface ProblemSetWithCount extends ProblemSet {
  exercise_count: number;
  exercises?: ProblemSetExerciseSummary[];
}

export interface TextbookUnitTreeNode extends TextbookUnit {
  children: TextbookUnitTreeNode[];
  problem_sets: ProblemSetWithCount[];
  exercise_count: number;
  direct_exercise_count: number;
}

export interface TextbookTreeResponse {
  textbook: AcademicTextbook;
  subject: AcademicSubject | null;
  grade: AcademicGrade | null;
  stage: AcademicStage | null;
  units: TextbookUnitTreeNode[];
  totals: {
    units: number;
    problem_sets: number;
    exercises: number;
    verified_solutions?: number;
  };
}

export interface ExerciseBreadcrumbItem {
  type: 'stage' | 'grade' | 'subject' | 'textbook' | 'unit' | 'problem_set';
  id: string;
  title: string;
  unit_code?: string | null;
}

export interface ExerciseSiblingSummary {
  id: string;
  exercise_code?: string | null;
  title?: string | null;
  order_index: number;
  difficulty: ExerciseDifficulty;
  is_ministerial: boolean;
}

export interface ExerciseDetailResponse {
  exercise: CurriculumExercise;
  problem_set: ProblemSet | null;
  unit: TextbookUnit | null;
  textbook: AcademicTextbook | null;
  subject: AcademicSubject | null;
  breadcrumbs: ExerciseBreadcrumbItem[];
  siblings: ExerciseSiblingSummary[];
  solutions: ExerciseSolution[];
  flashcards: StudyFlashcard[];
  accessGate?: ExerciseAccessGate;
}

export interface VoteSolutionResponse {
  solution_id: string;
  direction: 'up' | 'down';
  upvotes: number;
  downvotes: number;
}
