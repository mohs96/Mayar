/**
 * Shared types for Miyar's calibrated zero-output-token Decisions Engine
 * powered by Gemini Decision 2 (`gemini-decision-2`, Decisions API).
 */

export interface NoulDecision {
  type: 'noul';
  /** Calibrated probability of true in [0, 1] */
  noul: number;
  /** Confidence = max(noul, 1 - noul) in [0.5, 1] */
  confidence: number;
}

export interface ChoiceDecision<T extends string = string> {
  type: 'choice';
  choice: T;
  probabilities: Record<string, number>;
  confidence: number;
}

export interface ScoreDecision {
  type: 'score';
  /** Expected 0-based score index weighted by level probabilities */
  score: number;
  /** Normalized score in [0, 1] */
  normalized: number;
  /** Projected Iraqi ministerial score out of 10 */
  scoreOutOf10: number;
  topLevelIndex: number;
  topLevelLabel: string;
  topLevelProbability: number;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
  confidence: number;
}

export type SolutionErrorCategory =
  | 'correct_solution'
  | 'sign_or_arithmetic'
  | 'formula_or_concept'
  | 'incomplete_steps'
  | 'misread_question'
  | 'other';

export type RecommendedNextStep =
  | 'advance_harder'
  | 'try_twin_problem'
  | 'show_micro_hint'
  | 'open_rescue_bridge'
  | 'review_worked_solution';

export interface EvaluateSolutionRequest {
  questionText: string;
  studentWorkText?: string;
  /** Optional base64 image (without or with data URL prefix) of handwritten work */
  imageBase64?: string;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface EvaluateSolutionResponse {
  ok: true;
  model: 'gemini-decision-2';
  totalOutputTokens: number;
  decisions: {
    has_valid_start: NoulDecision;
    needs_prerequisite_rescue: NoulDecision;
    error_category: ChoiceDecision<SolutionErrorCategory>;
    recommended_next_step: ChoiceDecision<RecommendedNextStep>;
    rubric_score: ScoreDecision;
    step_clarity: ScoreDecision;
  };
}

export type MathTopicCategory =
  | 'complex_numbers'
  | 'conic_sections'
  | 'differentiation'
  | 'integration'
  | 'differential_equations'
  | 'geometry_3d'
  | 'other';

export interface ClassifyQuestionRequest {
  questionText: string;
  imageBase64?: string;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface ClassifyQuestionResponse {
  ok: true;
  model: 'gemini-decision-2';
  totalOutputTokens: number;
  decisions: {
    is_ministerial_style: NoulDecision;
    has_sufficient_info: NoulDecision;
    topic_category: ChoiceDecision<MathTopicCategory>;
    difficulty_score: ScoreDecision;
  };
}
