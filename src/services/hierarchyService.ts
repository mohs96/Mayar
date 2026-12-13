import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import {
  Country,
  EducationSystem,
  EducationalStage,
  GradeLevel,
  AcademicBranch,
  Subject,
  AcademicTerm,
  CurriculumBookEdition,
  LearningObjective,
} from '../types';

/**
 * خدمة إدارة التسلسل الهرمي للمناهج الدراسية المتعددة الدول والأنظمة (Phase 7)
 * Country -> System -> Stage -> Grade -> Branch -> Subject -> BookEdition -> Term -> Chapter -> Unit -> Lesson -> LearningObjective
 *
 * ملاحظة انتقالية:
 * - المصدر المعتمد الأول هو Firestore.
 * - عند خلو الجداول في Firestore، تتوفر قائمة انتقالية (Transitional Fallback) لتصفح الواجهة فقط،
 *   مع تمييز واضح بأن المصدر Fallback (لا يُحسب كمحتوى منشور أو مكتمل إطلاقاً).
 */
export const hierarchyService = {
  // ==========================================
  // 1. الدول (Countries)
  // ==========================================
  async getCountries(): Promise<Country[]> {
    try {
      const collRef = collection(db, 'countries');
      const q = query(collRef, orderBy('order', 'asc'));
      const snap = await getDocs(q);
      if (snap.empty) {
        return this.getDefaultCountries();
      }
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as Country));
    } catch (err) {
      console.warn('Notice fetching countries (falling back to default list):', err);
      return this.getDefaultCountries();
    }
  },

  async getCountry(id: string): Promise<Country | null> {
    try {
      const docSnap = await getDoc(doc(db, 'countries', id));
      if (docSnap.exists()) {
        return { id: docSnap.id, ...docSnap.data() } as Country;
      }
      return this.getDefaultCountries().find(c => c.id === id) || null;
    } catch {
      return this.getDefaultCountries().find(c => c.id === id) || null;
    }
  },

  async saveCountry(country: Country): Promise<void> {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'countries', country.id),
      {
        ...country,
        createdAt: country.createdAt || now,
        updatedAt: now,
      },
      { merge: true }
    );
  },

  getDefaultIraqCountry(): Country {
    return {
      id: 'iq',
      code: 'IQ',
      nameAr: 'العراق',
      nameEn: 'Iraq',
      flagEmoji: '🇮🇶',
      dialCode: '+964',
      defaultCurrency: 'IQD',
      isDefault: true,
      isActive: true,
      order: 1,
      metadata: {
        ministryNameAr: 'وزارة التربية العراقية',
        officialCurriculumPortal: 'https://epedu.gov.iq',
      },
      createdAt: '',
      updatedAt: '',
    };
  },

  getDefaultCountries(): Country[] {
    return [
      this.getDefaultIraqCountry(),
      {
        id: 'sa',
        code: 'SA',
        nameAr: 'السعودية (قيد التوسع)',
        nameEn: 'Saudi Arabia',
        flagEmoji: '🇸🇦',
        dialCode: '+966',
        defaultCurrency: 'SAR',
        isDefault: false,
        isActive: false,
        order: 2,
        metadata: { ministryNameAr: 'وزارة التعليم السعودية' },
        createdAt: '',
        updatedAt: '',
      },
    ];
  },

  // ==========================================
  // 2. الأنظمة التعليمية (Education Systems)
  // ==========================================
  async getEducationSystems(countryId: string = 'iq'): Promise<EducationSystem[]> {
    try {
      const collRef = collection(db, 'educationSystems');
      const q = query(collRef, where('countryId', '==', countryId));
      const snap = await getDocs(q);
      if (snap.empty && countryId === 'iq') {
        return this.getDefaultIraqSystems();
      }
      return snap.docs
        .map(d => ({ id: d.id, ...d.data() } as EducationSystem))
        .sort((a, b) => a.order - b.order);
    } catch (err) {
      console.warn('Notice fetching education systems:', err);
      return countryId === 'iq' ? this.getDefaultIraqSystems() : [];
    }
  },

  async saveEducationSystem(system: EducationSystem): Promise<void> {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'educationSystems', system.id),
      { ...system, createdAt: system.createdAt || now, updatedAt: now },
      { merge: true }
    );
  },

  getDefaultIraqSystems(): EducationSystem[] {
    return [
      {
        id: 'iq-public',
        countryId: 'iq',
        nameAr: 'التعليم العام الحكومي',
        nameEn: 'Public Government Curriculum',
        code: 'PUBLIC',
        description: 'المنهج الوطني المعتمد لكافة مدارس وزارة التربية العراقية',
        language: 'ar',
        academicCalendarType: 'two_semesters',
        isDefault: true,
        isActive: true,
        order: 1,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'iq-distinguished',
        countryId: 'iq',
        nameAr: 'مدارس المتميزين وكلية بغداد (إنجليزي)',
        nameEn: 'Schools of the Distinguished & Baghdad College',
        code: 'DISTINGUISHED',
        description: 'تدريس المناهج العلمية (الرياضيات، الفيزياء، الكيمياء، الأحياء) باللغة الإنجليزية',
        language: 'en',
        academicCalendarType: 'two_semesters',
        isDefault: false,
        isActive: true,
        order: 2,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'iq-private',
        countryId: 'iq',
        nameAr: 'التعليم الأهلي الخاص',
        nameEn: 'Private Schools Curriculum',
        code: 'PRIVATE',
        description: 'المدارس الأهلية المعتمدة وفق المنهج الوزاري العراقي',
        language: 'ar',
        academicCalendarType: 'two_semesters',
        isDefault: false,
        isActive: true,
        order: 3,
        createdAt: '',
        updatedAt: '',
      },
    ];
  },

  // ==========================================
  // 3. المراحل التعليمية (Educational Stages)
  // ==========================================
  async getStages(countryId: string = 'iq', systemId: string = 'iq-public'): Promise<EducationalStage[]> {
    try {
      const collRef = collection(db, 'educationalStages');
      const q = query(collRef, where('countryId', '==', countryId));
      const snap = await getDocs(q);
      if (snap.empty && countryId === 'iq') {
        return this.getDefaultIraqStages(systemId);
      }
      const rows = snap.docs
        .map(d => ({ id: d.id, ...d.data() } as EducationalStage))
        .filter(s => !s.systemId || s.systemId === systemId)
        .sort((a, b) => a.order - b.order);
      if (rows.length === 0 && countryId === 'iq') {
        return this.getDefaultIraqStages(systemId);
      }
      return rows;
    } catch (err) {
      console.warn('Notice fetching educational stages:', err);
      return countryId === 'iq' ? this.getDefaultIraqStages(systemId) : [];
    }
  },

  async saveStage(stage: EducationalStage): Promise<void> {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'educationalStages', stage.id),
      { ...stage, createdAt: stage.createdAt || now, updatedAt: now },
      { merge: true }
    );
  },

  getDefaultIraqStages(systemId: string = 'iq-public'): EducationalStage[] {
    return [
      {
        id: 'iq-stage-primary',
        countryId: 'iq',
        systemId,
        code: 'primary',
        nameAr: 'المرحلة الابتدائية',
        nameEn: 'Primary Stage',
        description: 'الصفوف من الأول إلى السادس الابتدائي',
        order: 1,
        durationYears: 6,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'iq-stage-middle',
        countryId: 'iq',
        systemId,
        code: 'middle',
        nameAr: 'المرحلة المتوسطة',
        nameEn: 'Intermediate / Middle Stage',
        description: 'الصفوف من الأول إلى الثالث المتوسط (الامتحان الوزاري العام)',
        order: 2,
        durationYears: 3,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'iq-stage-preparatory',
        countryId: 'iq',
        systemId,
        code: 'preparatory',
        nameAr: 'المرحلة الإعدادية (الثانوية)',
        nameEn: 'Preparatory / High School Stage',
        description: 'الصفوف من الرابع إلى السادس الإعدادي (البكالوريا الوزارية)',
        order: 3,
        durationYears: 3,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
    ];
  },

  // ==========================================
  // 4. الصفوف الدراسية (Grades / Levels)
  // ==========================================
  async getGrades(stageId?: string, countryId: string = 'iq'): Promise<GradeLevel[]> {
    try {
      const collRef = collection(db, 'gradeLevels');
      let q = query(collRef, where('countryId', '==', countryId));
      if (stageId) {
        q = query(collRef, where('countryId', '==', countryId), where('stageId', '==', stageId));
      }
      const snap = await getDocs(q);
      if (snap.empty && countryId === 'iq') {
        const all = this.getDefaultIraqGrades();
        return stageId ? all.filter(g => g.stageId === stageId) : all;
      }
      return snap.docs
        .map(d => ({ id: d.id, ...d.data() } as GradeLevel))
        .sort((a, b) => a.order - b.order);
    } catch (err) {
      console.warn('Notice fetching grades:', err);
      const all = countryId === 'iq' ? this.getDefaultIraqGrades() : [];
      return stageId ? all.filter(g => g.stageId === stageId) : all;
    }
  },

  async saveGrade(grade: GradeLevel): Promise<void> {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'gradeLevels', grade.id),
      { ...grade, createdAt: grade.createdAt || now, updatedAt: now },
      { merge: true }
    );
  },

  getDefaultIraqGrades(): GradeLevel[] {
    return [
      { id: 'iq-grade-1', stageId: 'iq-stage-primary', systemId: 'iq-public', countryId: 'iq', levelNumber: 1, nameAr: 'الأول الابتدائي', nameEn: '1st Primary', shortCode: 'P1', isMinisterialExamYear: false, hasBranches: false, order: 1, isActive: true, createdAt: '', updatedAt: '' },
      { id: 'iq-grade-2', stageId: 'iq-stage-primary', systemId: 'iq-public', countryId: 'iq', levelNumber: 2, nameAr: 'الثاني الابتدائي', nameEn: '2nd Primary', shortCode: 'P2', isMinisterialExamYear: false, hasBranches: false, order: 2, isActive: true, createdAt: '', updatedAt: '' },
      { id: 'iq-grade-3', stageId: 'iq-stage-primary', systemId: 'iq-public', countryId: 'iq', levelNumber: 3, nameAr: 'الثالث الابتدائي', nameEn: '3rd Primary', shortCode: 'P3', isMinisterialExamYear: false, hasBranches: false, order: 3, isActive: true, createdAt: '', updatedAt: '' },
      { id: 'iq-grade-4', stageId: 'iq-stage-primary', systemId: 'iq-public', countryId: 'iq', levelNumber: 4, nameAr: 'الرابع الابتدائي', nameEn: '4th Primary', shortCode: 'P4', isMinisterialExamYear: false, hasBranches: false, order: 4, isActive: true, createdAt: '', updatedAt: '' },
      { id: 'iq-grade-5', stageId: 'iq-stage-primary', systemId: 'iq-public', countryId: 'iq', levelNumber: 5, nameAr: 'الخامس الابتدائي', nameEn: '5th Primary', shortCode: 'P5', isMinisterialExamYear: false, hasBranches: false, order: 5, isActive: true, createdAt: '', updatedAt: '' },
      { id: 'iq-grade-6', stageId: 'iq-stage-primary', systemId: 'iq-public', countryId: 'iq', levelNumber: 6, nameAr: 'السادس الابتدائي (وزاري)', nameEn: '6th Primary (National Exam)', shortCode: 'P6', isMinisterialExamYear: true, hasBranches: false, order: 6, isActive: true, createdAt: '', updatedAt: '' },

      { id: 'iq-grade-7', stageId: 'iq-stage-middle', systemId: 'iq-public', countryId: 'iq', levelNumber: 7, nameAr: 'الأول المتوسط', nameEn: '1st Intermediate', shortCode: 'M1', isMinisterialExamYear: false, hasBranches: false, order: 7, isActive: true, createdAt: '', updatedAt: '' },
      { id: 'iq-grade-8', stageId: 'iq-stage-middle', systemId: 'iq-public', countryId: 'iq', levelNumber: 8, nameAr: 'الثاني المتوسط', nameEn: '2nd Intermediate', shortCode: 'M2', isMinisterialExamYear: false, hasBranches: false, order: 8, isActive: true, createdAt: '', updatedAt: '' },
      { id: 'iq-grade-9', stageId: 'iq-stage-middle', systemId: 'iq-public', countryId: 'iq', levelNumber: 9, nameAr: 'الثالث المتوسط (وزاري عام)', nameEn: '3rd Intermediate (Ministerial Exam)', shortCode: 'M3', isMinisterialExamYear: true, hasBranches: false, order: 9, isActive: true, createdAt: '', updatedAt: '' },

      { id: 'iq-grade-10', stageId: 'iq-stage-preparatory', systemId: 'iq-public', countryId: 'iq', levelNumber: 10, nameAr: 'الرابع الإعدادي (العلمي والأدبي)', nameEn: '4th Preparatory', shortCode: 'G10', isMinisterialExamYear: false, hasBranches: true, order: 10, isActive: true, createdAt: '', updatedAt: '' },
      { id: 'iq-grade-11', stageId: 'iq-stage-preparatory', systemId: 'iq-public', countryId: 'iq', levelNumber: 11, nameAr: 'الخامس الإعدادي (العلمي والأدبي)', nameEn: '5th Preparatory', shortCode: 'G11', isMinisterialExamYear: false, hasBranches: true, order: 11, isActive: true, createdAt: '', updatedAt: '' },
      { id: 'iq-grade-12', stageId: 'iq-stage-preparatory', systemId: 'iq-public', countryId: 'iq', levelNumber: 12, nameAr: 'السادس الإعدادي (البكالوريا الوزارية)', nameEn: '6th Preparatory (National Baccalaureate)', shortCode: 'G12', isMinisterialExamYear: true, hasBranches: true, order: 12, isActive: true, createdAt: '', updatedAt: '' },
    ];
  },

  // ==========================================
  // 5. الفروع والمسارات (Branches / Tracks)
  // ==========================================
  async getBranches(countryId: string = 'iq'): Promise<AcademicBranch[]> {
    try {
      const collRef = collection(db, 'academicBranches');
      const q = query(collRef, where('countryId', '==', countryId));
      const snap = await getDocs(q);
      if (snap.empty && countryId === 'iq') {
        return this.getDefaultIraqBranches();
      }
      return snap.docs
        .map(d => ({ id: d.id, ...d.data() } as AcademicBranch))
        .sort((a, b) => a.order - b.order);
    } catch {
      return countryId === 'iq' ? this.getDefaultIraqBranches() : [];
    }
  },

  async saveBranch(branch: AcademicBranch): Promise<void> {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'academicBranches', branch.id),
      { ...branch, createdAt: branch.createdAt || now, updatedAt: now },
      { merge: true }
    );
  },

  getDefaultIraqBranches(): AcademicBranch[] {
    return [
      {
        id: 'iq-branch-scientific',
        countryId: 'iq',
        code: 'scientific',
        nameAr: 'الفرع العلمي',
        nameEn: 'Scientific Track',
        description: 'الفرع العلمي الموحد (الرياضيات المتقدمة، الفيزياء، الكيمياء، الأحياء)',
        isDefault: true,
        order: 1,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'iq-branch-literary',
        countryId: 'iq',
        code: 'literary',
        nameAr: 'الفرع الأدبي',
        nameEn: 'Literary Track',
        description: 'الفرع الأدبي (التاريخ، الجغرافيا، الاقتصاد، الأدب والنصوص، الرياضيات الأدبية)',
        isDefault: false,
        order: 2,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'iq-branch-general',
        countryId: 'iq',
        code: 'general',
        nameAr: 'المسار العام (ابتدائي / متوسط)',
        nameEn: 'General Track',
        description: 'للصفوف التي لا تتفرع إلى مسارات (الابتدائية والمتوسطة)',
        isDefault: false,
        order: 3,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'iq-branch-vocational',
        countryId: 'iq',
        code: 'vocational',
        nameAr: 'التعليم المهني والصناعي',
        nameEn: 'Vocational & Industrial Track',
        description: 'الأقسام الصناعية والتجارية وتكنولوجيا المعلومات',
        isDefault: false,
        order: 4,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
    ];
  },

  // ==========================================
  // 6. المواد الدراسية (Subjects)
  // ==========================================
  async getSubjects(params?: { gradeId?: string; branchId?: string; countryId?: string; systemId?: string }): Promise<Subject[]> {
    const countryId = params?.countryId || 'iq';
    try {
      const collRef = collection(db, 'subjects');
      let q = query(collRef, where('countryId', '==', countryId));
      if (params?.gradeId) {
        q = query(collRef, where('countryId', '==', countryId), where('gradeId', '==', params.gradeId));
      }
      const snap = await getDocs(q);
      if (snap.empty && countryId === 'iq') {
        const all = this.getDefaultIraqSubjects();
        return all.filter(s => {
          if (params?.gradeId && s.gradeId !== params.gradeId) return false;
          if (params?.branchId && s.branchId && s.branchId !== params.branchId) return false;
          return true;
        });
      }
      let list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Subject));
      if (params?.systemId) {
        list = list.filter(s => !s.systemId || s.systemId === params.systemId);
      }
      if (params?.branchId) {
        list = list.filter(s => !s.branchId || s.branchId === params.branchId);
      }
      return list.sort((a, b) => a.order - b.order);
    } catch {
      const all = countryId === 'iq' ? this.getDefaultIraqSubjects() : [];
      return all.filter(s => {
        if (params?.gradeId && s.gradeId !== params.gradeId) return false;
        if (params?.branchId && s.branchId && s.branchId !== params.branchId) return false;
        return true;
      });
    }
  },

  async saveSubject(subject: Subject): Promise<void> {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'subjects', subject.id),
      { ...subject, createdAt: subject.createdAt || now, updatedAt: now },
      { merge: true }
    );
  },

  getDefaultIraqSubjects(): Subject[] {
    return [
      {
        id: 'iq-g12-sci-math',
        gradeId: 'iq-grade-12',
        branchId: 'iq-branch-scientific',
        stageId: 'iq-stage-preparatory',
        countryId: 'iq',
        nameAr: 'الرياضيات (السادس العلمي)',
        nameEn: 'Mathematics (Grade 12 Scientific)',
        code: 'MATH',
        colorHex: '#2563EB',
        iconName: 'Calculator',
        description: 'المنهج الكامل للرياضيات الوزارية: الأعداد المركبة، القطوع، التفاضل، التكامل، المعادلات التفاضلية، الهندسة المجسمة',
        isMinisterialSubject: true,
        maxScore: 100,
        passingScore: 50,
        order: 1,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'iq-g12-sci-physics',
        gradeId: 'iq-grade-12',
        branchId: 'iq-branch-scientific',
        stageId: 'iq-stage-preparatory',
        countryId: 'iq',
        nameAr: 'الفيزياء (السادس العلمي)',
        nameEn: 'Physics (Grade 12 Scientific)',
        code: 'PHYS',
        colorHex: '#0891B2',
        iconName: 'Atom',
        description: 'الكهربائية الساكنة والمتناوبة، الحث الكهرومناطيسي، البصريات الفيزيائية، والفيزياء الحديثة',
        isMinisterialSubject: true,
        maxScore: 100,
        passingScore: 50,
        order: 2,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'iq-g12-sci-chemistry',
        gradeId: 'iq-grade-12',
        branchId: 'iq-branch-scientific',
        stageId: 'iq-stage-preparatory',
        countryId: 'iq',
        nameAr: 'الكيمياء (السادس العلمي)',
        nameEn: 'Chemistry (Grade 12 Scientific)',
        code: 'CHEM',
        colorHex: '#059669',
        iconName: 'FlaskConical',
        description: 'الثرموداينمك، الاتزان الكيميائي، الاتزان الأيوني، الكيمياء الكهربائية، التناسقية، والتحليلية',
        isMinisterialSubject: true,
        maxScore: 100,
        passingScore: 50,
        order: 3,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'iq-g9-math',
        gradeId: 'iq-grade-9',
        branchId: 'iq-branch-general',
        stageId: 'iq-stage-middle',
        countryId: 'iq',
        nameAr: 'الرياضيات (الثالث المتوسط)',
        nameEn: 'Mathematics (Grade 9 Intermediate)',
        code: 'MATH',
        colorHex: '#4F46E5',
        iconName: 'Calculator',
        description: 'العلاقات والمتباينات، المقادير الجبرية، المعادلات، الهندسة والقياس، الإحصاء والاحتمال',
        isMinisterialSubject: true,
        maxScore: 100,
        passingScore: 50,
        order: 1,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
    ];
  },

  // ==========================================
  // 7. الفصول الدراسية / الكورسات (Academic Terms)
  // ==========================================
  async getTerms(
    subjectId: string,
    options?: { includeUnpublished?: boolean }
  ): Promise<AcademicTerm[]> {
    try {
      const collRef = collection(db, 'terms');
      const q = options?.includeUnpublished
        ? query(collRef, where('subjectId', '==', subjectId))
        : query(collRef, where('subjectId', '==', subjectId), where('status', '==', 'published'));
      const snap = await getDocs(q);
      if (snap.empty) {
        return this.getDefaultIraqTerms(subjectId);
      }
      return snap.docs
        .map(d => ({ id: d.id, ...d.data() } as AcademicTerm))
        .sort((a, b) => a.order - b.order);
    } catch {
      return this.getDefaultIraqTerms(subjectId);
    }
  },

  async saveTerm(term: AcademicTerm): Promise<void> {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'terms', term.id),
      { ...term, createdAt: term.createdAt || now, updatedAt: now },
      { merge: true }
    );
  },

  getDefaultIraqTerms(subjectId: string = 'iq-g12-sci-math'): AcademicTerm[] {
    return [
      {
        id: `${subjectId}-full-year`,
        countryId: 'iq',
        subjectId,
        termNumber: 0,
        code: 'full_year',
        nameAr: 'المنهج السنوي الكامل (الكورس الأول + الثاني)',
        nameEn: 'Full Academic Year',
        order: 0,
        status: 'published',
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: `${subjectId}-term-1`,
        countryId: 'iq',
        subjectId,
        termNumber: 1,
        code: 'term_1',
        nameAr: 'الكورس الأول / الفصل الدراسي الأول',
        nameEn: 'First Term',
        order: 1,
        status: 'published',
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: `${subjectId}-term-2`,
        countryId: 'iq',
        subjectId,
        termNumber: 2,
        code: 'term_2',
        nameAr: 'الكورس الثاني / الفصل الدراسي الثاني',
        nameEn: 'Second Term',
        order: 2,
        status: 'published',
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
    ];
  },

  // ==========================================
  // 8. الكتب المنهجية الرسمية وإصداراتها (Curriculum Book Editions)
  // Zero Fake Fallback Rule: لا تخترع أي إصدار كتاب أو رابط PDF غير موجود في Firestore
  // ==========================================
  async getBookEditions(
    subjectId?: string,
    options?: { includeUnpublished?: boolean }
  ): Promise<CurriculumBookEdition[]> {
    try {
      const collRef = collection(db, 'curriculumBookEditions');
      let q: any;
      if (subjectId && !options?.includeUnpublished) {
        q = query(collRef, where('subjectId', '==', subjectId), where('status', '==', 'published'));
      } else if (subjectId) {
        q = query(collRef, where('subjectId', '==', subjectId));
      } else if (!options?.includeUnpublished) {
        q = query(collRef, where('status', '==', 'published'));
      } else {
        q = collRef;
      }
      const snap = await getDocs(q);
      return snap.docs
        .map(d => ({ id: d.id, ...(d.data() as any) } as CurriculumBookEdition))
        .sort((a, b) => String(b.academicYear || '').localeCompare(String(a.academicYear || '')));
    } catch {
      return [];
    }
  },

  async saveBookEdition(edition: Omit<CurriculumBookEdition, 'createdAt' | 'updatedAt'> & { createdAt?: string; updatedAt?: string }): Promise<string> {
    const ref = edition.id
      ? doc(db, 'curriculumBookEditions', edition.id)
      : doc(collection(db, 'curriculumBookEditions'));
    const now = new Date().toISOString();
    const payload: CurriculumBookEdition = {
      ...edition,
      id: ref.id,
      createdAt: edition.createdAt || now,
      updatedAt: now,
    };
    await setDoc(ref, payload, { merge: true });
    return ref.id;
  },

  async updateBookEdition(id: string, updates: Partial<CurriculumBookEdition>): Promise<void> {
    await updateDoc(doc(db, 'curriculumBookEditions', id), {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  },

  async deleteBookEdition(id: string): Promise<void> {
    await deleteDoc(doc(db, 'curriculumBookEditions', id));
  },

  // ==========================================
  // 9. الأهداف التعليمية (Learning Objectives)
  // ==========================================
  async getLessonObjectives(lessonId: string): Promise<LearningObjective[]> {
    try {
      const collRef = collection(db, 'learningObjectives');
      const q = query(collRef, where('lessonId', '==', lessonId), orderBy('order', 'asc'));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as LearningObjective));
    } catch {
      return [];
    }
  },

  async addLearningObjective(obj: Omit<LearningObjective, 'id'>): Promise<string> {
    const docRef = doc(collection(db, 'learningObjectives'));
    await setDoc(docRef, { ...obj, id: docRef.id });
    return docRef.id;
  },
};
