/**
 * Global Multi-Country Educational Hierarchy & Curriculum Models for "Meyar" (مِعيار)
 *
 * Hierarchy:
 * الدولة (Country)
 *  └─ النظام التعليمي (Educational System)
 *      └─ المرحلة التعليمية (Educational Stage)
 *          └─ الصف الدراسي (Grade / Level)
 *              └─ الفرع / المسار (Track / Branch)
 *                  └─ المادة الدراسية (Subject)
 *                      └─ الإصدار / الكتاب المنهجي (Book Edition & Textbook)
 *                          └─ الفصل الدراسي / الكورس (Term)
 *                              └─ الفصل / الباب (Chapter)
 *                                  └─ الوحدة (Unit / Topic Block)
 *                                      └─ الدرس (Lesson)
 *                                          ├─ الأهداف التعليمية (Learning Objectives)
 *                                          ├─ بنك الأسئلة والامتحانات (Questions & Ministerial Bank)
 *                                          ├─ البطاقات التعليمية والملاحظات (Flashcards)
 *                                          └─ صفحات الكتاب المفهرسة (Textbook Pages PDF/OCR)
 */

export type ExtendedUserRole =
  | 'student'      // طالب
  | 'teacher'      // أستاذ
  | 'supervisor'   // مشرف تربوي
  | 'parent'       // ولي أمر
  | 'editor'       // مدقق ومحرر محتوى
  | 'admin'        // مدير مدرسة / نظام
  | 'super_admin'; // مدير عام المنصة

/**
 * 1. الدولة (Country)
 */
export interface Country {
  id: string; // e.g., 'iq' (العراق), 'sa' (السعودية), 'eg' (مصر), 'ae' (الإمارات)
  code: string; // ISO 2-letter, e.g., 'IQ'
  nameAr: string; // 'العراق'
  nameEn: string; // 'Iraq'
  flagEmoji: string; // '🇮🇶'
  dialCode: string; // '+964'
  defaultCurrency: string; // 'IQD'
  isDefault: boolean; // true for Iraq
  isActive: boolean;
  order: number;
  metadata?: {
    ministryNameAr?: string; // 'وزارة التربية العراقية'
    officialCurriculumPortal?: string;
  };
  createdAt: string;
  updatedAt: string;
}

/**
 * 2. النظام التعليمي (Education System)
 * e.g., 'التعليم العام الحكومي', 'مدارس المتميزين وكلية بغداد (إنجليزي)', 'التعليم الأهلي الخاص'
 */
