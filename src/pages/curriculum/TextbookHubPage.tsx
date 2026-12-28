import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ProblemSetExerciseSummary,
  ProblemSetWithCount,
  TextbookTreeResponse,
  TextbookUnitTreeNode,
} from '../../../shared/curriculumTypes';
import { TextbookPortalLayout } from '../../components/curriculum/TextbookPortalLayout';
import { TextbookCoverArt } from '../../components/curriculum/TextbookCoverArt';
import { QuizletStudySuite } from '../../components/curriculum/QuizletStudySuite';
import {
  CurriculumApiError,
  fetchTextbookTree,
  formatExercisePillLabel,
  getSetTypeLabel,
  isEnrichmentUnit,
  isTextbookSaved,
  subscribeSavedTextbooks,
  toggleSavedTextbook,
} from '../../services/universalCurriculumService';

function unitMatchesQuery(node: TextbookUnitTreeNode, q: string): boolean {
  if (!q) return true;
  const hay = [
    node.unit_code,
    node.title,
    node.summary,
    node.page_start != null ? `${node.page_start}` : '',
    node.page_start != null ? `ص ${node.page_start}` : '',
    node.page_start != null ? `صفحة ${node.page_start}` : '',
    node.page_end != null ? `${node.page_end}` : '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (hay.includes(q)) return true;

  // Check problem sets and exercises
  for (const ps of node.problem_sets) {
    if (psMatchesQuery(ps, q)) return true;
  }
  for (const child of node.children) {
    if (unitMatchesQuery(child, q)) return true;
  }
  return false;
}

function psMatchesQuery(ps: ProblemSetWithCount, q: string): boolean {
  if (!q) return true;
  const hay = `${ps.title} ${ps.description || ''}`.toLowerCase();
  if (hay.includes(q)) return true;
  if (Array.isArray(ps.exercises)) {
    return ps.exercises.some((ex) => exerciseMatchesQuery(ex, q));
  }
  return false;
}

function exerciseMatchesQuery(ex: ProblemSetExerciseSummary, q: string): boolean {
  if (!q) return true;
  const pill = formatExercisePillLabel(ex.exercise_code, ex.order_index);
  const hay = `${pill} ${ex.exercise_code || ''} ${ex.title || ''} ${ex.is_ministerial ? 'وزاري' : ''}`.toLowerCase();
  return hay.includes(q);
}

function formatPageRange(start?: number | null, end?: number | null): string | null {
  if (start == null && end == null) return null;
  if (start != null && end != null && start !== end) return `ص ${start}–${end}`;
  return `ص ${start ?? end}`;
}

function collectAllUnitIds(nodes: TextbookUnitTreeNode[]): string[] {
  const ids: string[] = [];
  const walk = (list: TextbookUnitTreeNode[]) => {
    for (const n of list) {
      ids.push(n.id);
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(nodes);
  return ids;
}

export function TextbookHubPage() {
  const { textbookId } = useParams<{ textbookId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const [data, setData] = useState<TextbookTreeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<boolean>(() =>
    textbookId ? isTextbookSaved(textbookId) : false
  );
  const [activeStudyChapterId, setActiveStudyChapterId] = useState<string>(
    () => searchParams.get('chapter') || ''
  );

  const loadTextbook = () => {
    if (!textbookId) return;
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    fetchTextbookTree(textbookId, controller.signal)
      .then((res) => {
        setData(res);
        // Expand first chapter (and its direct children if compact) by default
        const initial = new Set<string>();
        if (res.units[0]) {
          initial.add(res.units[0].id);
          if (res.units[0].children.length <= 4) {
            for (const c of res.units[0].children) initial.add(c.id);
          }
        }
        setExpandedIds(initial);
        const queryCh = searchParams.get('chapter');
        if (queryCh && res.units.some((u) => u.id === queryCh)) {
          setActiveStudyChapterId(queryCh);
        } else if (res.units[0]) {
          setActiveStudyChapterId(res.units[0].id);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setError(
          err instanceof CurriculumApiError
            ? err.message
            : 'تعذر تحميل محتويات الكتاب المنهجي.'
        );
        setLoading(false);
      });
    return () => controller.abort();
  };

  useEffect(() => {
    const cancel = loadTextbook();
    return cancel;
  }, [textbookId]);

  useEffect(() => {
    if (!textbookId) return;
    setSaved(isTextbookSaved(textbookId));
    return subscribeSavedTextbooks((ids) => setSaved(ids.includes(textbookId)));
  }, [textbookId]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredRoots = useMemo(() => {
    if (!data?.units) return [];
    if (!normalizedQuery) return data.units;
    return data.units.filter((u) => unitMatchesQuery(u, normalizedQuery));
  }, [data?.units, normalizedQuery]);

  const allUnitIds = useMemo(
    () => (data?.units ? collectAllUnitIds(data.units) : []),
    [data?.units]
  );

  const toggleUnit = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => setExpandedIds(new Set(allUnitIds));
  const collapseAll = () => setExpandedIds(new Set());

  const handleToggleSave = () => {
    if (!textbookId) return;
    const result = toggleSavedTextbook(textbookId);
    setSaved(result.saved);
  };

  const renderProblemSet = (ps: ProblemSetWithCount) => {
    const allEx = Array.isArray(ps.exercises) ? ps.exercises : [];
    const matchingExercises = normalizedQuery
      ? allEx.filter((ex) => exerciseMatchesQuery(ex, normalizedQuery))
      : allEx;
    const showAllBecauseSetMatched =
      normalizedQuery && `${ps.title} ${ps.description || ''}`.toLowerCase().includes(normalizedQuery);
    const displayExercises = showAllBecauseSetMatched ? allEx : matchingExercises;

    return (
      <div
        key={ps.id}
        className="rounded-xl border border-[#ECEAF4] bg-[#FAF9FE] p-3.5 sm:p-4"
      >
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-cairo text-sm font-bold text-[#2B224C]">{ps.title}</h4>
            <span className="rounded-md border border-[#E5E3F0] bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-medium text-[#5E5875]">
              {getSetTypeLabel(ps.set_type)}
            </span>
          </div>
          <span className="text-xs font-medium text-[#6B6682] tabular-nums">
            {ps.exercise_count} {ps.exercise_count === 1 ? 'تمرين' : 'تمارين'}
          </span>
        </div>

        {displayExercises.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {displayExercises.map((ex) => {
              const label = formatExercisePillLabel(ex.exercise_code, ex.order_index);
              return (
                <Link
                  key={ex.id}
                  to={`/curriculum/exercises/${encodeURIComponent(ex.id)}`}
                  title={ex.title || label}
                  className="group inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#DCD7EC] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#2B224C] transition-colors hover:border-[#4D3C82] hover:bg-[#4D3C82] hover:text-white"
                >
                  <span className="tabular-nums">{label}</span>
                  {ex.is_ministerial ? (
                    <span className="rounded bg-[#FDF1DE] px-1 py-0.5 text-[9px] font-bold text-[#5C3408] group-hover:bg-[#F0B775] group-hover:text-[#3A2005]">
                      وزاري
                    </span>
                  ) : null}
                  {ex.has_verified_solution ? (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-[#1F7A4D] group-hover:text-[#C5F3DA]"
                      aria-label="حل موثّق"
                    />
                  ) : null}
                </Link>
              );
            })}
          </div>
        ) : ps.exercise_count > 0 ? (
          <p className="text-xs text-[#6B6682]">
            تمارين هذه المجموعة قيد الفهرسة للعرض المباشر.
          </p>
        ) : (
          <p className="text-xs text-[#807A99]">سيتم إضافة التمارين المحلولة لهذه المجموعة قريباً.</p>
        )}
      </div>
    );
  };

  const renderUnitNode = (node: TextbookUnitTreeNode, depth = 0): React.ReactNode => {
    const matchesSelfOrDescendant = unitMatchesQuery(node, normalizedQuery);
    if (!matchesSelfOrDescendant) return null;

    const isExpanded = normalizedQuery.length > 0 || expandedIds.has(node.id);
    const pageRange = formatPageRange(node.page_start, node.page_end);
    const enrichment = isEnrichmentUnit(node);
    const visibleChildren = normalizedQuery
      ? node.children.filter((c) => unitMatchesQuery(c, normalizedQuery))
      : node.children;
    const directSelfMatches =
      !normalizedQuery ||
      `${node.unit_code || ''} ${node.title} ${node.summary || ''} ${pageRange || ''}`
        .toLowerCase()
        .includes(normalizedQuery);
    const visibleProblemSets =
      normalizedQuery && !directSelfMatches
        ? node.problem_sets.filter((ps) => psMatchesQuery(ps, normalizedQuery))
        : node.problem_sets;

    const hasExpandableContent = node.children.length > 0 || node.problem_sets.length > 0;

    if (depth === 0) {
      return (
        <section
          key={node.id}
          className="overflow-hidden rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] shadow-[0_2px_10px_-4px_rgba(77,60,130,0.04)]"
        >
          <button
            type="button"
            onClick={() => hasExpandableContent && toggleUnit(node.id)}
            aria-expanded={isExpanded}
            className="flex w-full items-center justify-between gap-3 px-5 py-4 text-right transition-colors hover:bg-[#FAF9FE]"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {node.unit_code ? (
                  <span
                    dir="ltr"
                    className="inline-flex items-center rounded-md bg-[#F0EDF8] px-2 py-0.5 font-jakarta text-xs font-bold text-[#4D3C82] tabular-nums"
                  >
                    {node.unit_code}
                  </span>
                ) : null}
                <h2 className="font-cairo text-base font-bold text-[#231B42] sm:text-lg">
                  {node.title}
                </h2>
                {enrichment ? (
                  <span className="rounded-md border border-[#E7DEC9] bg-[#FDF9F0] px-2 py-0.5 text-[11px] font-medium text-[#6B4E1B]">
                    للاطلاع فقط
                  </span>
                ) : null}
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#6B6682] tabular-nums">
                {pageRange ? <span>{pageRange}</span> : null}
                {node.children.length > 0 ? <span>{node.children.length} دروس</span> : null}
                {node.exercise_count > 0 ? <span>{node.exercise_count} تمرين محلول</span> : null}
              </div>
            </div>

            {hasExpandableContent ? (
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-[#6B6682] transition-transform duration-200 ${
                  isExpanded ? 'rotate-180 text-[#4D3C82]' : ''
                }`}
              />
            ) : null}
          </button>

          {isExpanded && hasExpandableContent ? (
            <div className="space-y-3 border-t border-[#F0EEF7] bg-[#FFFFFF] px-4 py-4 sm:px-5">
              {node.summary ? (
                <p className="text-sm leading-relaxed text-[#5E5875]">{node.summary}</p>
              ) : null}
              {visibleProblemSets.map((ps) => renderProblemSet(ps))}
              {visibleChildren.length > 0 ? (
                <div className="space-y-2.5">
                  {visibleChildren.map((child) => renderUnitNode(child, depth + 1))}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      );
    }

    // Nested Lesson / Section Node (depth >= 1)
    return (
      <div
        key={node.id}
        className="overflow-hidden rounded-xl border border-[#E5E3F0] bg-[#FFFFFF]"
      >
        <button
          type="button"
          onClick={() => hasExpandableContent && toggleUnit(node.id)}
          aria-expanded={isExpanded}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-right transition-colors hover:bg-[#FAF9FE]"
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {node.unit_code ? (
              <span
                dir="ltr"
                className="shrink-0 font-jakarta text-xs font-bold text-[#6E63A8] tabular-nums"
              >
                [{node.unit_code}]
              </span>
            ) : null}
            <h3 className="text-sm font-semibold text-[#2B224C]">{node.title}</h3>
            {enrichment ? (
              <span className="rounded-md border border-[#E7DEC9] bg-[#FDF9F0] px-2 py-0.5 text-[10px] font-semibold text-[#6B4E1B]">
                للاطلاع فقط
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-3 text-xs text-[#6B6682] tabular-nums">
            {pageRange ? <span className="hidden sm:inline">{pageRange}</span> : null}
            {node.exercise_count > 0 ? (
              <span className="rounded-md bg-[#F4F2FA] px-2 py-0.5 font-medium text-[#4D3C82]">
                {node.exercise_count}
              </span>
            ) : null}
            {hasExpandableContent ? (
              <ChevronDown
                className={`h-4 w-4 text-[#7A7491] transition-transform duration-200 ${
                  isExpanded ? 'rotate-180 text-[#4D3C82]' : ''
                }`}
              />
            ) : null}
          </div>
        </button>

        {isExpanded && hasExpandableContent ? (
          <div className="space-y-3 border-t border-[#F0EEF7] px-4 py-3.5">
            {node.summary ? (
              <p className="text-xs leading-relaxed text-[#5E5875]">{node.summary}</p>
            ) : null}
            {visibleProblemSets.map((ps) => renderProblemSet(ps))}
            {visibleChildren.length > 0 ? (
              <div className="space-y-2 pr-3">
                {visibleChildren.map((child) => renderUnitNode(child, depth + 1))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <TextbookPortalLayout
      activeTextbookId={textbookId}
      pageTitle={data?.textbook.title || 'تفاصيل الكتاب'}
    >
      {/* Top Breadcrumb Back Link */}
      <nav aria-label="مسار التنقل" className="mb-5 flex flex-wrap items-center gap-1.5 text-xs text-[#6B6682]">
        <Link to="/library" className="font-medium hover:text-[#4D3C82] hover:underline">
          المكتبة
        </Link>
        {data?.stage ? (
          <>
            <ChevronLeft className="h-3.5 w-3.5 text-[#A29BB8]" />
            <span>{data.stage.name}</span>
          </>
        ) : null}
        {data?.grade ? (
          <>
            <ChevronLeft className="h-3.5 w-3.5 text-[#A29BB8]" />
            <span>{data.grade.name}</span>
          </>
        ) : null}
        {data?.subject ? (
          <>
            <ChevronLeft className="h-3.5 w-3.5 text-[#A29BB8]" />
            <span className="font-medium text-[#2B224C]">{data.subject.title}</span>
          </>
        ) : null}
      </nav>

      {loading ? (
        <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF]">
          <Loader2 className="h-7 w-7 animate-spin text-[#4D3C82]" />
          <p className="text-sm font-medium text-[#5E5875]">جاري تحميل فهرس الكتاب والتمارين...</p>
        </div>
      ) : error || !data ? (
        <div className="rounded-2xl border border-[#E8D2CE] bg-[#FFFFFF] p-8 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#FDF2F0] text-[#9A3C2E]">
            <AlertCircle className="h-5 w-5" />
          </div>
          <h1 className="font-cairo text-lg font-bold text-[#231B42]">تعذر فتح هذا الكتاب</h1>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#5E5875]">
            {error || 'الكتاب المطلوب غير متوفر حالياً.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => loadTextbook()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3E306B]"
            >
              <RefreshCw className="h-4 w-4" />
              <span>إعادة المحاولة</span>
            </button>
            <Link
              to="/library"
              className="inline-flex items-center gap-2 rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] px-4 py-2 text-sm font-semibold text-[#4D3C82] hover:bg-[#F8F7FC]"
            >
              العودة إلى المكتبة
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Book Hero Header */}
          <header className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-5 shadow-[0_2px_14px_-4px_rgba(77,60,130,0.06)] sm:p-7">
            <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
              <div className="self-center sm:self-start">
                <TextbookCoverArt
                  title={data.textbook.title}
                  subjectTitle={data.subject?.title}
                  editionYear={data.textbook.edition_year}
                  coverUrl={data.textbook.cover_url}
                  domainProfile={data.subject?.domain_profile}
                  size="lg"
                />
              </div>

              <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
                <div>
                  <div className="mb-2 flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#CFE7DA] bg-[#EFF8F3] px-2.5 py-1 text-xs font-semibold text-[#1C5D3B]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>حلول موثّقة</span>
                    </span>
                    {data.textbook.edition_year ? (
                      <span className="text-xs font-medium text-[#6B6682] tabular-nums">
                        طبعة {data.textbook.edition_year}
                      </span>
                    ) : null}
                    {data.textbook.edition_label ? (
                      <span className="text-xs font-medium text-[#6B6682]">
                        {data.textbook.edition_label}
                      </span>
                    ) : null}
                  </div>

                  <h1 className="font-cairo text-2xl font-bold leading-tight text-[#231B42] sm:text-[28px]">
                    {data.textbook.title}
                  </h1>

                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[#5E5875]">
                    {data.textbook.authors ? (
                      <span>المؤلفون: {data.textbook.authors}</span>
                    ) : null}
                    {data.textbook.page_count ? (
                      <span className="tabular-nums">{data.textbook.page_count} صفحة</span>
                    ) : null}
                  </div>

                  {/* Clean Metadata Counters */}
                  <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#F0EEF7] pt-3.5 text-sm tabular-nums">
                    <div>
                      <span className="font-cairo font-bold text-[#231B42]">{data.units.length}</span>{' '}
                      <span className="text-[#6B6682]">فصول</span>
                    </div>
                    <div>
                      <span className="font-cairo font-bold text-[#231B42]">
                        {data.totals.problem_sets}
                      </span>{' '}
                      <span className="text-[#6B6682]">مجموعات تمارين</span>
                    </div>
                    <div>
                      <span className="font-cairo font-bold text-[#231B42]">
                        {data.totals.exercises}
                      </span>{' '}
                      <span className="text-[#6B6682]">تمرين</span>
                    </div>
                    {typeof data.totals.verified_solutions === 'number' ? (
                      <div>
                        <span className="font-cairo font-bold text-[#1C5D3B]">
                          {data.totals.verified_solutions}
                        </span>{' '}
                        <span className="text-[#6B6682]">حل موثّق</span>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    to={`/studio/${encodeURIComponent(data.textbook.id)}`}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3E306B]"
                  >
                    <Sparkles className="h-4 w-4 text-[#F0B775]" />
                    <span>فتح الكتاب في استوديو مِعيار (NotebookLM)</span>
                  </Link>

                  <button
                    type="button"
                    onClick={handleToggleSave}
                    className={`inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors ${
                      saved
                        ? 'border-[#C9C0E4] bg-[#F0EDF8] text-[#4D3C82]'
                        : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#2B224C] hover:border-[#C9C0E4] hover:bg-[#FAF9FE]'
                    }`}
                  >
                    <Bookmark className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
                    <span>{saved ? 'محفوظ في مكتبتي' : 'حفظ في مكتبتي'}</span>
                  </button>
                </div>
              </div>
            </div>
          </header>

          {/* Quizlet-Grade Interactive Chapter Study Suite */}
          {data.units.length > 0 && activeStudyChapterId && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#4D3C82]">
                  اختر الفصل للدراسة التفاعلية (بطاقات • تعلّم • اختبار • مطابقة):
                </label>
                <select
                  value={activeStudyChapterId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setActiveStudyChapterId(nextId);
                    const nextParams = new URLSearchParams(searchParams);
                    nextParams.set('chapter', nextId);
                    setSearchParams(nextParams, { replace: true });
                  }}
                  className="h-9 rounded-xl border border-[#D8D2EB] bg-white px-3 text-xs font-semibold text-[#2B224C] focus:outline-none focus:ring-2 focus:ring-[#8B85C9]"
                >
                  {data.units.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.unit_code ? `[${ch.unit_code}] ` : ''}
                      {ch.title}
                    </option>
                  ))}
                </select>
              </div>
              <QuizletStudySuite
                chapterId={activeStudyChapterId}
                chapterTitle={data.units.find((u) => u.id === activeStudyChapterId)?.title}
                textbookId={textbookId}
              />
            </div>
          )}

          {/* In-Book Search & Accordion Controls */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#807A99]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث برقم الصفحة، اسم الدرس، أو رقم التمرين..."
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] py-2.5 pl-10 pr-10 text-sm text-[#1F1B30] placeholder:text-[#86809E] focus:border-[#8B85C9] focus:outline-none focus:ring-2 focus:ring-[#8B85C9]/20"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute left-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#7A7491] hover:bg-[#F0EDF8] hover:text-[#4D3C82]"
                  aria-label="مسح البحث"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            {allUnitIds.length > 0 ? (
              <div className="flex shrink-0 items-center gap-2 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={expandAll}
                  className="rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#4D3C82] hover:bg-[#FAF9FE]"
                >
                  فتح الكل
                </button>
                <button
                  type="button"
                  onClick={collapseAll}
                  className="rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#5E5875] hover:bg-[#FAF9FE]"
                >
                  طي الكل
                </button>
              </div>
            ) : null}
          </div>

          {/* Interactive Accordion TOC */}
          {filteredRoots.length === 0 ? (
            <div className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] px-6 py-12 text-center">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#F0EDF8] text-[#4D3C82]">
                <BookOpen className="h-5 w-5" />
              </div>
              <h2 className="font-cairo text-base font-bold text-[#231B42]">
                {normalizedQuery ? 'لا توجد نتائج مطابقة داخل هذا الكتاب' : 'فهرس الكتاب قيد الإعداد'}
              </h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-[#5E5875]">
                {normalizedQuery
                  ? 'جرّب البحث بكلمة أخرى أو برقم صفحة أو رقم تمرين مختلف.'
                  : 'لم تتم إضافة فصول أو دروس لهذا الكتاب بعد.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredRoots.map((chapter) => renderUnitNode(chapter, 0))}
            </div>
          )}
        </div>
      )}
    </TextbookPortalLayout>
  );
}
