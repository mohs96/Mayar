import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent } from '../../components/ui/Card';
import { Button, cn } from '../../components/ui/Button';
import { UploadProgressCard } from '../../components/ui/UploadProgressCard';
import { 
  BookOpen, 
  Edit, 
  Plus, 
  ChevronDown, 
  ChevronUp, 
  Loader2, 
  Globe, 
  GraduationCap, 
  Layers, 
  Sparkles,
  FileText,
  Search,
  Upload,
  Database,
  Network,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  HardDrive,
} from 'lucide-react';
import { curriculumService } from '../../services/curriculumService';
import { hierarchyService } from '../../services/hierarchyService';
import {
  curriculumPdfService,
  DiscoveredChapterNode,
  PdfCurriculumExtractionResult,
  PreparedPdfUploadFile,
} from '../../services/curriculumPdfService';
import {
  ChunkedUploadProgress,
  formatFileSizeAr,
} from '../../services/chunkedUploadService';
import { ConceptMap } from '../../components/curriculum/ConceptMap';
import { GoogleDrivePickerModal } from '../../components/admin/GoogleDrivePickerModal';
import { 
  Chapter, 
  Unit, 
  Lesson, 
  AcademicTerm,
  Country, 
  EducationSystem, 
  EducationalStage, 
  GradeLevel, 
  AcademicBranch, 
  Subject 
} from '../../types';
import { Link } from 'react-router-dom';

