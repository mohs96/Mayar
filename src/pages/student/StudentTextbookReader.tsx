import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { 
  ArrowRight, 
  BookOpen, 
  Bot, 
  Bookmark, 
  Highlighter, 
  FileText, 
  Sparkles, 
  Loader2, 
  ListOrdered,
  ChevronLeft,
  ChevronRight,
  Layers,
  CheckCircle,
  Clock,
  Printer,
  X,
  LineChart,
  BarChart3
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import { SmartPdfViewer } from '../../components/textbook/SmartPdfViewer';
import { TextbookAiDrawer } from '../../components/textbook/TextbookAiDrawer';
import { TextbookEquationAnalyzerModal } from '../../components/textbook/TextbookEquationAnalyzerModal';
import { textbookService } from '../../services/textbookService';
import { 
  Textbook, 
  TextbookHighlight, 
  TextbookNote, 
  TextbookBookmark, 
  StudentTextbookProgress,
  Chapter
} from '../../types';
import { useAuthStore } from '../../store/authStore';
import { curriculumService } from '../../services/curriculumService';
import { formatSafeDate } from '../../lib/dateUtils';
import { useTranslation, getLocalizedField } from '../../i18n';

export function StudentTextbookReader() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const dateLocale = isEn ? 'en-US' : 'ar-IQ';

  const [textbook, setTextbook] = useState<Textbook | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [actualTotalPages, setActualTotalPages] = useState<number>(0);
  const [initialPage, setInitialPage] = useState<number>(1);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [currentPrintedPage, setCurrentPrintedPage] = useState<number>(1);
  const [currentPageText, setCurrentPageText] = useState<string>('');

  // Student Annotations
  const [highlights, setHighlights] = useState<TextbookHighlight[]>([]);
  const [notes, setNotes] = useState<TextbookNote[]>([]);
  const [bookmarks, setBookmarks] = useState<TextbookBookmark[]>([]);
  const [progress, setProgress] = useState<StudentTextbookProgress | null>(null);

  // UI state
  const [isLoading, setIsLoading] = useState(true);
  const [isAiDrawerOpen, setIsAiDrawerOpen] = useState(false);
  const [isEquationModalOpen, setIsEquationModalOpen] = useState(false);
  const [equationSnapshotDataUrl, setEquationSnapshotDataUrl] = useState<string | null>(null);
  const [equationSelectedText, setEquationSelectedText] = useState<string>('');
  const [activeSidePanel, setActiveSidePanel] = useState<'none' | 'notes' | 'bookmarks' | 'toc'>('none');

  // Multi-chapter PDF selection state
  const [activeChapterSourceId, setActiveChapterSourceId] = useState<string>('');

  // Debounced progress saving ref
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (id) {
      loadTextbookData(id);
    }
  }, [id, user?.uid]);

  async function loadTextbookData(bookId: string) {
    setIsLoading(true);
    try {
      const [tb, chs] = await Promise.all([
        textbookService.getTextbook(bookId),
        curriculumService.getChapters()
      ]);

      const resolvedBook = tb || (await textbookService.getTextbooks())[0] || null;
      setTextbook(resolvedBook);
      if (resolvedBook?.chapterSources && resolvedBook.chapterSources.length > 0) {
        const sorted = [...resolvedBook.chapterSources].sort((a, b) => a.chapterOrder - b.chapterOrder);
        const firstWithUrl = sorted.find((s) => Boolean(s.pdfUrl)) || sorted[0];
        if (firstWithUrl) setActiveChapterSourceId(firstWithUrl.id);
      } else {
        setActiveChapterSourceId('');
      }

      setChapters(chs);

      // Load student progress and annotations if authenticated
      if (user?.uid) {
        const [studentProg, studentHl, studentNt, studentBm] = await Promise.all([
          textbookService.getStudentProgress(user.uid, bookId),
          textbookService.getStudentHighlights(user.uid, bookId),
          textbookService.getStudentNotes(user.uid, bookId),
          textbookService.getStudentBookmarks(user.uid, bookId)
        ]);

        setProgress(studentProg);
        setHighlights(studentHl);
        setNotes(studentNt);
        setBookmarks(studentBm);

        // Determine starting page: query param > saved progress > 1
        const paramPage = searchParams.get('page');
        if (paramPage && !isNaN(Number(paramPage))) {
          const p = Number(paramPage);
          setInitialPage(p);
          setCurrentPage(p);
        } else if (studentProg?.lastReadPage) {
          setInitialPage(studentProg.lastReadPage);
          setCurrentPage(studentProg.lastReadPage);
        }
      }
    } catch (err) {
      console.error('Error loading textbook reader data:', err);
    } finally {
      setIsLoading(false);
    }
  }

  // Handle page changes & sync reading progress with Firestore
  const handlePageChange = useCallback((page: number, printedPageNumber?: number) => {
    setCurrentPage(page);
    if (printedPageNumber !== undefined) {
      setCurrentPrintedPage(printedPageNumber);
    }

    if (!user?.uid || !textbook?.id) return;

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    saveTimeoutRef.current = setTimeout(async () => {
      try {
        await textbookService.saveReadingProgress({
          studentId: user.uid,
          textbookId: textbook.id,
          currentPage: page,
          printedPageNumber: printedPageNumber || page,
          totalPages: actualTotalPages || textbook.totalPages || 1,
          additionalTimeSeconds: 15
        });
      } catch (err) {
        console.warn('Progress sync notice:', err);
      }
    }, 1200);
  }, [user?.uid, textbook?.id, textbook?.totalPages, actualTotalPages]);

  // Handle Highlight creation
  const handleAddHighlight = async (hl: Omit<TextbookHighlight, 'id' | 'createdAt'>) => {
    if (!user?.uid || !textbook?.id) return;
    try {
      const newId = await textbookService.addHighlight({
        ...hl,
        studentId: user.uid,
        textbookId: textbook.id
      });
      setHighlights(prev => [
        ...prev, 
        { ...hl, id: newId, studentId: user.uid, textbookId: textbook.id, createdAt: new Date().toISOString() }
      ]);
    } catch (err) {
      console.error('Error adding highlight:', err);
    }
  };

  // Handle Note creation
  const handleAddNote = async (nt: Omit<TextbookNote, 'id' | 'createdAt' | 'updatedAt'>) => {
    if (!user?.uid || !textbook?.id) return;
    try {
      const now = new Date().toISOString();
      const newId = await textbookService.addNote({
        ...nt,
        studentId: user.uid,
        textbookId: textbook.id
      });
      setNotes(prev => [
        { ...nt, id: newId, studentId: user.uid, textbookId: textbook.id, createdAt: now, updatedAt: now },
        ...prev
      ]);
    } catch (err) {
      console.error('Error adding note:', err);
    }
  };

  // Handle Bookmark toggle
  const handleToggleBookmark = async (page: number) => {
    if (!user?.uid || !textbook?.id) return;
    const existing = bookmarks.find(b => b.pageNumber === page);
    try {
      if (existing) {
        await textbookService.deleteBookmark(existing.id);
        setBookmarks(prev => prev.filter(b => b.id !== existing.id));
      } else {
        const offset = textbook.pdfPageOffset || 0;
        const printed = page + offset;
        const newId = await textbookService.addBookmark({
          studentId: user.uid,
          textbookId: textbook.id,
          pageNumber: page,
          printedPageNumber: printed > 0 ? printed : page,
          title: isEn
            ? `Page ${page}${printed > 0 ? ` (printed: ${printed})` : ''}`
            : `صفحة ${page} (${printed > 0 ? `مطبوعة: ${printed}` : ''})`
        });
        setBookmarks(prev => [
          ...prev, 
          { 
            id: newId, 
            studentId: user.uid, 
            textbookId: textbook.id, 
            pageNumber: page, 
            printedPageNumber: printed,
            title: isEn ? `Page ${page}` : `صفحة ${page}`,
            createdAt: new Date().toISOString() 
          }
        ]);
      }
    } catch (err) {
      console.error('Error toggling bookmark:', err);
    }
  };

  // AI Assistant trigger from PDF Viewer
  const handleOpenAiAssistant = (pageNum: number, text?: string) => {
    setCurrentPage(pageNum);
    if (text) setCurrentPageText(text);
    setIsAiDrawerOpen(true);
  };

  // AI Equation Analyzer & Plotter trigger from PDF Viewer or header
  const handleOpenEquationAnalyzer = (
    pageNum: number,
    text?: string,
    snapshotDataUrl?: string,
    selectedTxt?: string
  ) => {
    setCurrentPage(pageNum);
    if (text) setCurrentPageText(text);
    setEquationSnapshotDataUrl(snapshotDataUrl || null);
    setEquationSelectedText(selectedTxt || '');
    setIsEquationModalOpen(true);
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] space-y-4 font-cairo">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
        <p className="text-base font-bold text-slate-700">
          {isEn ? 'Opening interactive textbook...' : 'جاري فتح الكتاب المنهجي التفاعلي...'}
        </p>
        <p className="text-xs text-slate-400">
          {isEn ? 'Loading viewer engine and synced annotations' : 'تحميل محرك المعالجة والملاحظات المتزامنة'}
        </p>
      </div>
    );
  }

  if (!textbook) {
    return (
      <div className="p-8 text-center space-y-4 font-cairo">
        <BookOpen className="w-12 h-12 text-slate-300 mx-auto" />
        <h2 className="text-lg font-bold text-slate-800">
          {isEn ? 'Requested textbook is unavailable' : 'الكتاب المطلوب غير متوفر'}
        </h2>
        <Button onClick={() => navigate('/student/textbooks')} className="bg-blue-600 text-white">
          {isEn ? 'Back to Library' : 'العودة لمكتبة الكتب'}
        </Button>
      </div>
    );
  }

  const sortedChapterSources = Array.isArray(textbook.chapterSources)
    ? [...textbook.chapterSources].sort((a, b) => a.chapterOrder - b.chapterOrder)
    : [];
  const activeChapterSource = sortedChapterSources.find((s) => s.id === activeChapterSourceId) || sortedChapterSources[0];
  const pdfUrl = activeChapterSource?.pdfUrl || textbook.pdfUrl || '';
  const effectiveOffset = activeChapterSource ? (activeChapterSource.pdfPageOffset || 0) : (textbook.pdfPageOffset || 0);

  return (
    <div className="space-y-4 font-cairo pb-8 animate-fade-in min-w-0 max-w-full">
      {/* Top Navigation & Status Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-xs flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/student/textbooks')}
            className="flex items-center gap-1.5 text-xs min-h-[40px] text-slate-600 hover:text-slate-900 border-slate-200 shrink-0"
          >
            <ArrowRight className="w-4 h-4 ltr:rotate-180" />
            <span>{isEn ? 'Library' : 'المكتبة'}</span>
          </Button>

          <div className="h-6 w-px bg-slate-200 hidden sm:block shrink-0" />

          <div className="min-w-0 flex-1">
            <h1 className="text-sm sm:text-base font-black text-slate-900 line-clamp-1 break-words">{textbook.title}</h1>
            <p className="text-[11px] text-slate-500 truncate">{textbook.edition || (isEn ? 'Approved Edition' : 'طبعة معتمدة')} • {textbook.grade}</p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Table of contents toggle */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setActiveSidePanel(activeSidePanel === 'toc' ? 'none' : 'toc')}
            className={cn(
              "text-xs min-h-[40px] flex items-center gap-1.5 border-slate-200",
              activeSidePanel === 'toc' && "bg-blue-50 border-blue-300 text-blue-700"
            )}
          >
            <ListOrdered className="w-3.5 h-3.5 text-blue-600" />
            <span className="hidden sm:inline">{isEn ? 'Contents' : 'الفهرس'}</span>
          </Button>

          {/* Bookmarks Toggle */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setActiveSidePanel(activeSidePanel === 'bookmarks' ? 'none' : 'bookmarks')}
            className={cn(
              "text-xs min-h-[40px] flex items-center gap-1.5 border-slate-200",
              activeSidePanel === 'bookmarks' && "bg-amber-50 border-amber-300 text-amber-700"
            )}
          >
            <Bookmark className="w-3.5 h-3.5 text-amber-600" />
            <span className="hidden sm:inline">{isEn ? 'Bookmarks' : 'العلامات'}</span>
            {bookmarks.length > 0 && (
              <span className="px-1.5 py-0.2 bg-amber-100 text-amber-800 rounded-full text-[10px] font-bold">
                {bookmarks.length}
              </span>
            )}
          </Button>

          {/* Notes Toggle */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setActiveSidePanel(activeSidePanel === 'notes' ? 'none' : 'notes')}
            className={cn(
              "text-xs min-h-[40px] flex items-center gap-1.5 border-slate-200",
              activeSidePanel === 'notes' && "bg-indigo-50 border-indigo-300 text-indigo-700"
            )}
          >
            <FileText className="w-3.5 h-3.5 text-indigo-600" />
            <span className="hidden sm:inline">{isEn ? 'My Notes' : 'ملاحظاتي'}</span>
            {notes.length > 0 && (
              <span className="px-1.5 py-0.2 bg-indigo-100 text-indigo-800 rounded-full text-[10px] font-bold">
                {notes.length}
              </span>
            )}
          </Button>

          {/* Equation Analyzer & Graph Plotter Button */}
          <Button
            onClick={() => handleOpenEquationAnalyzer(currentPage, currentPageText)}
            className="min-h-[40px] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-1.5 rounded-xl shadow-xs flex items-center gap-1.5"
          >
            <LineChart className="w-4 h-4 text-emerald-100" />
            <span>{isEn ? 'Analyze & Plot Equations' : 'تحليل ورسم المعادلات'}</span>
          </Button>

          {/* AI Tutor Button */}
          <Button
            onClick={() => setIsAiDrawerOpen(true)}
            className="min-h-[40px] bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold px-3 py-1.5 rounded-xl shadow-xs flex items-center gap-1.5"
          >
            <Bot className="w-4 h-4 text-blue-200" />
            <span>{isEn ? 'Ask AI Helper' : 'اسأل المساعد الذكي'}</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/student/charts-studio')}
            className="min-h-[40px] text-xs flex items-center gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
            <span className="hidden md:inline">{isEn ? 'Charts Studio' : 'استوديو الرسوم'}</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(`/student/ai-tutor?textbookId=${textbook.id}&page=${currentPage}`)}
            className="min-h-[40px] text-xs flex items-center gap-1.5 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
            <span className="hidden md:inline">{isEn ? 'AI Tutor Studio' : 'استوديو المدرس الذكي'}</span>
          </Button>
        </div>
      </div>

      {/* Multi-Chapter PDF Selector when book has independent chapter PDFs */}
      {sortedChapterSources.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs w-full max-w-full min-w-0 overflow-x-auto no-scrollbar flex items-center gap-2">
          <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5 me-1 whitespace-nowrap shrink-0">
            <Layers className="w-4 h-4 text-indigo-600" />
            {isEn ? `Chapter PDFs (${sortedChapterSources.length}):` : `ملفات الفصول (${sortedChapterSources.length}):`}
          </span>
          {sortedChapterSources.map((src) => (
            <button
              key={src.id}
              type="button"
              onClick={() => {
                setActiveChapterSourceId(src.id);
                setInitialPage(1);
                setCurrentPage(1);
              }}
              className={cn(
                'min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold border transition-all whitespace-nowrap shrink-0',
                activeChapterSource?.id === src.id
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              )}
            >
              {src.chapterOrder}. {src.chapterTitle}
            </button>
          ))}
        </div>
      )}

      {/* Main Reader View + Side Panel if active */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start min-w-0">
        {/* PDF Viewer Container */}
        <div className={cn("min-w-0 w-full transition-all duration-300", activeSidePanel !== 'none' ? "lg:col-span-3" : "lg:col-span-4")}>
          {pdfUrl ? (
            <SmartPdfViewer
              url={pdfUrl}
              textbook={textbook}
              initialPage={initialPage}
              pageOffsetOverride={effectiveOffset}
              chapterLabel={activeChapterSource?.chapterTitle}
              studentId={user?.uid}
              onPageChange={handlePageChange}
              highlights={highlights}
              notes={notes}
              bookmarks={bookmarks}
              onAddHighlight={handleAddHighlight}
              onAddNote={handleAddNote}
              onToggleBookmark={handleToggleBookmark}
              onOpenAiAssistant={handleOpenAiAssistant}
              onOpenEquationAnalyzer={handleOpenEquationAnalyzer}
              onDocumentLoaded={(num) => setActualTotalPages(num)}
              allowPrint={true}
            />
          ) : (
            <div className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-12 text-center space-y-3 shadow-xs">
              <BookOpen className="w-12 h-12 text-slate-300 mx-auto" />
              <h2 className="text-lg font-bold text-slate-800">
                {isEn ? 'No PDF attached to this book or chapter yet' : 'لم يتم إرفاق ملف PDF لهذا الكتاب أو الفصل بعد'}
              </h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {isEn
                  ? 'Please contact the platform administration or choose another chapter if the book is split into separate chapter files.'
                  : 'يرجى التواصل مع إدارة المنصة أو اختيار فصل آخر إذا كان الكتاب مقسماً إلى ملفات فصول مستقلة.'}
              </p>
            </div>
          )}
        </div>

        {/* Side Panel for Notes / Bookmarks / TOC */}
        {activeSidePanel !== 'none' && (
          <div className="lg:col-span-1 bg-white rounded-3xl border border-slate-200 p-3.5 sm:p-4 shadow-sm space-y-4 max-h-[65vh] lg:max-h-[820px] overflow-y-auto min-w-0">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                {activeSidePanel === 'toc' && <ListOrdered className="w-4 h-4 text-blue-600" />}
                {activeSidePanel === 'bookmarks' && <Bookmark className="w-4 h-4 text-amber-600" />}
                {activeSidePanel === 'notes' && <FileText className="w-4 h-4 text-indigo-600" />}
                
                {activeSidePanel === 'toc' && (isEn ? 'Book Chapters' : 'فهرس فصول الكتاب')}
                {activeSidePanel === 'bookmarks' && (isEn ? 'Saved Bookmarks' : 'العلامات المرجعية المحفوظة')}
                {activeSidePanel === 'notes' && (isEn ? 'My Notes & Summaries' : 'ملاحظاتي وتلخيصاتي')}
              </h3>
              <button 
                onClick={() => setActiveSidePanel('none')}
                aria-label={isEn ? 'Close side panel' : 'إغلاق اللوحة الجانبية'}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Table of Contents View */}
            {activeSidePanel === 'toc' && (
              <div className="space-y-2">
                {chapters.length === 0 ? (
                  <p className="text-xs text-slate-400 p-3 text-center">
                    {isEn ? 'No chapters listed' : 'لا توجد فصول مدرجة'}
                  </p>
                ) : (
                  chapters.map((ch, idx) => (
                    <div 
                      key={ch.id}
                      className="p-3 rounded-2xl border border-slate-100 hover:border-blue-200 hover:bg-blue-50/50 transition-all cursor-pointer text-xs"
                      onClick={() => {
                        // navigate or jump to chapter starting page if available
                        const estPage = (idx * 20) + 1;
                        handlePageChange(estPage);
                      }}
                    >
                      <div className="font-bold text-slate-800">{getLocalizedField(ch.title, ch.titleEn, language)}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {getLocalizedField(ch.description, ch.descriptionEn, language) || (isEn ? 'Approved chapter' : 'فصل معتمد')}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Bookmarks List View */}
            {activeSidePanel === 'bookmarks' && (
              <div className="space-y-2">
                {bookmarks.length === 0 ? (
                  <div className="text-center p-6 text-slate-400">
                    <Bookmark className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs">{isEn ? 'No bookmarks added yet.' : 'لم تضف أي علامة مرجعية بعد.'}</p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {isEn
                        ? 'Click the bookmark icon while reading to save a page.'
                        : 'اضغط على أيقونة الإشارة المرجعية أثناء القراءة لحفظ الصفحة.'}
                    </p>
                  </div>
                ) : (
                  bookmarks.map((bm) => (
                    <div
                      key={bm.id}
                      onClick={() => handlePageChange(bm.pageNumber, bm.printedPageNumber)}
                      className="p-3 rounded-2xl border border-amber-200 bg-amber-50/50 hover:bg-amber-100/60 transition-all cursor-pointer flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Bookmark className="w-4 h-4 text-amber-600 fill-amber-500" />
                        <div>
                          <div className="font-bold text-amber-950">{isEn ? `Page ${bm.pageNumber}` : `صفحة ${bm.pageNumber}`}</div>
                          {bm.printedPageNumber && (
                            <div className="text-[10px] text-amber-700">
                              {isEn ? `Printed: ${bm.printedPageNumber}` : `مطبوعة: ${bm.printedPageNumber}`}
                            </div>
                          )}
                        </div>
                      </div>
                      <ChevronLeft className="w-4 h-4 text-amber-600 ltr:rotate-180" />
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Notes List View */}
            {activeSidePanel === 'notes' && (
              <div className="space-y-2.5">
                {notes.length === 0 ? (
                  <div className="text-center p-6 text-slate-400">
                    <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs">{isEn ? 'No notes saved yet.' : 'لا توجد ملاحظات مسجلة.'}</p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {isEn
                        ? 'Highlight any text and click "Add Note" to jot down your thoughts.'
                        : 'ظلل أي نص واضغط "إضافة ملاحظة" لتدوين أفكارك.'}
                    </p>
                  </div>
                ) : (
                  notes.map((n) => (
                    <div
                      key={n.id}
                      className="p-3 rounded-2xl border border-indigo-100 bg-indigo-50/40 hover:bg-indigo-50 transition-all text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-indigo-900 text-[11px]">
                          {isEn ? `Page ${n.pageNumber}` : `صفحة ${n.pageNumber}`}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {formatSafeDate(n.createdAt, dateLocale, '—')}
                        </span>
                      </div>
                      <p className="text-slate-700 leading-relaxed font-sans">{n.content}</p>
                      <button
                        onClick={() => handlePageChange(n.pageNumber, n.printedPageNumber)}
                        className="text-[10px] text-blue-600 font-bold hover:underline flex items-center gap-1"
                      >
                        {isEn ? 'Jump to page' : 'الانتقال إلى الصفحة'}
                        <ChevronLeft className="w-3 h-3 ltr:rotate-180" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* AI Assistant Drawer */}
      <TextbookAiDrawer
        isOpen={isAiDrawerOpen}
        onClose={() => setIsAiDrawerOpen(false)}
        textbookId={textbook.id}
        editionId={textbook.editionId}
        textbookTitle={textbook.title}
        pageNumber={currentPage}
        printedPageNumber={currentPrintedPage}
        pageText={currentPageText}
        chapterTitle={activeChapterSource?.chapterTitle}
        studentId={user?.uid}
      />

      {/* AI Complex Equation Analyzer & Plotter Modal */}
      <TextbookEquationAnalyzerModal
        isOpen={isEquationModalOpen}
        onClose={() => setIsEquationModalOpen(false)}
        textbookTitle={textbook.title}
        chapterTitle={activeChapterSource?.chapterTitle}
        pageNumber={currentPage}
        printedPageNumber={currentPrintedPage}
        pageText={currentPageText}
        selectedText={equationSelectedText}
        capturePageSnapshot={() => equationSnapshotDataUrl}
      />
    </div>
  );
}
