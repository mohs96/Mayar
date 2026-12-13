import React, { useEffect, useRef, useState, useCallback } from 'react';
import { pdfjsLib, PDFJS_CMAP_URL } from '../../lib/pdfjsSetup';
import { 
  ChevronRight, 
  ChevronLeft, 
  ZoomIn, 
  ZoomOut, 
  RotateCw, 
  Maximize, 
  Minimize, 
  Search, 
  Bookmark, 
  Highlighter, 
  MessageSquare, 
  Bot, 
  BookOpen, 
  Loader2, 
  Download, 
  Printer, 
  HelpCircle,
  FileText,
  Sparkles,
  Check,
  X,
  AlertCircle,
  LineChart
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { Textbook, TextbookHighlight, TextbookNote, TextbookBookmark } from '../../types';
import { auth } from '../../firebase/config';

interface SmartPdfViewerProps {
  url: string;
  textbook: Textbook;
  initialPage?: number;
  pageOffsetOverride?: number;
  chapterLabel?: string;
  studentId?: string;
  onPageChange?: (page: number, printedPageNumber?: number) => void;
  highlights?: TextbookHighlight[];
  notes?: TextbookNote[];
  bookmarks?: TextbookBookmark[];
  onAddHighlight?: (highlight: Omit<TextbookHighlight, 'id' | 'createdAt'>) => Promise<void>;
  onAddNote?: (note: Omit<TextbookNote, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onToggleBookmark?: (page: number) => Promise<void>;
  onOpenAiAssistant?: (pageNumber: number, pageText?: string) => void;
  onOpenEquationAnalyzer?: (
    pageNumber: number,
    pageText?: string,
    snapshotDataUrl?: string,
    selectedText?: string
  ) => void;
  onDocumentLoaded?: (numPages: number) => void;
  allowPrint?: boolean;
}

export function SmartPdfViewer({
  url,
  textbook,
  initialPage = 1,
  pageOffsetOverride,
  chapterLabel,
  studentId,
  onPageChange,
  highlights = [],
  notes = [],
  bookmarks = [],
  onAddHighlight,
  onAddNote,
  onToggleBookmark,
  onOpenAiAssistant,
  onOpenEquationAnalyzer,
  onDocumentLoaded,
  allowPrint = false
}: SmartPdfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<any>(null);
  const textLayerTaskRef = useRef<any>(null);

  // PDF Document State
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [numPages, setNumPages] = useState<number>(textbook.totalPages || 0);
  const [currentPage, setCurrentPage] = useState<number>(initialPage);
  const [scale, setScale] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 0.62 : 1.25
  );
  const [rotation, setRotation] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Extracted text of current page
  const [currentPageText, setCurrentPageText] = useState<string>('');

  // Search State
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<number[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // Highlight & Note modal state
  const [selectedText, setSelectedText] = useState('');
  const [selectedColor, setSelectedColor] = useState<'yellow' | 'green' | 'blue' | 'pink'>('yellow');
  const [showNoteDialog, setShowNoteDialog] = useState(false);
  const [noteContent, setNoteContent] = useState('');

  // Fullscreen State
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Calculate printed page number using chapter-specific offset when provided
  const effectiveOffset = pageOffsetOverride !== undefined ? pageOffsetOverride : (textbook.pdfPageOffset || 0);
  const getPrintedPage = (pdfPage: number) => {
    const printed = pdfPage + effectiveOffset;
    return printed > 0 ? printed : pdfPage;
  };

  // Check if current page is bookmarked
  const isCurrentBookmarked = bookmarks.some(b => b.pageNumber === currentPage);
  const currentHighlights = highlights.filter(h => h.pageNumber === currentPage);
  const currentNotes = notes.filter(n => n.pageNumber === currentPage);

  // Load PDF Document
  useEffect(() => {
    let isCancelled = false;
    let activeLoadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    setIsLoading(true);
    setErrorMessage(null);
    setCurrentPage(initialPage || 1);

    async function loadPdfDocument() {
      let httpHeaders: Record<string, string> | undefined;
      if (url.startsWith('/api/') && auth.currentUser) {
        try {
          const token = await auth.currentUser.getIdToken();
          if (token) {
            httpHeaders = { Authorization: `Bearer ${token}` };
          }
        } catch {
          // Proceed; backend will return clear 401 if auth token failed
        }
      }

      if (isCancelled) return;

      const loadingTask = pdfjsLib.getDocument({
        url,
        httpHeaders,
        disableAutoFetch: true,
        cMapUrl: PDFJS_CMAP_URL,
        cMapPacked: true,
        enableXfa: true,
      });
      activeLoadingTask = loadingTask;

      loadingTask.promise.then(
        (doc) => {
          if (!isCancelled) {
            setPdfDoc(doc);
            setNumPages(doc.numPages);
            setIsLoading(false);
            if (onDocumentLoaded) {
              onDocumentLoaded(doc.numPages);
            }
          }
        },
        (error) => {
          if (!isCancelled) {
            console.error('Error loading PDF:', error);
            setIsLoading(false);
            setErrorMessage('تعذر تحميل ملف الكتاب المنهجي. يرجى التحقق من اتصال الإنترنت أو التأكد من توفر الرابط.');
          }
        }
      );
    }

    void loadPdfDocument();

    return () => {
      isCancelled = true;
      if (activeLoadingTask) {
        void activeLoadingTask.destroy().catch(() => {});
      }
    };
  }, [url]);

  // Render Page to Canvas
  const renderPage = useCallback(async (pageNum: number) => {
    if (!pdfDoc || !canvasRef.current) return;

    try {
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
      }

      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale, rotation });
      const canvas = canvasRef.current;
      const context = canvas.getContext('2d');

      if (!context) return;

      canvas.height = viewport.height;
      canvas.width = viewport.width;

      const renderContext = {
        canvas,
        canvasContext: context,
        viewport: viewport
      };

      const renderTask = page.render(renderContext);
      renderTaskRef.current = renderTask;
      await renderTask.promise;

      // Render transparent PDF.js TextLayer overlay for real mouse text selection & highlighting
      if (textLayerRef.current && typeof (pdfjsLib as any).TextLayer === 'function') {
        try {
          if (textLayerTaskRef.current?.cancel) {
            textLayerTaskRef.current.cancel();
          }
          const layerEl = textLayerRef.current;
          layerEl.replaceChildren();
          layerEl.style.width = `${viewport.width}px`;
          layerEl.style.height = `${viewport.height}px`;
          layerEl.style.setProperty('--scale-factor', String(viewport.scale));
          const TextLayerCtor = (pdfjsLib as any).TextLayer;
          const textLayer = new TextLayerCtor({
            textContentSource: page.streamTextContent(),
            container: layerEl,
            viewport,
          });
          textLayerTaskRef.current = textLayer;
          await textLayer.render();
        } catch (tlErr: any) {
          if (tlErr?.name !== 'AbortException') {
            console.warn('Notice rendering PDF text layer:', tlErr);
          }
        }
      }

      // Extract text content for search and AI Tutor
      const textContent = await page.getTextContent();
      const extracted = textContent.items
        .map((item: any) => item.str)
        .join(' ')
        .replace(/\s+/g, ' ');
      setCurrentPageText(extracted);

    } catch (err: any) {
      if (err.name !== 'RenderingCancelledException') {
        console.warn('Notice rendering PDF page:', err);
      }
    }
  }, [pdfDoc, scale, rotation]);

  // Re-render when page, scale, or rotation changes
  useEffect(() => {
    if (pdfDoc && currentPage >= 1 && currentPage <= numPages) {
      renderPage(currentPage);
      if (onPageChange) {
        onPageChange(currentPage, getPrintedPage(currentPage));
      }
    }
  }, [pdfDoc, currentPage, scale, rotation, renderPage]);

  // Page Navigation
  const goToPrevPage = () => {
    if (currentPage > 1) setCurrentPage(prev => prev - 1);
  };

  const goToNextPage = () => {
    if (currentPage < numPages) setCurrentPage(prev => prev + 1);
  };

  const handlePageInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseInt(e.target.value);
    if (!isNaN(val) && val >= 1 && val <= numPages) {
      setCurrentPage(val);
    }
  };

  // Zoom controls
  const zoomIn = () => setScale(prev => Math.min(prev + 0.2, 2.5));
  const zoomOut = () => setScale(prev => Math.max(prev - 0.2, 0.7));
  const rotate = () => setRotation(prev => (prev + 90) % 360);

  // Fullscreen
  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  // Text selection handler
  const handleTextSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.toString().trim()) {
      setSelectedText(sel.toString().trim());
    }
  };

  const captureCurrentPageSnapshot = useCallback((): string | undefined => {
    try {
      const canvas = canvasRef.current;
      if (!canvas || canvas.width === 0 || canvas.height === 0) return undefined;
      return canvas.toDataURL('image/png');
    } catch {
      return undefined;
    }
  }, []);

  // Add Highlight
  const handleSaveHighlight = async () => {
    if (!selectedText.trim() || !onAddHighlight) return;
    await onAddHighlight({
      studentId: studentId || 'anonymous',
      textbookId: textbook.id,
      pageNumber: currentPage,
      printedPageNumber: getPrintedPage(currentPage),
      selectedText: selectedText.trim(),
      color: selectedColor
    });
    setSelectedText('');
  };

  // Add Note
  const handleSaveNote = async () => {
    if (!noteContent.trim() || !onAddNote) return;
    await onAddNote({
      studentId: studentId || 'anonymous',
      textbookId: textbook.id,
      pageNumber: currentPage,
      printedPageNumber: getPrintedPage(currentPage),
      title: `ملاحظة صفحة ${getPrintedPage(currentPage)}`,
      content: noteContent.trim(),
      color: selectedColor
    });
    setNoteContent('');
    setShowNoteDialog(false);
  };

  // Search inside PDF
  const handleSearch = async () => {
    if (!searchQuery.trim() || !pdfDoc) return;
    setIsSearching(true);
    setSearchResults([]);
    const matches: number[] = [];
    const q = searchQuery.toLowerCase().trim();

    try {
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const page = await pdfDoc.getPage(i);
        const textContent = await page.getTextContent();
        const text = textContent.items.map((item: any) => item.str).join(' ').toLowerCase();
        if (text.includes(q)) {
          matches.push(i);
        }
      }
      setSearchResults(matches);
      if (matches.length > 0) {
        setCurrentPage(matches[0]);
      }
    } catch (err) {
      console.warn('PDF search notice:', err);
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div 
      ref={containerRef} 
      className={cn(
        "flex flex-col bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl text-white transition-all w-full max-w-full min-w-0",
        isFullscreen ? "fixed inset-0 z-50 rounded-none border-none" : "min-h-[460px] sm:min-h-[700px]"
      )}
    >
      {/* Top Professional Toolbar */}
      <div className="bg-slate-950/90 backdrop-blur-md px-3 sm:px-4 py-2.5 border-b border-white/10 flex items-center justify-between flex-wrap gap-2 text-xs">
        {/* Book Title & Page Info */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 max-w-full">
          <BookOpen className="w-4 h-4 text-primary-400 shrink-0" />
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="font-bold text-xs sm:text-sm font-cairo truncate max-w-[180px] sm:max-w-xs">
              {textbook.title}
            </span>
            {chapterLabel && (
              <span className="text-[10px] bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 px-2 py-0.5 rounded font-bold truncate max-w-[140px]">
                {chapterLabel}
              </span>
            )}
            <span className="text-[11px] bg-primary-500/20 text-primary-300 border border-primary-500/30 px-2 py-0.5 rounded font-mono tabular-nums whitespace-nowrap">
              صفحة {currentPage} من {numPages || '...'}
            </span>
            {effectiveOffset !== 0 && (
              <span className="text-[10px] text-slate-400 hidden sm:inline">
                (المطبوعة: ص {getPrintedPage(currentPage)})
              </span>
            )}
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Zoom controls */}
          <div className="flex items-center bg-slate-800/80 rounded-lg p-0.5 border border-white/10">
            <button 
              onClick={zoomOut} 
              className="p-1.5 hover:bg-white/10 rounded text-slate-300 hover:text-white"
              title="تصغير"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-[10px] font-mono font-bold text-slate-300">
              {Math.round(scale * 100)}%
            </span>
            <button 
              onClick={zoomIn} 
              className="p-1.5 hover:bg-white/10 rounded text-slate-300 hover:text-white"
              title="تكبير"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Rotate */}
          <button 
            onClick={rotate} 
            className="p-2 bg-slate-800/80 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white border border-white/10"
            title="تدوير 90 درجة"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          {/* Search Toggle */}
          <button 
            onClick={() => setShowSearch(prev => !prev)} 
            className={cn(
              "p-2 rounded-lg border border-white/10 transition-colors",
              showSearch ? "bg-primary-600 text-white" : "bg-slate-800/80 text-slate-300 hover:text-white"
            )}
            title="بحث داخل الكتاب"
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          {/* Bookmark Button */}
          {onToggleBookmark && (
            <button 
              onClick={() => onToggleBookmark(currentPage)} 
              className={cn(
                "p-2 rounded-lg border border-white/10 transition-colors",
                isCurrentBookmarked ? "bg-amber-500 text-white" : "bg-slate-800/80 text-slate-300 hover:text-white"
              )}
              title={isCurrentBookmarked ? "إزالة العلامة المرجعية" : "حفظ كعلامة مرجعية"}
            >
              <Bookmark className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Add Note Button */}
          {onAddNote && (
            <button 
              onClick={() => setShowNoteDialog(true)} 
              className="p-2 bg-slate-800/80 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white border border-white/10"
              title="إضافة ملاحظة على هذه الصفحة"
            >
              <MessageSquare className="w-3.5 h-3.5" />
            </button>
          )}

          {/* AI Equation Analyzer & Plotter */}
          {onOpenEquationAnalyzer && (
            <button
              type="button"
              onClick={() =>
                onOpenEquationAnalyzer(
                  currentPage,
                  currentPageText,
                  captureCurrentPageSnapshot(),
                  selectedText || undefined
                )
              }
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm"
              title="تحليل ورسم المعادلات الرياضية في هذه الصفحة"
            >
              <LineChart className="w-3.5 h-3.5 text-emerald-100" />
              <span>تحليل ورسم المعادلات</span>
            </button>
          )}

          {/* AI Textbook Assistant */}
          {onOpenAiAssistant && (
            <button 
              onClick={() => onOpenAiAssistant(currentPage, currentPageText)}
              className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-primary-600 to-indigo-600 hover:from-primary-700 hover:to-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm"
              title="سؤال المعلم الذكي عن هذه الصفحة"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>مساعد الكتاب الذكي</span>
            </button>
          )}

          {/* Print (if permitted) */}
          {allowPrint && (
            <button 
              onClick={() => window.print()} 
              className="p-2 bg-slate-800/80 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white border border-white/10"
              title="طباعة الصفحة"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Fullscreen */}
          <button 
            onClick={toggleFullscreen} 
            className="p-2 bg-slate-800/80 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white border border-white/10"
            title={isFullscreen ? "تصغير الشاشة" : "ملء الشاشة"}
          >
            {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Search Bar Overlay */}
      {showSearch && (
        <div className="bg-slate-850 px-3 sm:px-4 py-2.5 border-b border-white/10 flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
          <Search className="w-4 h-4 text-primary-400 shrink-0 hidden sm:block" />
          <input
            type="text"
            placeholder="ابحث داخل الكتاب المنهجي..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            className="flex-1 min-w-[150px] bg-slate-800 border border-white/10 rounded-lg px-3 py-2 text-base sm:text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-primary-500"
          />
          <Button 
            size="sm" 
            onClick={handleSearch} 
            disabled={isSearching}
            className="min-h-[38px] h-9 text-xs bg-primary-600 hover:bg-primary-700 font-bold"
          >
            {isSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'بحث'}
          </Button>

          {searchResults.length > 0 && (
            <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <span>عُثر على {searchResults.length} صفحة:</span>
              <div className="flex items-center gap-1">
                {searchResults.slice(0, 5).map(p => (
                  <button
                    key={p}
                    onClick={() => setCurrentPage(p)}
                    className={cn(
                      "px-2 py-0.5 rounded font-mono font-bold",
                      currentPage === p ? "bg-primary-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                    )}
                  >
                    ص {p}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button 
            onClick={() => setShowSearch(false)}
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Canvas Viewport Area */}
      <div 
        className="flex-1 overflow-auto bg-slate-900/95 flex items-center justify-center p-2.5 sm:p-4 relative min-h-[340px] sm:min-h-[500px]"
        onMouseUp={handleTextSelection}
      >
        {isLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/80 z-20 gap-3">
            <Loader2 className="w-10 h-10 text-primary-500 animate-spin" />
            <span className="text-sm font-cairo font-bold text-slate-300">جاري فتح وتجهيز صفحات الكتاب المنهجي...</span>
          </div>
        )}

        {errorMessage && (
          <div className="max-w-md p-6 bg-red-950/80 border border-red-500/40 rounded-2xl text-center space-y-3 z-20">
            <AlertCircle className="w-10 h-10 text-red-400 mx-auto" />
            <h3 className="font-bold font-cairo text-base text-red-200">تعذر عرض الكتاب</h3>
            <p className="text-xs text-red-300 leading-relaxed">{errorMessage}</p>
            <Button 
              size="sm" 
              onClick={() => window.location.reload()}
              className="bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
            >
              إعادة المحاولة
            </Button>
          </div>
        )}

        {/* PDF Page Canvas + Selectable Text Layer */}
        <div className="relative shadow-2xl rounded-lg overflow-hidden bg-white select-text">
          <canvas ref={canvasRef} className="block max-w-full h-auto" />
          <div ref={textLayerRef} className="pdf-text-layer" dir="auto" />
        </div>

        {/* Floating Quick Highlighter for selected text */}
        {selectedText && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-slate-950/95 border border-primary-500/40 rounded-xl px-4 py-2.5 shadow-2xl flex items-center gap-3 z-30 animate-in fade-in slide-in-from-bottom-2">
            <span className="text-xs text-slate-300 truncate max-w-[150px]">
              تظليل: "{selectedText}"
            </span>
            <div className="flex items-center gap-1.5">
              {(['yellow', 'green', 'blue', 'pink'] as const).map(color => (
                <button
                  key={color}
                  onClick={() => setSelectedColor(color)}
                  className={cn(
                    "w-5 h-5 rounded-full border-2 transition-transform",
                    color === 'yellow' && "bg-amber-400",
                    color === 'green' && "bg-emerald-400",
                    color === 'blue' && "bg-blue-400",
                    color === 'pink' && "bg-pink-400",
                    selectedColor === color ? "scale-125 border-white" : "border-transparent opacity-80"
                  )}
                />
              ))}
            </div>
            <Button 
              size="sm" 
              onClick={handleSaveHighlight}
              className="h-7 text-xs bg-primary-600 hover:bg-primary-700 font-bold"
            >
              تظليل
            </Button>
            {onOpenEquationAnalyzer && (
              <Button
                size="sm"
                onClick={() =>
                  onOpenEquationAnalyzer(
                    currentPage,
                    currentPageText,
                    captureCurrentPageSnapshot(),
                    selectedText
                  )
                }
                className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 font-bold gap-1"
              >
                <LineChart className="w-3 h-3" />
                <span>تحليل ورسم</span>
              </Button>
            )}
            <button 
              onClick={() => setSelectedText('')}
              className="p-1 text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom Navigation & Page Turner Bar */}
      <div className="bg-slate-950 px-4 py-2.5 border-t border-white/10 flex items-center justify-between flex-wrap gap-2 text-xs">
        {/* Navigation Buttons */}
        <div className="flex items-center gap-2">
          <Button 
            variant="outline" 
            size="sm"
            onClick={goToPrevPage}
            disabled={currentPage <= 1 || isLoading}
            className="h-8 gap-1 border-white/10 bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs"
          >
            <ChevronRight className="w-4 h-4" />
            <span>الصفحة السابقة</span>
          </Button>

          <Button 
            variant="outline" 
            size="sm"
            onClick={goToNextPage}
            disabled={currentPage >= numPages || isLoading}
            className="h-8 gap-1 border-white/10 bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs"
          >
            <span>الصفحة التالية</span>
            <ChevronLeft className="w-4 h-4" />
          </Button>
        </div>

        {/* Page Jump Input */}
        <div className="flex items-center gap-2 text-slate-300">
          <span>انتقال سريع:</span>
          <input
            type="number"
            min={1}
            max={numPages || 1}
            value={currentPage}
            onChange={handlePageInput}
            className="w-16 bg-slate-800 border border-white/10 rounded-lg px-2 py-1 text-center font-mono font-bold text-white focus:outline-none focus:ring-1 focus:ring-primary-500"
          />
          <span className="text-slate-400 font-mono">/ {numPages}</span>
        </div>

        {/* Active Page Highlights & Notes Badges */}
        <div className="flex items-center gap-2">
          {currentHighlights.length > 0 && (
            <span className="bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded text-[10px] font-bold">
              {currentHighlights.length} تظليلات
            </span>
          )}
          {currentNotes.length > 0 && (
            <span className="bg-blue-500/20 text-blue-300 border border-blue-500/30 px-2 py-0.5 rounded text-[10px] font-bold">
              {currentNotes.length} ملاحظات
            </span>
          )}
        </div>
      </div>

      {/* Note Creation Dialog Modal */}
      {showNoteDialog && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl text-right rtl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-primary-400" />
                <h3 className="font-bold font-cairo text-sm text-white">إضافة ملاحظة على صفحة {getPrintedPage(currentPage)}</h3>
              </div>
              <button onClick={() => setShowNoteDialog(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={4}
              placeholder="اكتب ملاحظتك الشخصية أو استنتاجك أو القوانين المهمة هنا..."
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              className="w-full bg-slate-800 border border-white/10 rounded-xl p-3 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-primary-500 leading-relaxed"
            />

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-slate-400">ملاحظاتك محمية ومحفوظة بحسابك</span>
              <div className="flex items-center gap-2">
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={() => setShowNoteDialog(false)}
                  className="h-8 text-xs border-white/10 text-slate-300"
                >
                  إلغاء
                </Button>
                <Button 
                  size="sm" 
                  onClick={handleSaveNote}
                  disabled={!noteContent.trim()}
                  className="h-8 text-xs bg-primary-600 hover:bg-primary-700 font-bold"
                >
                  حفظ الملاحظة
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