export function AdminCurriculum() {
  // Data for the entire hierarchy selector
  const [countries, setCountries] = useState<Country[]>([]);
  const [systems, setSystems] = useState<EducationSystem[]>([]);
  const [stages, setStages] = useState<EducationalStage[]>([]);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [branches, setBranches] = useState<AcademicBranch[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [terms, setTerms] = useState<AcademicTerm[]>([]);

  // Selected filters
  const [selectedCountryId, setSelectedCountryId] = useState<string>('iq');
  const [selectedSystemId, setSelectedSystemId] = useState<string>('iq-public');
  const [selectedStageId, setSelectedStageId] = useState<string>('iq-stage-preparatory');
  const [selectedGradeId, setSelectedGradeId] = useState<string>('iq-grade-12');
  const [selectedBranchId, setSelectedBranchId] = useState<string>('iq-branch-scientific');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('iq-g12-sci-math');
  const [selectedTermId, setSelectedTermId] = useState<string>('');

  // Chapters & Units & Lessons
  const [chapters, setChapters] = useState<(Chapter & { units?: (Unit & { lessons?: Lesson[] })[] })[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [expandedChapter, setExpandedChapter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Active workspace view + PDF Gemini extraction state
  const [activeView, setActiveView] = useState<'hierarchy' | 'pdf_ai' | 'concept_map'>('hierarchy');
  const [selectedPdfFiles, setSelectedPdfFiles] = useState<PreparedPdfUploadFile[]>([]);
  const [isValidatingPdfs, setIsValidatingPdfs] = useState(false);
  const [isExtractingWithGemini, setIsExtractingWithGemini] = useState(false);
  const [pdfUploadProgress, setPdfUploadProgress] = useState<ChunkedUploadProgress | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [isCommittingStructure, setIsCommittingStructure] = useState(false);
  const [saveStructureStatus, setSaveStructureStatus] = useState<'draft' | 'published'>('draft');
  const [extractionResult, setExtractionResult] = useState<PdfCurriculumExtractionResult | null>(null);
  const [pdfFeedback, setPdfFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [hierarchyFeedback, setHierarchyFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [createModal, setCreateModal] = useState<{
    mode: 'chapter' | 'unit';
    chapterId?: string;
    currentUnitsCount?: number;
    title: string;
    description: string;
  } | null>(null);
  const [isCreatingNode, setIsCreatingNode] = useState(false);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);

  // Initial load of hierarchy metadata
  useEffect(() => {
    async function initHierarchy() {
      try {
        const [cnts, syss, stgs, grds, brns, sbjs] = await Promise.all([
          hierarchyService.getCountries(),
          hierarchyService.getEducationSystems('iq'),
          hierarchyService.getStages('iq', 'iq-public'),
          hierarchyService.getGrades(undefined, 'iq'),
          hierarchyService.getBranches('iq'),
          hierarchyService.getSubjects({ gradeId: 'iq-grade-12', branchId: 'iq-branch-scientific', countryId: 'iq' })
        ]);

        setCountries(cnts);
        setSystems(syss);
        setStages(stgs);
        setGrades(grds);
        setBranches(brns);
        setSubjects(sbjs);
      } catch (e) {
        console.warn('Notice loading hierarchy metadata:', e);
      }
    }

    initHierarchy();
  }, []);

  // When grade or branch changes, re-fetch available subjects
  useEffect(() => {
    async function updateSubjects() {
      const sbjs = await hierarchyService.getSubjects({
        countryId: selectedCountryId,
        gradeId: selectedGradeId,
        branchId: selectedBranchId
      });
      setSubjects(sbjs);
      if (sbjs.length > 0 && !sbjs.some(s => s.id === selectedSubjectId)) {
        setSelectedSubjectId(sbjs[0].id);
      }
    }
    updateSubjects();
  }, [selectedCountryId, selectedGradeId, selectedBranchId]);

  // Load terms & chapters & curriculum content
  useEffect(() => {
    hierarchyService
      .getTerms(selectedSubjectId, { includeUnpublished: true })
      .then((tList) => {
        setTerms(tList);
      })
      .catch(() => setTerms([]));
  }, [selectedSubjectId]);

  useEffect(() => {
    loadCurriculumData();
  }, [selectedSubjectId, selectedTermId]);

  async function loadCurriculumData() {
    setIsLoading(true);
    try {
      const fetchedChapters = await curriculumService.getChapters(true);
      const scopedChapters = fetchedChapters.filter((ch) => {
        const subjectOk = ch.subjectId ? ch.subjectId === selectedSubjectId : selectedSubjectId === 'iq-g12-sci-math';
        const termOk = !selectedTermId || !ch.termId || ch.termId === selectedTermId;
        return subjectOk && termOk;
      });
      const enrichedChapters = await Promise.all(
        scopedChapters.map(async (ch) => {
          const fetchedUnits = await curriculumService.getUnits(ch.id, true);
          const enrichedUnits = await Promise.all(
            fetchedUnits.map(async (u) => {
              const fetchedLessons = await curriculumService.getLessons(u.id, true);
              return { ...u, lessons: fetchedLessons };
            })
          );
          return { ...ch, units: enrichedUnits };
        })
      );
      setChapters(enrichedChapters);
      setExpandedChapter(enrichedChapters.length > 0 ? enrichedChapters[0].id : null);
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  }

  const handleAddChapter = () => {
    setHierarchyFeedback(null);
    setCreateModal({
      mode: 'chapter',
      title: '',
      description: '',
    });
  };

  const handleAddUnit = (chapterId: string, currentUnitsCount: number) => {
    setHierarchyFeedback(null);
    setCreateModal({
      mode: 'unit',
      chapterId,
      currentUnitsCount,
      title: '',
      description: '',
    });
  };

  const handleSubmitCreateModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createModal || !createModal.title.trim()) return;
    setIsCreatingNode(true);
    setHierarchyFeedback(null);
    try {
      if (createModal.mode === 'chapter') {
        await curriculumService.addChapter({
          title: createModal.title.trim(),
          description: createModal.description.trim() || 'وصف الفصل الجديد في المنهج',
          countryId: selectedCountryId,
          systemId: selectedSystemId,
          stageId: selectedStageId,
          gradeId: selectedGradeId,
          branchId: selectedBranchId,
          subjectId: selectedSubjectId,
          termId: selectedTermId || undefined,
          order: chapters.length + 1,
          status: 'draft',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as any);
        setHierarchyFeedback({ type: 'success', text: 'تمت إضافة الفصل بنجاح.' });
      } else if (createModal.chapterId) {
        await curriculumService.addUnit({
          chapterId: createModal.chapterId,
          subjectId: selectedSubjectId,
          gradeId: selectedGradeId,
          branchId: selectedBranchId,
          termId: selectedTermId || undefined,
          title: createModal.title.trim(),
          description: createModal.description.trim() || 'وصف الوحدة التعليمية',
          order: (createModal.currentUnitsCount || 0) + 1,
          status: 'draft',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        setHierarchyFeedback({ type: 'success', text: 'تمت إضافة الوحدة بنجاح.' });
      }
      setCreateModal(null);
      await loadCurriculumData();
    } catch (error: any) {
      console.error(error);
      setHierarchyFeedback({
        type: 'error',
        text: error?.message || 'تعذر حفظ العنصر الجديد في المنهج.',
      });
    } finally {
      setIsCreatingNode(false);
    }
  };

  const handleAppendValidatedPdfFiles = async (files: File[], sourceLabel?: string) => {
    if (!files || files.length === 0) return;
    setIsValidatingPdfs(true);
    setPdfFeedback(null);
    try {
      const { validFiles, errors } = await curriculumPdfService.validateSelectedPdfFiles(files);
      setSelectedPdfFiles((prev) => {
        const seen = new Set(prev.map((p) => p.integrity.fileHashSha256));
        const merged = [...prev];
        for (const vf of validFiles) {
          if (!seen.has(vf.integrity.fileHashSha256)) {
            merged.push(vf);
            seen.add(vf.integrity.fileHashSha256);
          }
        }
        return merged;
      });
      if (errors.length > 0) {
        setPdfFeedback({ type: 'error', text: errors.join(' | ') });
      } else if (validFiles.length > 0) {
        setPdfFeedback({
          type: 'success',
          text: `تم التحقق من تكامل ${validFiles.length} ملف PDF${sourceLabel ? ` (${sourceLabel})` : ''} بنجاح عبر SHA-256 وفحص الترويسة.`,
        });
      }
    } catch (err: any) {
      setPdfFeedback({ type: 'error', text: err?.message || 'تعذر التحقق من ملفات PDF.' });
    } finally {
      setIsValidatingPdfs(false);
    }
  };

  const handleSelectPdfFilesForAi = async (filesList: FileList | null) => {
    if (!filesList || filesList.length === 0) return;
    await handleAppendValidatedPdfFiles(Array.from(filesList));
  };

  const handleExtractCurriculumWithGemini = async () => {
    if (selectedPdfFiles.length === 0) {
      setPdfFeedback({ type: 'error', text: 'يرجى إرفاق ملف PDF واحد على الأقل أولاً.' });
      return;
    }
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setIsExtractingWithGemini(true);
    setPdfUploadProgress(null);
    setPdfFeedback(null);
    try {
      const subjectName = subjects.find((s) => s.id === selectedSubjectId)?.nameAr || 'الرياضيات';
      const gradeLabel = grades.find((g) => g.id === selectedGradeId)?.nameAr || 'السادس الإعدادي';
      const branchLabel = branches.find((b) => b.id === selectedBranchId)?.nameAr || 'العلمي';

      const result = await curriculumPdfService.extractStructureFromPdfs({
        files: selectedPdfFiles,
        subjectId: selectedSubjectId,
        subjectName,
        gradeId: selectedGradeId,
        gradeLabel,
        branchLabel,
        onUploadProgress: setPdfUploadProgress,
        signal: controller.signal,
      });

      setExtractionResult(result);
      setPdfFeedback({
        type: 'success',
        text: `اكتشف Gemini AI (${result.modelUsed}): ${result.summary.chaptersCount} فصول، ${result.summary.unitsCount} وحدات، ${result.summary.lessonsCount} درساً، و${result.summary.relationsCount} علاقة مفاهيمية.`,
      });
    } catch (err: any) {
      setPdfFeedback({
        type: 'error',
        text:
          err?.name === 'AbortError' || controller.signal.aborted
            ? 'تم إلغاء رفع الملف واستخراج الهيكل.'
            : err?.message || 'فشل تحليل ملفات PDF بـ Gemini AI.',
      });
    } finally {
      uploadAbortRef.current = null;
      setPdfUploadProgress(null);
      setIsExtractingWithGemini(false);
    }
  };

  const handleCommitExtractedToFirestore = async () => {
    if (!extractionResult || extractionResult.chapters.length === 0) return;
    setIsCommittingStructure(true);
    setPdfFeedback(null);
    try {
      const saved = await curriculumPdfService.commitExtractedStructure({
        countryId: selectedCountryId,
        systemId: selectedSystemId,
        stageId: selectedStageId,
        gradeId: selectedGradeId,
        branchId: selectedBranchId,
        subjectId: selectedSubjectId,
        termId: selectedTermId || undefined,
        status: saveStructureStatus,
        chapters: extractionResult.chapters,
        conceptRelations: extractionResult.conceptRelations,
      });

      await loadCurriculumData();
      setPdfFeedback({
        type: 'success',
        text: `تم الحفظ في Firestore: +${saved.insertedChapters} فصول (${saved.skippedChapters} موجودة)، +${saved.insertedUnits} وحدات، +${saved.insertedLessons} دروس، +${saved.insertedObjectives} أهداف تعليمية.`,
      });
    } catch (err: any) {
      setPdfFeedback({ type: 'error', text: err?.message || 'تعذر حفظ الهيكل في Firestore.' });
    } finally {
      setIsCommittingStructure(false);
    }
  };

  // Convert live Firestore chapters into ConceptMapChapterNode shape as fallback when no active PDF extraction
  const storedCurriculumGraphChapters: DiscoveredChapterNode[] = useMemo(
    () =>
      chapters.map((ch, idx) => ({
        order: ch.order || idx + 1,
        title: ch.title,
        description: ch.description,
        existsInFirestore: true,
        existingId: ch.id,
        units: (ch.units || []).map((u, ui) => ({
          order: u.order || ui + 1,
          title: u.title,
          description: u.description,
          existsInFirestore: true,
          existingId: u.id,
          lessons: (u.lessons || []).map((l, li) => ({
            order: l.order || li + 1,
            title: l.title,
            description: l.description,
            printedPageStart: l.textbookPageStart,
            printedPageEnd: l.textbookPageEnd,
            learningObjectives: l.learningObjectives,
            existsInFirestore: true,
            existingId: l.id,
          })),
        })),
      })),
    [chapters]
  );

  // Filtered chapters based on search query
  const filteredChapters = chapters.filter(c => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();
    const matchChapter = c.title.toLowerCase().includes(query);
    const matchUnit = c.units?.some(u => u.title.toLowerCase().includes(query) || u.lessons?.some(l => l.title.toLowerCase().includes(query)));
    return matchChapter || matchUnit;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-20">
      {/* Header with Title and Add Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black font-cairo text-slate-900 tracking-tight">إدارة المناهج والمسارات التعليمية</h1>
          <p className="text-sm text-slate-500 mt-1">
            تنظيم المحتوى الشامل: الدولة ← النظام التعليمي ← المرحلة ← الصف ← الفرع ← المادة ← الكورس ← الفصل ← الوحدة ← الدرس
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link to="/admin/curriculum-completion">
            <Button variant="outline" className="gap-2 font-bold border-indigo-200 text-indigo-700 hover:bg-indigo-50">
              <Sparkles className="w-4 h-4" /> لوحة اكتمال المناهج والكتب
            </Button>
          </Link>
          <Button onClick={handleAddChapter} className="gap-2 shadow-sm font-bold bg-primary-600 hover:bg-primary-700">
            <Plus className="w-5 h-5" /> إضافة فصل جديد
          </Button>
        </div>
      </div>

      {hierarchyFeedback && (
        <div
          className={cn(
            'p-3.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2',
            hierarchyFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          )}
        >
          <div className="flex items-center gap-2">
            {hierarchyFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{hierarchyFeedback.text}</span>
          </div>
          <button type="button" onClick={() => setHierarchyFeedback(null)} className="text-xs underline">
            إغلاق
          </button>
        </div>
      )}

      {/* Global Multi-Country Hierarchy Navigator */}
      <Card className="border-slate-200 shadow-sm bg-gradient-to-br from-slate-900 via-slate-850 to-indigo-950 text-white overflow-hidden">
        <CardContent className="p-5 md:p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Globe className="w-5 h-5 text-primary-400" />
              <span className="font-bold text-base font-cairo">محدد المسار المنهجي المعتمد</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2.5 py-0.5 rounded-full font-medium">
                جاهز للتوسع متعدد الدول 🌍
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-1">
            {/* 1. الدولة */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 flex items-center gap-1">
                <Globe className="w-3.5 h-3.5 text-primary-400" /> الدولة:
              </label>
              <select
                value={selectedCountryId}
                onChange={(e) => setSelectedCountryId(e.target.value)}
                className="w-full bg-slate-800/90 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white focus:ring-1 focus:ring-primary-500 font-medium"
              >
                {countries.map(c => (
                  <option key={c.id} value={c.id} className="bg-slate-900 text-white">
                    {c.flagEmoji} {c.nameAr}
                  </option>
                ))}
              </select>
            </div>

            {/* 2. النظام التعليمي */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-indigo-400" /> النظام:
              </label>
              <select
                value={selectedSystemId}
                onChange={(e) => setSelectedSystemId(e.target.value)}
                className="w-full bg-slate-800/90 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white focus:ring-1 focus:ring-primary-500 font-medium"
              >
                {systems.map(s => (
                  <option key={s.id} value={s.id} className="bg-slate-900 text-white">
                    {s.nameAr}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. المرحلة التعليمية */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 flex items-center gap-1">
                <GraduationCap className="w-3.5 h-3.5 text-amber-400" /> المرحلة:
              </label>
              <select
                value={selectedStageId}
                onChange={(e) => setSelectedStageId(e.target.value)}
                className="w-full bg-slate-800/90 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white focus:ring-1 focus:ring-primary-500 font-medium"
              >
                {stages.map(st => (
                  <option key={st.id} value={st.id} className="bg-slate-900 text-white">
                    {st.nameAr}
                  </option>
                ))}
              </select>
            </div>

            {/* 4. الصف الدراسي */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5 text-cyan-400" /> الصف:
              </label>
              <select
                value={selectedGradeId}
                onChange={(e) => setSelectedGradeId(e.target.value)}
                className="w-full bg-slate-800/90 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white focus:ring-1 focus:ring-primary-500 font-medium"
              >
                {grades.map(g => (
                  <option key={g.id} value={g.id} className="bg-slate-900 text-white">
                    {g.nameAr}
                  </option>
                ))}
              </select>
            </div>

            {/* 5. الفرع / المسار */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-rose-400" /> الفرع:
              </label>
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="w-full bg-slate-800/90 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white focus:ring-1 focus:ring-primary-500 font-medium"
              >
                {branches.map(b => (
                  <option key={b.id} value={b.id} className="bg-slate-900 text-white">
                    {b.nameAr}
                  </option>
                ))}
              </select>
            </div>

            {/* 6. المادة الدراسية */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 flex items-center gap-1">
                <FileText className="w-3.5 h-3.5 text-emerald-400" /> المادة:
              </label>
              <select
                value={selectedSubjectId}
                onChange={(e) => {
                  setSelectedSubjectId(e.target.value);
                  setSelectedTermId('');
                }}
                className="w-full bg-slate-800/90 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white focus:ring-1 focus:ring-primary-500 font-medium"
              >
                {subjects.map(s => (
                  <option key={s.id} value={s.id} className="bg-slate-900 text-white">
                    {s.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Term / Semester Filter + Breadcrumb Info Bar */}
          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <div className="w-full max-w-full min-w-0 flex items-center gap-2 text-xs text-slate-300 overflow-x-auto no-scrollbar whitespace-nowrap">
              <span className="text-slate-400">المسار النشط حالياً:</span>
              <span className="text-primary-300 font-bold">
                {countries.find(c => c.id === selectedCountryId)?.nameAr || 'العراق'} {countries.find(c => c.id === selectedCountryId)?.flagEmoji || '🇮🇶'}
              </span>
              <span>←</span>
              <span>{systems.find(s => s.id === selectedSystemId)?.nameAr || 'التعليم العام'}</span>
              <span>←</span>
              <span>{stages.find(st => st.id === selectedStageId)?.nameAr || 'المرحلة الإعدادية'}</span>
              <span>←</span>
              <span className="text-amber-300 font-bold">{grades.find(g => g.id === selectedGradeId)?.nameAr || 'السادس الإعدادي'}</span>
              <span>←</span>
              <span>{branches.find(b => b.id === selectedBranchId)?.nameAr || 'العلمي'}</span>
              <span>←</span>
              <span className="text-emerald-300 font-bold">{subjects.find(s => s.id === selectedSubjectId)?.nameAr || 'الرياضيات'}</span>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-[11px] font-bold text-slate-300 shrink-0">الكورس / الفصل:</span>
              <select
                aria-label="تصفية حسب الكورس الدراسي"
                value={selectedTermId}
                onChange={(e) => setSelectedTermId(e.target.value)}
                className="flex-1 sm:flex-none min-h-[40px] bg-slate-800/90 border border-white/10 rounded-lg px-2.5 py-1.5 text-base sm:text-xs text-white font-medium"
              >
                <option value="" className="bg-slate-900 text-white">جميع الكورسات</option>
                {terms.map((t) => (
                  <option key={t.id} value={t.id} className="bg-slate-900 text-white">
                    {t.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Workspace View Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-2xl p-2 shadow-2xs min-w-0">
        <div className="w-full max-w-full min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveView('hierarchy')}
            className={cn(
              'px-3.5 py-2 min-h-[42px] rounded-xl text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0',
              activeView === 'hierarchy'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            )}
          >
            <Layers className="w-4 h-4 shrink-0" />
            هيكل الفصول والوحدات ({chapters.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveView('pdf_ai')}
            className={cn(
              'px-3.5 py-2 min-h-[42px] rounded-xl text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0',
              activeView === 'pdf_ai'
                ? 'bg-sky-700 text-white'
                : 'text-slate-600 hover:bg-sky-50 hover:text-sky-800'
            )}
          >
            <Upload className="w-4 h-4 shrink-0" />
            رفع PDF واستخراج الهيكل بـ Gemini AI
          </button>

          <button
            type="button"
            onClick={() => setActiveView('concept_map')}
            className={cn(
              'px-3.5 py-2 min-h-[42px] rounded-xl text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0',
              activeView === 'concept_map'
                ? 'bg-indigo-700 text-white'
                : 'text-slate-600 hover:bg-indigo-50 hover:text-indigo-800'
            )}
          >
            <Network className="w-4 h-4 shrink-0" />
            الخريطة الذهنية التفاعلية (D3 ConceptMap)
          </button>
        </div>

        <span className="text-[11px] font-medium text-slate-500 px-2 shrink-0">
          المادة النشطة: {subjects.find((s) => s.id === selectedSubjectId)?.nameAr || 'الرياضيات'}
        </span>
      </div>

      {/* PDF Upload & Gemini AI Curriculum Structure Extraction Panel */}
      {activeView === 'pdf_ai' && (
        <div className="space-y-6">
          <Card className="border-slate-200 shadow-xs">
            <CardContent className="p-4 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base sm:text-lg font-black font-cairo text-slate-900 flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-sky-600 shrink-0" />
                    خدمة استيراد وتحليل هيكل المنهج من PDF عبر Gemini AI
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    ارفع ملفات PDF لكتاب الرياضيات (الحد الفعلي عبر Supabase Storage حتى 50 ميجابايت — 50 MB) أو استخدم استوديو المنهج والحلول لتفكيك الصفحات بصرياً بدقة أعلى ومعاينتها قبل الاعتماد.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto flex-wrap justify-end">
                  <Link
                    to="/admin/curriculum-studio"
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#4D3C82] hover:bg-[#3E306B] text-white text-xs font-bold transition-colors shadow-xs"
                  >
                    <Sparkles className="w-4 h-4 text-[#F0B775]" />
                    <span>الانتقال إلى استوديو المنهج والحلول (المستخرج الرئيسي)</span>
                  </Link>

                  <Button
                    type="button"
                    onClick={() => setDrivePickerOpen(true)}
                    disabled={isValidatingPdfs}
                    variant="outline"
                    className="w-full sm:w-auto min-h-[44px] border-blue-200 text-blue-700 hover:bg-blue-50 text-xs font-bold gap-2 px-4 py-2.5 rounded-xl justify-center"
                  >
                    <HardDrive className="w-4 h-4" />
                    <span>استيراد PDF من Google Drive</span>
                  </Button>

                  <label className="w-full sm:w-auto min-h-[44px] cursor-pointer inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition-colors">
                    {isValidatingPdfs ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    <span>اختيار ملفات PDF (حتى 50MB)</span>
                    <input
                      type="file"
                      accept="application/pdf"
                      multiple
                      onChange={(e) => handleSelectPdfFilesForAi(e.target.files)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {pdfFeedback && (
                <div
                  className={cn(
                    'p-3.5 rounded-xl border text-xs font-bold flex items-center gap-2',
                    pdfFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  )}
                >
                  {pdfFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{pdfFeedback.text}</span>
                </div>
              )}

              {selectedPdfFiles.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700">
                    الملفات المتحقّق من سلامتها ({selectedPdfFiles.length}):
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {selectedPdfFiles.map((item) => (
                      <div
                        key={item.integrity.fileHashSha256}
                        className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50/70 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{item.file.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {item.integrity.numPages} صفحات · {formatFileSizeAr(item.file.size)} · SHA-256: {item.integrity.fileHashSha256.slice(0, 12)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPdfFiles((prev) =>
                              prev.filter(
                                (x) => x.integrity.fileHashSha256 !== item.integrity.fileHashSha256
                              )
                            )
                          }
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                          title="إزالة الملف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {isExtractingWithGemini && pdfUploadProgress && (
                <UploadProgressCard
                  fileName={pdfUploadProgress.fileName}
                  uploadedBytes={pdfUploadProgress.uploadedBytes}
                  totalBytes={pdfUploadProgress.totalBytes}
                  percent={pdfUploadProgress.percent}
                  speedBytesPerSec={pdfUploadProgress.speedBytesPerSec}
                  etaSeconds={pdfUploadProgress.etaSeconds}
                  currentChunk={pdfUploadProgress.currentChunk}
                  totalChunks={pdfUploadProgress.totalChunks}
                  stageTone={
                    pdfUploadProgress.phase === 'completed'
                      ? 'analyzing'
                      : 'uploading'
                  }
                  stageText={
                    pdfUploadProgress.phase === 'completed'
                      ? 'اكتمل الرفع — جاري استخراج هيكل المنهج بـ Gemini AI...'
                      : pdfUploadProgress.stageLabel || 'جاري رفع الملف...'
                  }
                  onCancel={() => uploadAbortRef.current?.abort()}
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  onClick={handleExtractCurriculumWithGemini}
                  disabled={selectedPdfFiles.length === 0 || isExtractingWithGemini}
                  className="bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs gap-2 px-5 py-2.5 rounded-xl"
                >
                  {isExtractingWithGemini ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-sky-400" />
                  )}
                  تحليل ملفات PDF واستخراج الهيكل بـ Gemini AI
                </Button>

                {extractionResult && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="حالة الحفظ في Firestore"
                      value={saveStructureStatus}
                      onChange={(e) =>
                        setSaveStructureStatus(e.target.value as 'draft' | 'published')
                      }
                      className="border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-bold bg-white"
                    >
                      <option value="draft">حفظ كمسودة (Draft)</option>
                      <option value="published">نشر مباشر (Published)</option>
                    </select>

                    <Button
                      type="button"
                      onClick={handleCommitExtractedToFirestore}
                      disabled={isCommittingStructure}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-2 px-4 py-2.5 rounded-xl"
                    >
                      {isCommittingStructure ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Database className="w-4 h-4" />
                      )}
                      تخزين الهيكل المكتشف في Firestore
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {extractionResult && (
            <>
              {/* Discovered Hierarchy Preview */}
              <Card className="border-slate-200 shadow-xs">
                <CardContent className="p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-black text-slate-900 font-cairo">
                        الهيكل المستخرج للمراجعة قبل أو بعد التخزين
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">{extractionResult.bookOverview}</p>
                    </div>
                    <div className="text-xs font-mono font-bold text-slate-700">
                      فصول: {extractionResult.summary.chaptersCount} · وحدات: {extractionResult.summary.unitsCount} · دروس: {extractionResult.summary.lessonsCount} · علاقات: {extractionResult.summary.relationsCount}
                    </div>
                  </div>

                  <div className="space-y-3">
                    {extractionResult.chapters.map((ch) => (
                      <div
                        key={`${ch.order}_${ch.title}`}
                        className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-black text-sm text-slate-900 font-cairo">
                            {ch.order}. {ch.title}
                          </div>
                          <div className="text-[11px] text-slate-600 font-bold">
                            {ch.existsInFirestore ? 'موجود مسبقاً في Firestore (سيُربط)' : 'جديد (سيُنشأ)'}
                            {ch.printedPageStart && ch.printedPageEnd
                              ? ` · ص ${ch.printedPageStart}-${ch.printedPageEnd}`
                              : ''}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {ch.units.map((u) => (
                            <div
                              key={`${u.order}_${u.title}`}
                              className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5"
                            >
                              <div className="font-bold text-xs text-indigo-900">
                                الوحدة {u.order}: {u.title}
                              </div>
                              <ul className="space-y-1 text-[11px] text-slate-700 pr-3 list-disc">
                                {u.lessons.map((l) => (
                                  <li key={`${l.order}_${l.title}`}>
                                    <span className="font-semibold">{l.title}</span>
                                    {l.printedPageStart && (
                                      <span className="text-slate-400 font-mono"> (ص {l.printedPageStart})</span>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Live D3 ConceptMap directly from PDF extraction */}
              <ConceptMap
                title={`${subjects.find((s) => s.id === selectedSubjectId)?.nameAr || 'الرياضيات'} (مستخرج من PDF)`}
                chapters={extractionResult.chapters}
                relations={extractionResult.conceptRelations}
              />
            </>
          )}
        </div>
      )}

      {/* Standalone D3 ConceptMap View (uses extracted PDF structure if present, otherwise live Firestore curriculum) */}
      {activeView === 'concept_map' && (
        <ConceptMap
          title={subjects.find((s) => s.id === selectedSubjectId)?.nameAr || 'الرياضيات'}
          chapters={
            extractionResult ? extractionResult.chapters : storedCurriculumGraphChapters
          }
          relations={extractionResult ? extractionResult.conceptRelations : []}
          height={620}
        />
      )}

      {/* Search and Filters Toolbar + Firestore Hierarchy List */}
      {activeView === 'hierarchy' && (
        <>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="البحث في الفصول والوحدات والدروس..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-3 pr-9 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500 shadow-2xs"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 font-medium">
                إجمالي الفصول المعروضة: <strong className="text-slate-900 font-bold">{filteredChapters.length}</strong>
              </span>
            </div>
          </div>

          {/* Chapters & Units List */}
          {isLoading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
            </div>
          ) : (
            <div className="space-y-4">
              {filteredChapters.map((chapter) => (
            <Card key={chapter.id} className="overflow-hidden border-slate-200 shadow-xs hover:border-slate-300 transition-all">
              <div 
                className="p-4 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between cursor-pointer select-none"
                onClick={() => setExpandedChapter(expandedChapter === chapter.id ? null : chapter.id)}
              >
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="w-9 h-9 rounded-xl bg-primary-100 text-primary-700 flex items-center justify-center font-bold text-sm">
                    {chapter.order || 1}
                  </div>
                  <div>
                    <h2 className="text-lg font-bold font-cairo text-slate-900">{chapter.title}</h2>
                    <p className="text-xs text-slate-500 truncate max-w-md">{chapter.description}</p>
                  </div>
                  <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${chapter.status === 'published' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-amber-100 text-amber-800 border border-amber-200'}`}>
                    {chapter.status === 'published' ? 'منشور رسمياً' : 'مسودة قيد التدقيق'}
                  </span>
                  <span className="text-[11px] text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md font-mono">
                    {chapter.units?.length || 0} وحدات
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {expandedChapter === chapter.id ? <ChevronUp className="w-5 h-5 text-slate-400" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
                </div>
              </div>

              {expandedChapter === chapter.id && (
                <CardContent className="p-5 bg-white space-y-4">
                  <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                    <span className="text-xs font-bold text-slate-700">الوحدات والدروس المندرجة تحت هذا الفصل:</span>
                    <Button 
                      size="sm" 
                      variant="outline" 
                      onClick={() => handleAddUnit(chapter.id, chapter.units?.length || 0)} 
                      className="gap-1.5 text-xs h-8 border-slate-200 hover:bg-slate-50"
                    >
                      <Plus className="w-3.5 h-3.5" /> إضافة وحدة
                    </Button>
                  </div>

                  {chapter.units && chapter.units.length > 0 ? (
                    <div className="space-y-4">
                      {chapter.units.map(unit => (
                        <div key={unit.id} className="border border-slate-200/90 rounded-xl p-4 bg-slate-50/40 space-y-3">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                              <span className="w-2 h-2 rounded-full bg-primary-500" />
                              <h3 className="font-bold font-cairo text-slate-800 text-sm">{unit.title}</h3>
                              <span className="text-[10px] text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
                                {unit.lessons?.length || 0} دروس
                              </span>
                            </div>
                            <div className="flex gap-2">
                              <Link to={`/admin/lessons/new/${unit.id}/${chapter.id}`}>
                                <Button size="sm" className="gap-1 text-xs h-8 bg-primary-600 hover:bg-primary-700 text-white font-bold">
                                  <Plus className="w-3.5 h-3.5" /> درس جديد
                                </Button>
                              </Link>
                            </div>
                          </div>

                          {unit.lessons && unit.lessons.length > 0 ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                              {unit.lessons.map(lesson => (
                                <div key={lesson.id} className="flex items-center justify-between bg-white p-3 rounded-lg border border-slate-200/80 shadow-2xs hover:border-primary-200 transition-all">
                                  <div className="space-y-0.5 flex-1 min-w-0 pr-2">
                                    <div className="font-medium text-xs text-slate-800 truncate">{lesson.title}</div>
                                    <div className="text-[10px] text-slate-400 flex items-center gap-2">
                                      <span>{lesson.duration || 20} دقيقة</span>
                                      {lesson.learningObjectives?.length ? (
                                        <span>· {lesson.learningObjectives.length} أهداف تعليمية</span>
                                      ) : null}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${lesson.status === 'published' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600'}`}>
                                      {lesson.status === 'published' ? 'منشور' : 'مسودة'}
                                    </span>
                                    <Link to={`/admin/lessons/edit/${lesson.id}`}>
                                      <Button size="sm" variant="outline" className="h-7 w-7 p-0 text-slate-500 hover:text-primary-600">
                                        <Edit className="w-3.5 h-3.5" />
                                      </Button>
                                    </Link>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-slate-400 py-1">لا توجد دروس مضافة في هذه الوحدة حتى الآن.</p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-center text-slate-400 py-4 text-xs">لا توجد وحدات بعد في هذا الفصل.</p>
                  )}
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      )}
        </>
      )}

      {createModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3.5 sm:p-4 pb-safe">
          <form
            onSubmit={handleSubmitCreateModal}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4"
          >
            <h3 className="text-lg font-bold font-cairo text-slate-900">
              {createModal.mode === 'chapter' ? 'إضافة فصل جديد إلى المنهج' : 'إضافة وحدة جديدة إلى الفصل'}
            </h3>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {createModal.mode === 'chapter' ? 'اسم الفصل' : 'اسم الوحدة'}
              </label>
              <input
                type="text"
                required
                autoFocus
                value={createModal.title}
                onChange={(e) => setCreateModal((prev) => (prev ? { ...prev, title: e.target.value } : prev))}
                placeholder={createModal.mode === 'chapter' ? 'مثال: الفصل الأول: الأعداد المركبة' : 'مثال: الوحدة الأولى: الأساسيات'}
                className="w-full min-h-[44px] px-3 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">الوصف (اختياري)</label>
              <textarea
                rows={3}
                value={createModal.description}
                onChange={(e) => setCreateModal((prev) => (prev ? { ...prev, description: e.target.value } : prev))}
                placeholder="وصف مختصر للمحتوى..."
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateModal(null)}
                disabled={isCreatingNode}
                className="min-h-[44px]"
              >
                إلغاء
              </Button>
              <Button type="submit" disabled={isCreatingNode || !createModal.title.trim()} className="min-h-[44px]">
                {isCreatingNode ? <Loader2 className="w-4 h-4 animate-spin ml-1" /> : null}
                حفظ
              </Button>
            </div>
          </form>
        </div>
      )}
      <GoogleDrivePickerModal
        isOpen={drivePickerOpen}
        onClose={() => setDrivePickerOpen(false)}
        mode="multiple"
        title="استيراد ملفات المنهج من Google Drive إلى Gemini AI"
        subtitle="اختر ملفاً أو مجموعة ملفات PDF (فصول المنهج) لتحليل هيكلها وبناء الخريطة الذهنية."
        onFilesImported={(files) => handleAppendValidatedPdfFiles(files, 'من Google Drive')}
      />
    </div>
  );
}
