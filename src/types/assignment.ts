export type AssignmentType = 'questions' | 'lesson' | 'exam' | 'mixed';
export type AssignmentStatus = 'draft' | 'published' | 'scheduled' | 'closed' | 'archived';

export interface Assignment {
  id: string;
  title: string;
  description: string;
  instructions: string;
  createdBy: string;
  createdByRole: string;
  groupId?: string; // Optional if targeting multiple groups
  academicYear?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  topic?: string;
  type: AssignmentType;
  questionIds?: string[];
  examId?: string;
  totalQuestions: number;
  totalMarks: number;
  passingScore: number;
  startAt?: any; // Firestore Timestamp
  dueAt?: any; // Firestore Timestamp
  allowLateSubmission: boolean;
  showResultImmediately: boolean;
  showCorrectAnswers: boolean;
  allowRetake: boolean;
  maxAttempts: number;
  status: AssignmentStatus;
  createdAt: any;
  updatedAt: any;
}

export interface AssignmentTarget {
  id: string;
  assignmentId: string;
  targetType: 'student' | 'group' | 'academicYear' | 'all';
  targetId: string; // The ID of the student, group, or year
  createdAt: any;
}

export interface AssignmentAttempt {
  id: string;
  assignmentId: string;
  studentId: string;
  status: 'in_progress' | 'completed' | 'late' | 'closed';
  answers: Record<string, string>; // questionId -> answerId (if multiple choice)
  correctAnswers: number;
  wrongAnswers: number;
  skippedQuestions: number;
  earnedMarks: number;
  totalMarks: number;
  percentage: number;
  passed: boolean;
  lateSubmission: boolean;
  startedAt: any;
  submittedAt?: any;
}