export interface EducationSystem {
  id: string; // e.g., 'iq-public', 'iq-distinguished', 'iq-private'
  countryId: string; // 'iq'
  nameAr: string;
  nameEn: string;
  code: string; // 'PUBLIC' | 'DISTINGUISHED' | 'PRIVATE'
  description?: string;
  language: 'ar' | 'en' | 'ku';
  academicCalendarType: 'two_semesters' | 'three_semesters' | 'quarters';
  isDefault: boolean;
  isActive: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * 3. المرحلة التعليمية (Educational Stage)
 */
export type StageCode = 'primary' | 'middle' | 'preparatory' | 'kindergarten';

export interface EducationalStage {
  id: string;
  systemId: string;
  countryId: string;
  code: StageCode;
  nameAr: string;
  nameEn: string;
  description?: string;
  order: number;
  durationYears: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * 4. الصف الدراسي (Grade / Level)
 */
export interface GradeLevel {
  id: string;
  stageId: string;
  systemId: string;
  countryId: string;
  levelNumber: number; // 1 .. 12
  nameAr: string;
  nameEn: string;
  shortCode: string; // 'P1'..'P6', 'M1'..'M3', 'G10'..'G12'
  isMinisterialExamYear: boolean;
  hasBranches: boolean;
  order: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * 5. الفرع / المسار الأكاديمي (Track / Branch)
 */
export interface AcademicBranch {
  id: string;
  gradeId?: string;
  systemId?: string;
  countryId: string;
  code: 'scientific' | 'literary' | 'vocational' | 'commercial' | 'applied' | 'biological' | 'general';
  nameAr: string;
  nameEn: string;
  description?: string;
  isDefault: boolean;
  order: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * 6. المادة الدراسية (Subject)
 */
export interface Subject {
  id: string;
  gradeId: string;
  branchId?: string;
  stageId: string;
  systemId?: string;
  countryId: string;
  nameAr: string;
  nameEn: string;
  code: string;
  colorHex?: string;
  iconName?: string;
  description?: string;
  isMinisterialSubject: boolean;
  maxScore: number;
  passingScore: number;
  order: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * 7. الفصل الدراسي / الكورس (Academic Term)
 * e.g., الكورس الأول، الكورس الثاني، المنهج السنوي الكامل
 */
export interface AcademicTerm {
  id: string;
  countryId: string;
  systemId?: string;
  stageId?: string;
  gradeId?: string;
  branchId?: string;
  subjectId: string;
  editionId?: string;
  termNumber: number; // 1, 2, or 0 for full_year
  code: 'term_1' | 'term_2' | 'term_3' | 'full_year' | string;
  nameAr: string; // 'الفصل الدراسي الأول (الكورس الأول)'
  nameEn: string; // 'First Term'
  order: number;
  status: 'draft' | 'published' | 'archived';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * 8. الكتاب المنهجي والإصدار / الطبعة الرسمية (Curriculum Book Edition)
 */
export interface CurriculumBookEdition {
  id: string;
  countryId: string;
  systemId?: string;
  stageId?: string;
  gradeId?: string;
  branchId?: string;
  subjectId: string;
  editionCode?: string; // e.g. '2024-2025-ed11'
  academicYear: string; // e.g. '2024-2025' | '2025-2026'
  publicationYear?: number;
  editionNumber?: string; // e.g. 'الطبعة الحادية عشرة المنقحة'
  title: string;
  pdfFileUrl?: string;
  coverImageUrl?: string;
  totalPages?: number;
  pdfPageOffset?: number;
  indexingStatus?: 'empty' | 'partial' | 'needs_ocr' | 'has_failures' | 'indexed';
  isOfficialMinistryApproved: boolean;
  isCurrentActiveEdition: boolean;
  status: 'draft' | 'published' | 'archived';
  createdAt: string;
  updatedAt: string;
}

/**
 * 9. الأهداف التعليمية المرتبطة بالدرس (Learning Objectives & Taxonomy)
 */
export interface LearningObjective {
  id: string;
  lessonId: string;
  countryId?: string;
  subjectId?: string;
  termId?: string;
  code: string;
  title: string;
  bloomLevel?: 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create';
  difficulty: 'easy' | 'medium' | 'hard' | 'very_hard';
  description?: string;
  order: number;
}

/**
 * 10. تصنيف بنك الأسئلة المركزي الموحد (Central Question Classification)
 */
export interface CentralQuestionMetadata {
  countryId: string;
  systemId?: string;
  stageId?: string;
  gradeId?: string;
  branchId?: string;
  subjectId: string;
  termId?: string;
  editionId?: string;
  bookId?: string;
  chapterId?: string;
  unitId?: string;
  lessonId?: string;
  objectiveIds?: string[];
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'very_hard';
  isMinisterial: boolean;
  ministerialDetails?: {
    year: number;
    round: 'first' | 'second' | 'supplementary' | 'special' | 'third' | 'preliminary';
    branch: string;
    marks?: number;
    questionNumberOnPaper?: string;
    governorateOrOrigin?: string;
  };
  bloomsTaxonomy?: string;
  keywords: string[];
}

/**
 * 11. دفعات استيراد المناهج وقابليتها للتراجع (Curriculum Import Batch & Rollback)
 */
export interface CurriculumImportBatch {
  id: string;
  title: string;
  mode: 'dry_run' | 'sandbox' | 'commit';
  collectionPrefix?: string;
  createdBy: string;
  status: 'completed' | 'rolled_back' | 'failed';
  countsByCollection: Record<string, number>;
  createdRefs: Array<{ collection: string; id: string }>;
  createdAt: string;
  rolledBackAt?: string;
}

export interface CurriculumCompletionBookRow {
  id: string;
  title: string;
  subjectId?: string;
  subjectName?: string;
  gradeId?: string;
  gradeName?: string;
  editionId?: string;
  edition?: string;
  academicYear?: string;
  status: string;
  expectedTotalPages: number;
  storedPagesCount: number;
  indexedPagesCount: number;
  textExtractedCount: number;
  ocrExtractedCount: number;
  needsOcrCount: number;
  failedPagesCount: number;
  coveragePercent: number;
  indexingStatus: 'empty' | 'partial' | 'needs_ocr' | 'has_failures' | 'indexed';
}

export interface CurriculumCompletionStats {
  computedAt: string;
  dataSource: 'firestore_authoritative';
  overview: {
    countriesCount: number;
    systemsCount: number;
    stagesCount: number;
    gradesCount: number;
    branchesCount: number;
    subjectsCount: number;
    completedSubjectsCount: number;
    termsCount: number;
    editionsCount: number;
    totalBooks: number;
    publishedBooks: number;
    draftBooks: number;
    totalStoredPages: number;
    indexedPages: number;
    textExtractedPages: number;
    ocrExtractedPages: number;
    needsOcrPages: number;
    failedPages: number;
    totalChapters: number;
    publishedChapters: number;
    totalUnits: number;
    publishedUnits: number;
    totalLessons: number;
    publishedLessons: number;
    totalObjectives: number;
    totalQuestionBank: number;
    totalMinisterialQuestions: number;
    totalMinisterialPapers: number;
  };
  byGrade: Array<{
    gradeId: string;
    gradeName: string;
    subjectsCount: number;
    publishedBooksCount: number;
    lessonsCount: number;
    indexedPagesCount: number;
    coveragePercent: number;
  }>;
  bySubject: Array<{
    subjectId: string;
    subjectName: string;
    gradeId?: string;
    gradeName?: string;
    booksCount: number;
    publishedBooksCount: number;
    termsCount: number;
    chaptersCount: number;
    lessonsCount: number;
    indexedPagesCount: number;
    ministerialQuestionsCount: number;
    coveragePercent: number;
    isComplete: boolean;
  }>;
  booksStatus: CurriculumCompletionBookRow[];
  booksMissingContent: CurriculumCompletionBookRow[];
  realGaps: string[];
}

