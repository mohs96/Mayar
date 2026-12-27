import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type {
  AcademicTextbook,
  CatalogGradeNode,
  CatalogStageNode,
  CatalogSubjectNode,
  CurriculumCatalogResponse,
} from '../../../shared/curriculumTypes';
import { TextbookPortalLayout } from '../../components/curriculum/TextbookPortalLayout';
import { TextbookCoverArt } from '../../components/curriculum/TextbookCoverArt';
import {
  CurriculumApiError,
  fetchCurriculumCatalog,
  getDomainProfileLabel,
  getSavedTextbookIds,
  subscribeSavedTextbooks,
  toggleSavedTextbook,
} from '../../services/universalCurriculumService';

interface FlattenedBook {
  textbook: AcademicTextbook;
  subject: CatalogSubjectNode;
  grade: CatalogGradeNode | null;
  stage: CatalogStageNode | null;
}

export function CurriculumLibraryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const isSavedTab = searchParams.get('tab') === 'saved';

  const [catalog, setCatalog] = useState<CurriculumCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; debugCode?: string } | null>(null);

  const [selectedStageId, setSelectedStageId] = useState<string>('all');
  const [selectedGradeId, setSelectedGradeId] = useState<string>('all');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [savedIds, setSavedIds] = useState<string[]>(() => getSavedTextbookIds());

  const loadCatalog = () => {
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    fetchCurriculumCatalog(controller.signal)
      .then((data) => {
        setCatalog(data);
        setLoading(false);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        const msg =
          err instanceof CurriculumApiError
            ? err.message
            : 'تعذر تحميل مكتبة الكتب المنهجية حالياً.';
        const code = err instanceof CurriculumApiError ? err.debugCode : undefined;
        setError({ message: msg, debugCode: code });
        setLoading(false);
      });
    return () => controller.abort();
  };

  useEffect(() => {
    const cancel = loadCatalog();
    return cancel;
  }, []);

  useEffect(() => {
    return subscribeSavedTextbooks((ids) => setSavedIds(ids));
  }, []);

  const stages = catalog?.stages || [];

  const availableGrades = useMemo<CatalogGradeNode[]>(() => {
    if (selectedStageId === 'all') {
      return stages.flatMap((s) => s.grades);
    }
    const found = stages.find((s) => s.id === selectedStageId);
    return found ? found.grades : [];
  }, [stages, selectedStageId]);

  const availableSubjects = useMemo<CatalogSubjectNode[]>(() => {
    if (selectedGradeId !== 'all') {
      const grade = availableGrades.find((g) => g.id === selectedGradeId);
      return grade ? grade.subjects : [];
    }
    const fromGrades = availableGrades.flatMap((g) => g.subjects);
    if (selectedStageId === 'all') {
      return [...fromGrades, ...(catalog?.unassignedSubjects || [])];
    }
    return fromGrades;
  }, [availableGrades, selectedGradeId, selectedStageId, catalog?.unassignedSubjects]);

  const allBooks = useMemo<FlattenedBook[]>(() => {
    if (!catalog) return [];
    const list: FlattenedBook[] = [];
    for (const stage of catalog.stages) {
      for (const grade of stage.grades) {
        for (const subject of grade.subjects) {
          for (const textbook of subject.textbooks) {
            list.push({ textbook, subject, grade, stage });
          }
        }
      }
    }
    for (const subject of catalog.unassignedSubjects || []) {
      for (const textbook of subject.textbooks) {
        list.push({ textbook, subject, grade: null, stage: null });
      }
    }
    return list;
  }, [catalog]);

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allBooks.filter((entry) => {
      if (isSavedTab && !savedIds.includes(entry.textbook.id)) return false;
      if (!isSavedTab) {
        if (selectedStageId !== 'all' && entry.stage?.id !== selectedStageId) return false;
        if (selectedGradeId !== 'all' && entry.grade?.id !== selectedGradeId) return false;
        if (selectedSubjectId !== 'all' && entry.subject.id !== selectedSubjectId) return false;
      }
      if (q) {
        const hay = [
          entry.textbook.title,
          entry.textbook.edition_label,
          entry.textbook.authors,
          String(entry.textbook.edition_year || ''),
          entry.subject.title,
          entry.grade?.name,
          entry.stage?.name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    allBooks,
    isSavedTab,
    savedIds,
    selectedStageId,
    selectedGradeId,
    selectedSubjectId,
    searchQuery,
  ]);

  const handleStageSelect = (stageId: string) => {
    setSelectedStageId(stageId);
    setSelectedGradeId('all');
    setSelectedSubjectId('all');
  };

  const handleGradeSelect = (gradeId: string) => {
    setSelectedGradeId(gradeId);
    setSelectedSubjectId('all');
  };

  const handleToggleSave = (e: React.MouseEvent, textbookId: string) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSavedTextbook(textbookId);
  };

  const clearTab = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('tab');
    setSearchParams(next);
  };

  const openSavedTab = () => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'saved');
    setSearchParams(next);
  };

  const hasActiveFilters =
    selectedStageId !== 'all' ||
    selectedGradeId !== 'all' ||
    selectedSubjectId !== 'all' ||
    searchQuery.trim().length > 0;

  return (
    <TextbookPortalLayout pageTitle={isSavedTab ? 'مكتبتي' : 'تصفح المراحل والمواد'}>
      {/* Page Header */}
      <header className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-cairo text-2xl font-bold tracking-tight text-[#231B42] sm:text-3xl">
            {isSavedTab ? 'مكتبتي المحفوظة' : 'حلول الكتب المنهجية الموثّقة'}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#5E5875] sm:text-[15px]">
            {isSavedTab
              ? 'الكتب التي حفظتها للرجوع السريع إلى فصولها وحلولها التفصيلية.'
              : 'تصفح المناهج حسب المرحلة والصف والمادة، مع حلول خطوة بخطوة واضحة ومراجعة رمزية.'}
          </p>
        </div>

        {/* All vs Saved View Switcher */}
        <div className="inline-flex shrink-0 self-start rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] p-1">
          <button
            type="button"
            onClick={clearTab}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              !isSavedTab
                ? 'bg-[#4D3C82] text-white'
                : 'text-[#5E5875] hover:bg-[#F8F7FC] hover:text-[#231B42]'
            }`}
          >
            جميع الكتب
          </button>
          <button
            type="button"
            onClick={openSavedTab}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              isSavedTab
                ? 'bg-[#4D3C82] text-white'
                : 'text-[#5E5875] hover:bg-[#F8F7FC] hover:text-[#231B42]'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span>مكتبتي</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] tabular-nums ${
                isSavedTab ? 'bg-white/20 text-white' : 'bg-[#F0EDF8] text-[#4D3C82]'
              }`}
            >
              {savedIds.length}
            </span>
          </button>
        </div>
      </header>

      {/* Search & Stage -> Grade -> Subject Filter Bar */}
      <section className="mb-8 rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-4 shadow-[0_2px_12px_-4px_rgba(77,60,130,0.05)] sm:p-5">
        <div className="relative">
          <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#807A99]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم الكتاب، المادة، الصف، أو سنة الطبعة..."
            className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] py-2.5 pl-10 pr-10 text-sm text-[#1F1B30] placeholder:text-[#86809E] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#8B85C9]/20"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute left-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#7A7491] hover:bg-[#EAE6F6] hover:text-[#4D3C82]"
              aria-label="مسح البحث"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {!isSavedTab && !loading && !error && allBooks.length > 0 ? (
          <div className="mt-4 space-y-3 border-t border-[#F0EEF7] pt-4">
            {/* Stage Filter Row */}
            {stages.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="ml-1 text-xs font-semibold text-[#6B6682]">المرحلة:</span>
                <button
                  type="button"
                  onClick={() => handleStageSelect('all')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    selectedStageId === 'all'
                      ? 'border-[#4D3C82] bg-[#4D3C82] text-white'
                      : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9C2E3] hover:bg-[#FAF9FE]'
                  }`}
                >
                  الكل
                </button>
                {stages.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => handleStageSelect(st.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      selectedStageId === st.id
                        ? 'border-[#4D3C82] bg-[#4D3C82] text-white'
                        : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9C2E3] hover:bg-[#FAF9FE]'
                    }`}
                  >
                    {st.name}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Grade Filter Row */}
            {availableGrades.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="ml-1 text-xs font-semibold text-[#6B6682]">الصف:</span>
                <button
                  type="button"
                  onClick={() => handleGradeSelect('all')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    selectedGradeId === 'all'
                      ? 'border-[#6E63A8] bg-[#F0EDF8] font-semibold text-[#4D3C82]'
                      : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9C2E3] hover:bg-[#FAF9FE]'
                  }`}
                >
                  جميع الصفوف
                </button>
                {availableGrades.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => handleGradeSelect(g.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      selectedGradeId === g.id
                        ? 'border-[#6E63A8] bg-[#F0EDF8] font-semibold text-[#4D3C82]'
                        : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9C2E3] hover:bg-[#FAF9FE]'
                    }`}
                  >
                    {g.name}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Subject Filter Row */}
            {availableSubjects.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="ml-1 text-xs font-semibold text-[#6B6682]">المادة:</span>
                <button
                  type="button"
                  onClick={() => setSelectedSubjectId('all')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    selectedSubjectId === 'all'
                      ? 'border-[#8B85C9] bg-[#F5F3FB] font-semibold text-[#3D2E6B]'
                      : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9C2E3] hover:bg-[#FAF9FE]'
                  }`}
                >
                  جميع المواد
                </button>
                {availableSubjects.map((subj) => (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => setSelectedSubjectId(subj.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      selectedSubjectId === subj.id
                        ? 'border-[#8B85C9] bg-[#F5F3FB] font-semibold text-[#3D2E6B]'
                        : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9C2E3] hover:bg-[#FAF9FE]'
                    }`}
                  >
                    {subj.title}
                  </button>
                ))}

                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStageId('all');
                      setSelectedGradeId('all');
                      setSelectedSubjectId('all');
                      setSearchQuery('');
                    }}
                    className="mr-auto text-xs font-semibold text-[#4D3C82] hover:underline"
                  >
                    إعادة تعيين التصفية
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* States */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="flex animate-pulse gap-4 rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-5"
            >
              <div className="h-36 w-[108px] shrink-0 rounded-xl bg-[#ECEAF4]" />
              <div className="flex flex-1 flex-col justify-between py-1">
                <div className="space-y-2.5">
                  <div className="h-3.5 w-24 rounded bg-[#ECEAF4]" />
                  <div className="h-5 w-3/4 rounded bg-[#ECEAF4]" />
                  <div className="h-3.5 w-1/2 rounded bg-[#ECEAF4]" />
                </div>
                <div className="flex gap-3 pt-4">
                  <div className="h-4 w-20 rounded bg-[#ECEAF4]" />
                  <div className="h-4 w-20 rounded bg-[#ECEAF4]" />
                </div>
              </div>
            </div>
          ))}
          <div className="col-span-full flex items-center justify-center gap-2 pt-2 text-xs text-[#6B6682]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4D3C82]" />
            <span>جاري تحميل دليل الكتب المنهجية...</span>
          </div>
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[#E8D2CE] bg-[#FFFFFF] p-8 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#FDF2F0] text-[#9A3C2E]">
            <AlertCircle className="h-5 w-5" />
          </div>
          <h2 className="font-cairo text-lg font-bold text-[#231B42]">تعذر تحميل الكتب المنهجية</h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#5E5875]">{error.message}</p>
          <button
            type="button"
            onClick={() => loadCatalog()}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#3E306B]"
          >
            <RefreshCw className="h-4 w-4" />
            <span>إعادة المحاولة</span>
          </button>
        </div>
      ) : filteredBooks.length === 0 ? (
        <div className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] px-6 py-14 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F0EDF8] text-[#4D3C82]">
            {isSavedTab ? <Bookmark className="h-5 w-5" /> : <BookOpen className="h-5 w-5" />}
          </div>
          <h2 className="font-cairo text-lg font-bold text-[#231B42]">
            {isSavedTab
              ? 'مكتبتك فارغة حالياً'
              : hasActiveFilters
                ? 'لا توجد كتب مطابقة لخيارات البحث'
                : 'لا توجد كتب منشورة في الدليل بعد'}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[#5E5875]">
            {isSavedTab
              ? 'اضغط على أيقونة الحفظ داخل أي كتاب لإضافته هنا والوصول إليه بسرعة لاحقاً.'
              : hasActiveFilters
                ? 'جرّب توسيع معايير المرحلة أو الصف أو مسح عبارة البحث.'
                : 'سيتم عرض الكتب المنهجية وفصولها وحلولها الموثّقة هنا فور إضافتها ونشرها.'}
          </p>
          {isSavedTab ? (
            <button
              type="button"
              onClick={clearTab}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3E306B]"
            >
              تصفح جميع الكتب
            </button>
          ) : hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setSelectedStageId('all');
                setSelectedGradeId('all');
                setSelectedSubjectId('all');
                setSearchQuery('');
              }}
              className="mt-5 inline-flex items-center gap-2 rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-4 py-2 text-sm font-semibold text-[#4D3C82] hover:bg-[#F0EDF8]"
            >
              مسح التصفية
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="mb-4 flex items-center justify-between text-xs text-[#6B6682]">
            <span>
              عرض <strong className="font-semibold text-[#231B42] tabular-nums">{filteredBooks.length}</strong> كتاب منهجي
            </span>
            {catalog?.counts ? (
              <span className="tabular-nums">
                {catalog.counts.stages} مراحل · {catalog.counts.subjects} مواد
              </span>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredBooks.map(({ textbook, subject, grade, stage }) => {
              const saved = savedIds.includes(textbook.id);
              const chaptersCount = textbook.chapter_count ?? 0;
              const exercisesCount = textbook.exercise_count ?? 0;
              const verifiedCount = textbook.verified_solution_count ?? 0;
              const editionParts = [
                textbook.edition_label,
                textbook.edition_year ? `طبعة ${textbook.edition_year}` : null,
              ].filter(Boolean);

              return (
                <Link
                  key={textbook.id}
                  to={`/curriculum/textbooks/${encodeURIComponent(textbook.id)}`}
                  className="group relative flex gap-4 rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-4 shadow-[0_2px_12px_-4px_rgba(77,60,130,0.05)] transition-colors hover:border-[#BEB6DB] sm:gap-5 sm:p-5"
                >
                  <TextbookCoverArt
                    title={textbook.title}
                    subjectTitle={subject.title}
                    editionYear={textbook.edition_year}
                    coverUrl={textbook.cover_url}
                    domainProfile={subject.domain_profile}
                    size="md"
                  />

                  <div className="flex min-w-0 flex-1 flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-xs font-medium text-[#6B6682]">
                          {[stage?.name, grade?.name || subject.grade_level]
                            .filter(Boolean)
                            .join(' · ') || getDomainProfileLabel(subject.domain_profile)}
                        </p>

                        <button
                          type="button"
                          onClick={(e) => handleToggleSave(e, textbook.id)}
                          aria-label={saved ? 'إزالة من مكتبتي' : 'حفظ في مكتبتي'}
                          title={saved ? 'إزالة من مكتبتي' : 'حفظ في مكتبتي'}
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                            saved
                              ? 'border-[#C9C0E4] bg-[#F0EDF8] text-[#4D3C82]'
                              : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#807A99] hover:border-[#C9C0E4] hover:text-[#4D3C82]'
                          }`}
                        >
                          <Bookmark className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
                        </button>
                      </div>

                      <h2 className="mt-1 line-clamp-2 font-cairo text-base font-bold leading-snug text-[#231B42] transition-colors group-hover:text-[#4D3C82] sm:text-lg">
                        {textbook.title}
                      </h2>

                      <div className="mt-1.5 space-y-0.5 text-xs text-[#6B6682]">
                        {editionParts.length > 0 ? (
                          <p className="truncate tabular-nums">{editionParts.join(' · ')}</p>
                        ) : null}
                        {textbook.authors ? (
                          <p className="truncate">المؤلفون: {textbook.authors}</p>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-[#F0EEF7] pt-3">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F5E3F]">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>حلول موثّقة</span>
                      </span>

                      <div className="flex items-center gap-3 text-xs text-[#5E5875] tabular-nums">
                        {chaptersCount > 0 ? (
                          <span>{chaptersCount} فصول</span>
                        ) : null}
                        <span>
                          {verifiedCount > 0
                            ? `${verifiedCount} حل موثّق`
                            : exercisesCount > 0
                              ? `${exercisesCount} تمرين`
                              : 'قيد التحديث'}
                        </span>
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </TextbookPortalLayout>
  );
}
