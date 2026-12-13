import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { curriculumService } from '../../services/curriculumService';
import { progressService } from '../../services/progressService';
import { aiTutorService } from '../../services/aiTutorService';
import { textbookService } from '../../services/textbookService';
import { ministerialService } from '../../services/ministerialService';
import { flashcardService } from '../../services/flashcardService';
import { questionBankService } from '../../services/questionBankService';
import { 
  Lesson, 
  LessonFormula, 
  LessonWorkedStep, 
  LessonCommonMistake, 
  LessonInteractiveQuestion,
  TextbookPage,
  Question,
  Flashcard 
} from '../../types';
import { useAuthStore } from '../../store/authStore';
import { 
  Loader2, 
  ArrowRight, 
  CheckCircle, 
  Bookmark, 
  BookmarkCheck, 
  Clock, 
  Target, 
  Sparkles, 
  Bot, 
  Lightbulb, 
  AlertTriangle, 
  HelpCircle, 
  ChevronDown, 
  ChevronUp, 
  Check, 
  X, 
  Send, 
  BookOpen, 
  Compass, 
  Zap, 
  Sliders,
  Play,
  ShieldAlert,
  FileText,
  ExternalLink,
  Layers,
  Eye,
  EyeOff,
  Sun,
  Type
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { ensureLatexDelimited, normalizeMathMarkdown } from '../../lib/mathFormatting';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import 'katex/dist/katex.min.css';

type ExplanationLevel = 'quick' | 'simplified' | 'detailed' | 'advanced';

export function LessonView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [isCompleted, setIsCompleted] = useState(false);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [progressId, setProgressId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Content-Centered Resources
  const [textbookPages, setTextbookPages] = useState<TextbookPage[]>([]);
  const [ministerialQuestions, setMinisterialQuestions] = useState<Question[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [activeTab, setActiveTab] = useState<'all' | 'textbook' | 'explanation' | 'examples' | 'ministerial' | 'flashcards' | 'quiz'>('all');
  const [expandedSolutions, setExpandedSolutions] = useState<Record<string, boolean>>({});
  const [loadingSolutions, setLoadingSolutions] = useState<Record<string, boolean>>({});

  const toggleMinisterialSolution = async (q: Question) => {
    const currentlyExpanded = Boolean(expandedSolutions[q.id]);
    if (currentlyExpanded) {
      setExpandedSolutions(prev => ({ ...prev, [q.id]: false }));
      return;
    }
    if (q.solution === undefined && q.correctAnswer === undefined) {
      setLoadingSolutions(prev => ({ ...prev, [q.id]: true }));
      try {
        const revealed = await questionBankService.revealSolution(q.id);
        setMinisterialQuestions(prev =>
          prev.map(item =>
            item.id === q.id
              ? {
                  ...item,
                  correctAnswer: revealed.correctAnswer,
                  acceptedAnswers: revealed.acceptedAnswers,
                  solution: revealed.solution,
                  explanation: revealed.explanation,
                }
              : item
          )
        );
      } catch (err) {
        console.error('Error revealing ministerial solution:', err);
        setLoadingSolutions(prev => ({ ...prev, [q.id]: false }));
        return;
      } finally {
        setLoadingSolutions(prev => ({ ...prev, [q.id]: false }));
      }
    }
    setExpandedSolutions(prev => ({ ...prev, [q.id]: true }));
  };

  // Explanation level (1 to 4)
  const [activeLevel, setActiveLevel] = useState<ExplanationLevel>('detailed');

  // Interactive Try Yourself
  const [tryAnswer, setTryAnswer] = useState<string>('');
  const [trySubmitted, setTrySubmitted] = useState(false);
  const [tryShowHint, setTryShowHint] = useState(false);

  // Mini Quiz
  const [quizAnswers, setQuizAnswers] = useState<Record<number, string>>({});
  const [quizSubmitted, setQuizSubmitted] = useState<Record<number, boolean>>({});

  // Contextual AI Teacher Drawer
  const [isAiDrawerOpen, setIsAiDrawerOpen] = useState(false);
  const [aiChatMessages, setAiChatMessages] = useState<Array<{ role: 'ai' | 'user'; content: string }>>([]);
  const [aiInput, setAiInput] = useState('');
  const [isAiTyping, setIsAiTyping] = useState(false);
  const [isSocraticMode, setIsSocraticMode] = useState(false);

  // 📖 Reading Mode (وضع القراءة المريح للعين)
  const [isReadingMode, setIsReadingMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('meyar_reading_mode') === 'true';
    } catch {
      return false;
    }
  });
  const [readingFontSize, setReadingFontSize] = useState<'normal' | 'large' | 'xlarge'>(() => {
    try {
      const stored = localStorage.getItem('meyar_reading_font_size');
      return (stored === 'normal' || stored === 'large' || stored === 'xlarge') ? stored : 'large';
    } catch {
      return 'large';
    }
  });
  const [readingTone, setReadingTone] = useState<'default' | 'warm'>(() => {
    try {
      const stored = localStorage.getItem('meyar_reading_tone');
      return stored === 'warm' ? 'warm' : 'default';
    } catch {
      return 'default';
    }
  });

  const toggleReadingMode = () => {
    setIsReadingMode(prev => {
      const next = !prev;
      try {
        localStorage.setItem('meyar_reading_mode', String(next));
      } catch (err) {
        console.warn('Could not save reading mode preference:', err);
      }
      return next;
    });
  };

  const handleFontSizeChange = (size: 'normal' | 'large' | 'xlarge') => {
    setReadingFontSize(size);
    try {
      localStorage.setItem('meyar_reading_font_size', size);
    } catch (err) {
      console.warn('Could not save font size preference:', err);
    }
  };

  const handleToneChange = (tone: 'default' | 'warm') => {
    setReadingTone(tone);
    try {
      localStorage.setItem('meyar_reading_tone', tone);
    } catch (err) {
      console.warn('Could not save reading tone preference:', err);
    }
  };

  useEffect(() => {
    async function load() {
      if (!user || !id) return;
      try {
        const [loadedLesson, pages, ministerials, cards] = await Promise.all([
          curriculumService.getLesson(id),
          textbookService.getPagesForLesson(id),
          ministerialService.getMinisterialsForLesson(id),
          flashcardService.getFlashcardsForLesson(id)
        ]);

        if (loadedLesson) {
          setLesson(loadedLesson);
          setTextbookPages(pages);
          setMinisterialQuestions(ministerials);
          setFlashcards(cards);
          
          const pId = await progressService.startLesson(user.uid, id, loadedLesson.chapterId, loadedLesson.unitId);
          setProgressId(pId);
          
          const progress = await progressService.getLessonProgress(user.uid, id);
          if (progress?.status === 'completed') setIsCompleted(true);
          
          const bookmarked = await progressService.checkBookmark(user.uid, id);
          setIsBookmarked(bookmarked);
        }
      } catch (error) {
        console.error("Error loading lesson:", error);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [user, id]);

  const handleComplete = async () => {
    if (!progressId) return;
    try {
      await progressService.completeLesson(progressId);
      setIsCompleted(true);
    } catch (error) {
      console.error("Error completing lesson:", error);
    }
  };

  const handleToggleBookmark = async () => {
    if (!user || !id) return;
    try {
      const result = await progressService.toggleBookmark(user.uid, id);
      setIsBookmarked(result);
    } catch (error) {
      console.error("Error toggling bookmark:", error);
    }
  };

  const openAiTutorWithPrompt = (promptText: string) => {
    setIsAiDrawerOpen(true);
    handleSendAiMessage(promptText);
  };

  const handleSendAiMessage = async (textToSend?: string) => {
    const text = textToSend || aiInput;
    if (!text.trim() || !lesson || !user) return;

    const userMsg = { role: 'user' as const, content: text };
    const updatedHistory = [...aiChatMessages, userMsg];
    setAiChatMessages(updatedHistory);
    if (!textToSend) setAiInput('');
    setIsAiTyping(true);

    try {
      const context = {
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        chapterId: lesson.chapterId,
        unitId: lesson.unitId,
        pageText: lesson.textbookExcerpt || textbookPages.map(p => p.extractedText).slice(0, 3).join('\n')
      };

      const response = await aiTutorService.askTutor({
        messages: updatedHistory.map(m => ({ role: m.role, content: m.content })),
        context,
        teachingMode: isSocraticMode ? 'socratic' : (activeLevel === 'quick' || activeLevel === 'simplified' ? 'simple' : activeLevel)
      });

      setAiChatMessages([...updatedHistory, { role: 'ai', content: response.answer }]);
    } catch (err: any) {
      setAiChatMessages([
        ...updatedHistory,
        { role: 'ai', content: 'عذراً، حدثت مشكلة أثناء محادثة المعلم الذكي. يمكنك المحاولة مرة أخرى.' }
      ]);
    } finally {
      setIsAiTyping(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
      </div>
    );
  }

  if (!lesson) {
    return (
      <div className="text-center py-20">
        <h2 className="text-2xl font-bold font-cairo text-slate-700">الدرس غير موجود</h2>
        <Button onClick={() => navigate(-1)} className="mt-4">العودة</Button>
      </div>
    );
  }

  const structured = lesson.structuredContent;

  // 📖 Dynamic class computations for Reading Mode
  const readingTextClass = isReadingMode
    ? readingFontSize === 'xlarge'
      ? 'text-xl leading-[2.4] font-medium'
      : readingFontSize === 'large'
      ? 'text-lg leading-[2.2] font-medium'
      : 'text-base leading-[2.0]'
    : 'text-sm sm:text-base leading-relaxed';

  const readingProseClass = isReadingMode
    ? readingFontSize === 'xlarge'
      ? 'prose-xl leading-[2.4]'
      : readingFontSize === 'large'
      ? 'prose-lg leading-[2.2]'
      : 'prose-base leading-[2.0]'
    : 'prose-slate';

  const readingCardBg = isReadingMode && readingTone === 'warm'
    ? 'bg-[#FFFDF7] border-amber-200/80 shadow-xs'
    : 'bg-white border-slate-200';

  const readingMathSpacing = isReadingMode ? 'py-4 my-3' : 'py-3 my-2';

  return (
    <div className="space-y-8 max-w-5xl mx-auto pb-28">
      {/* Top Breadcrumb & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <button 
          onClick={() => navigate(`/student/unit/${lesson.unitId}`)} 
          className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-primary-600 transition-colors"
        >
          <ArrowRight className="w-4 h-4" />
          العودة لمحتوى الوحدة
        </button>

        <div className="flex items-center gap-2 flex-wrap">
          {/* 📖 Reading Mode Toggle Button */}
          <Button 
            variant="outline" 
            size="sm"
            onClick={toggleReadingMode}
            title={isReadingMode ? 'إلغاء تفعيل وضع القراءة' : 'تفعيل وضع القراءة المريح للعين'}
            className={cn(
              "gap-1.5 text-xs transition-all",
              isReadingMode 
                ? "bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200 shadow-xs font-bold" 
                : "text-slate-700 hover:bg-slate-100"
            )}
          >
            {isReadingMode ? <EyeOff className="w-4 h-4 text-amber-700" /> : <Eye className="w-4 h-4 text-slate-600" />}
            <span>{isReadingMode ? 'وضع القراءة: مفعّل' : 'وضع القراءة'}</span>
          </Button>

          <Button 
            variant="outline" 
            size="sm"
            onClick={handleToggleBookmark}
            className={cn("gap-1.5 text-xs", isBookmarked && "text-primary-700 bg-primary-50 border-primary-200")}
          >
            {isBookmarked ? <BookmarkCheck className="w-4 h-4 text-primary-600" /> : <Bookmark className="w-4 h-4" />}
            {isBookmarked ? 'محفوظ في المفضلة' : 'حفظ الدرس'}
          </Button>

          <Button 
            variant="primary"
            size="sm"
            onClick={() => setIsAiDrawerOpen(true)}
            className="gap-1.5 text-xs shadow-sm bg-gradient-to-r from-primary-600 to-indigo-600 hover:from-primary-700 hover:to-indigo-700"
          >
            <Bot className="w-4 h-4" />
            معلّم مِعيار الذكي
          </Button>

          <Link to={`/student/ai-tutor?lessonId=${lesson.id}&chapterId=${lesson.chapterId}`}>
            <Button variant="outline" size="sm" className="gap-1.5 text-xs border-indigo-200 text-indigo-700 hover:bg-indigo-50">
              <Sparkles className="w-3.5 h-3.5" />
              الاستوديو الكامل والسبورة
            </Button>
          </Link>
        </div>
      </div>

      {/* 📖 Comfort Reading Toolbar (يظهر فقط عند تفعيل وضع القراءة) */}
      {isReadingMode && (
        <div className="p-3.5 sm:p-4 rounded-xl border border-amber-200/80 bg-amber-50/70 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-900 font-bold font-cairo">
            <BookOpen className="w-4 h-4 text-amber-700" />
            <span>وضع القراءة المريح مفعّل: تباعد مريح للأسطر وحجم خط معزز لراحة العين أثناء الدراسة</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Font Size Selector */}
            <div className="inline-flex items-center bg-white rounded-lg border border-amber-200 p-0.5 shadow-2xs">
              <span className="px-2 text-[11px] text-amber-800 font-medium">الخط:</span>
              <button
                type="button"
                onClick={() => handleFontSizeChange('normal')}
                className={cn(
                  "px-2 py-1 rounded text-xs transition-colors",
                  readingFontSize === 'normal' ? "bg-amber-200/80 text-amber-950 font-bold" : "text-slate-600 hover:text-slate-900"
                )}
                title="حجم خط عادي"
              >
                عادي
              </button>
              <button
                type="button"
                onClick={() => handleFontSizeChange('large')}
                className={cn(
                  "px-2 py-1 rounded text-xs transition-colors",
                  readingFontSize === 'large' ? "bg-amber-200/80 text-amber-950 font-bold" : "text-slate-600 hover:text-slate-900"
                )}
                title="حجم خط كبير ومريح"
              >
                كبير
              </button>
              <button
                type="button"
                onClick={() => handleFontSizeChange('xlarge')}
                className={cn(
                  "px-2 py-1 rounded text-xs transition-colors",
                  readingFontSize === 'xlarge' ? "bg-amber-200/80 text-amber-950 font-bold" : "text-slate-600 hover:text-slate-900"
                )}
                title="حجم خط كبير جداً"
              >
                كبير جداً
              </button>
            </div>

            {/* Tone Selector */}
            <div className="inline-flex items-center bg-white rounded-lg border border-amber-200 p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => handleToneChange('default')}
                className={cn(
                  "px-2 py-1 rounded text-xs transition-colors flex items-center gap-1",
                  readingTone === 'default' ? "bg-slate-100 text-slate-900 font-bold" : "text-slate-600 hover:text-slate-900"
                )}
                title="إضاءة عادية متوازنة"
              >
                <Sun className="w-3 h-3 text-slate-500" />
                نهاري
              </button>
              <button
                type="button"
                onClick={() => handleToneChange('warm')}
                className={cn(
                  "px-2 py-1 rounded text-xs transition-colors flex items-center gap-1",
                  readingTone === 'warm' ? "bg-amber-200/90 text-amber-950 font-bold" : "text-slate-600 hover:text-slate-900"
                )}
                title="درجة دافئة مريحة للعين ليلاً"
              >
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                دافئ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lesson Header Banner */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 rounded-2xl p-6 sm:p-8 text-white relative overflow-hidden">
        <div className="relative z-10 space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold px-3 py-1 rounded-full bg-primary-500/20 text-primary-300 border border-primary-400/30">
              درس ذكي تفاعلي
            </span>
            <span className="text-xs text-slate-300 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> {lesson.duration || 20} دقيقة
            </span>
            {isCompleted && (
              <span className="text-xs text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                <CheckCircle className="w-3 h-3" /> تم الإتمام
              </span>
            )}
          </div>

          <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold font-cairo leading-tight">
            {lesson.title}
          </h1>
          <p className="text-slate-300 text-sm sm:text-base max-w-3xl leading-relaxed">
            {lesson.description}
          </p>

          {/* Explanation Level Switcher */}
          <div className="pt-3">
            <p className="text-xs text-slate-400 mb-2 font-medium flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5" /> اختر مستوى الشرح الذي يناسبك الآن:
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { key: 'quick', title: '1. سريع جداً', sub: 'في دقيقتين' },
                { key: 'simplified', title: '2. مبسط', sub: 'تشبيهات واقعية' },
                { key: 'detailed', title: '3. تفصيلي', sub: 'منظم خطوة بخطوة' },
                { key: 'advanced', title: '4. متقدم', sub: 'فخاخ وزارية وحالات خاصة' }
              ].map((lvl) => (
                <button
                  key={lvl.key}
                  onClick={() => setActiveLevel(lvl.key as ExplanationLevel)}
                  className={cn(
                    "p-2.5 rounded-xl text-right transition-all border text-xs",
                    activeLevel === lvl.key 
                      ? "bg-white text-slate-900 border-white font-bold shadow-md" 
                      : "bg-white/10 text-slate-300 border-white/10 hover:bg-white/15"
                  )}
                >
                  <div className="font-bold">{lvl.title}</div>
                  <div className="text-[10px] opacity-80 mt-0.5">{lvl.sub}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Content Hub Navigation Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 w-full max-w-full min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar shadow-xs">
        <button
          onClick={() => setActiveTab('all')}
          className={cn(
            "min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5",
            activeTab === 'all' ? "bg-slate-900 text-white shadow-xs" : "text-slate-600 hover:bg-slate-100"
          )}
        >
          <Layers className="w-3.5 h-3.5" /> كل المحتوى
        </button>

        <button
          onClick={() => setActiveTab('textbook')}
          className={cn(
            "min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5",
            activeTab === 'textbook' ? "bg-blue-600 text-white shadow-xs" : "text-slate-600 hover:bg-slate-100"
          )}
        >
          <BookOpen className="w-3.5 h-3.5" /> من الكتاب المنهجي
        </button>

        <button
          onClick={() => setActiveTab('explanation')}
          className={cn(
            "min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5",
            activeTab === 'explanation' ? "bg-primary-600 text-white shadow-xs" : "text-slate-600 hover:bg-slate-100"
          )}
        >
          <Zap className="w-3.5 h-3.5" /> الشرح والمستويات
        </button>

        <button
          onClick={() => setActiveTab('examples')}
          className={cn(
            "min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5",
            activeTab === 'examples' ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:bg-slate-100"
          )}
        >
          <Target className="w-3.5 h-3.5" /> أمثلة محلولة
        </button>

        <button
          onClick={() => setActiveTab('ministerial')}
          className={cn(
            "min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5",
            activeTab === 'ministerial' ? "bg-emerald-700 text-white shadow-xs" : "text-slate-600 hover:bg-slate-100"
          )}
        >
          <ShieldAlert className="w-3.5 h-3.5" /> الوزاريات المرتبطة
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/20 text-white font-mono">
            {ministerialQuestions.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('flashcards')}
          className={cn(
            "min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5",
            activeTab === 'flashcards' ? "bg-amber-600 text-white shadow-xs" : "text-slate-600 hover:bg-slate-100"
          )}
        >
          <Zap className="w-3.5 h-3.5" /> قبل الامتحان بـ5 دقائق
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/20 text-white font-mono">
            {flashcards.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('quiz')}
          className={cn(
            "min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5",
            activeTab === 'quiz' ? "bg-purple-600 text-white shadow-xs" : "text-slate-600 hover:bg-slate-100"
          )}
        >
          <CheckCircle className="w-3.5 h-3.5" /> اختبر فهمك
        </button>
      </div>

      {/* 📖 Official Textbook Excerpt & Source Reference */}
      {(activeTab === 'all' || activeTab === 'textbook') && (
        <Card className="border-blue-200 bg-gradient-to-br from-blue-50/60 to-white shadow-xs">
          <CardContent className="p-6 md:p-7 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-blue-100 pb-3">
              <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-lg">
                <BookOpen className="w-5 h-5 text-blue-600" />
                الكتاب المنهجي الرسمي (المصدر المعتمد)
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs bg-blue-100 text-blue-800 px-3 py-1 rounded-full font-bold">
                  كتاب الرياضيات - السادس العلمي
                </span>
                {(lesson.textbookPageStart || lesson.textbookPageEnd) && (
                  <span className="text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full font-mono font-bold">
                    الصفحات: {lesson.textbookPageStart || '؟'} - {lesson.textbookPageEnd || '؟'}
                  </span>
                )}
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-blue-100 text-slate-800 text-sm leading-relaxed space-y-2">
              <div className="text-xs font-bold text-blue-800 flex items-center gap-1.5 mb-1">
                <FileText className="w-3.5 h-3.5" /> نص الكتاب وتعريفات المنهج الرسمية:
              </div>
              <div className={cn("prose prose-sm max-w-none rtl text-slate-700", readingProseClass)}>
                <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[rehypeKatex]}>
                  {normalizeMathMarkdown(
                    lesson.textbookExcerpt || (
                      textbookPages.length > 0 
                        ? textbookPages.map(p => `### صفحة ${p.pageNumber}\n${p.extractedText}`).join('\n\n')
                        : 'هذا الدرس مبني بأمانة علمية وفق تسلسل وأمثلة الكتاب المنهجي المقرر لوزارة التربية العراقية لمادة الرياضيات للفرع العلمي.'
                    )
                  )}
                </ReactMarkdown>
              </div>
            </div>

            {textbookPages.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {textbookPages.map((page) => (
                  <div key={page.id} className="p-3 bg-blue-50/50 rounded-lg border border-blue-200/60 flex items-center justify-between text-xs">
                    <span className="font-bold text-blue-900 font-mono">صفحة {page.pageNumber}</span>
                    <span className="text-slate-600 truncate max-w-[200px]">{page.summary || 'تمارين وأمثلة منهجية'}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Dynamic Explanation Box based on Level */}
      {(activeTab === 'all' || activeTab === 'explanation') && structured?.explanationLevels && (
        <Card className="border-primary-200 bg-gradient-to-r from-primary-50/50 to-indigo-50/30">
          <CardContent className="p-4 sm:p-6 md:p-7">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3 border-b border-primary-100 pb-2.5">
              <div className="flex items-center gap-2 font-bold text-primary-900 text-sm sm:text-base font-cairo min-w-0">
                <Zap className="w-5 h-5 text-primary-600 shrink-0" />
                <span className="break-words">
                  {activeLevel === 'quick' && 'الشرح السريع المركز (Quick Overview)'}
                  {activeLevel === 'simplified' && 'الشرح المبسط مع الأمثلة الواقعية (Intuitive)'}
                  {activeLevel === 'detailed' && 'الشرح الأكاديمي المنهجي التفصيلي (Step-by-Step)'}
                  {activeLevel === 'advanced' && 'الشرح المتقدم والحالات الخاصة (Advanced & Rigorous)'}
                </span>
              </div>
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => openAiTutorWithPrompt(`اشرح لي درس (${lesson.title}) بطريقة أبسط مع أمثلة إضافية.`)}
                className="min-h-[40px] text-xs gap-1 text-primary-700 border-primary-200 hover:bg-primary-100 shrink-0 self-start sm:self-auto"
              >
                <Bot className="w-3.5 h-3.5" /> لم أفهم؟ اشرح لي أبسط
              </Button>
            </div>
            <div className={cn("prose prose-slate max-w-none text-slate-800 leading-relaxed rtl", readingTextClass, readingProseClass)}>
              <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[rehypeKatex]}>
                {normalizeMathMarkdown(structured.explanationLevels[activeLevel] || structured.detailedExplanation || lesson.content)}
              </ReactMarkdown>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stage A: قبل أن تبدأ */}
      {structured?.beforeYouStart && (
        <Card className="border-slate-200">
          <CardContent className="p-6 md:p-7 space-y-4">
            <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-lg">
              <Compass className="w-5 h-5 text-primary-600" />
              المرحلة الأولى: قبل أن تبدأ
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                <h4 className="font-bold text-xs text-primary-800 mb-2 flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-primary-600" /> ماذا ستتعلم في هذا الدرس؟
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-600 list-disc list-inside">
                  {structured.beforeYouStart.whatYouWillLearn.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                <h4 className="font-bold text-xs text-amber-800 mb-2 flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-amber-600" /> المتطلبات السابقة
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-600 list-disc list-inside">
                  {structured.beforeYouStart.prerequisites.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                <h4 className="font-bold text-xs text-emerald-800 mb-2 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-600" /> لماذا هذا الدرس مهم؟
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {structured.beforeYouStart.whyItMatters}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stage B: الفكرة ببساطة */}
      {structured?.coreConcept && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="p-6 md:p-7">
            <div className="flex items-center gap-2 text-amber-900 font-bold font-cairo text-lg mb-3">
              <Lightbulb className="w-5 h-5 text-amber-600" />
              المرحلة الثانية: الفكرة ببساطة
            </div>
            <p className="text-slate-800 text-sm sm:text-base leading-relaxed">
              {structured.coreConcept}
            </p>
          </CardContent>
        </Card>
      )}

      {/* Stage C: الشرح التفصيلي الأساسي للمنهج */}
      <Card className="border-slate-200">
        <CardContent className="p-6 md:p-8 space-y-4">
          <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-lg border-b border-slate-100 pb-3">
            <BookOpen className="w-5 h-5 text-primary-600" />
            المرحلة الثالثة: الشرح التفصيلي للمنهج
          </div>
          <div className={cn("prose prose-slate prose-lg max-w-none rtl prose-headings:font-cairo", readingProseClass)}>
            <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[rehypeKatex]}>
              {normalizeMathMarkdown(structured?.detailedExplanation || lesson.content)}
            </ReactMarkdown>
          </div>
        </CardContent>
      </Card>

      {/* Stage D: القوانين الأساسية مع تفاصيل الاستخدام */}
      {structured?.formulas && structured.formulas.length > 0 && (
        <Card className="border-slate-200">
          <CardContent className="p-6 md:p-7 space-y-4">
            <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-lg border-b border-slate-100 pb-3">
              <Sparkles className="w-5 h-5 text-indigo-600" />
              المرحلة الرابعة: القوانين (المعنى، متى يستخدم، وكيف أعرف استخدامه)
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {structured.formulas.map((form, idx) => (
                <div key={idx} className="p-5 rounded-xl border border-slate-200 bg-white shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-sm">{form.title}</span>
                    <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-mono">قانون #{idx+1}</span>
                  </div>
                  <div className={cn("bg-slate-50 p-3 rounded-lg text-center overflow-x-auto text-primary-900 font-semibold rtl", readingMathSpacing)}>
                    <MathMarkdown mathOnlyDisplay content={form.latex} />
                  </div>
                  <div className="space-y-1.5 text-xs text-slate-600 pt-1">
                    <div><strong className="text-slate-800">المعنى:</strong> <MathMarkdown inline content={form.meaning} /></div>
                    <div><strong className="text-slate-800">متى يُستخدم:</strong> <MathMarkdown inline content={form.whenToUse} /></div>
                    <div><strong className="text-primary-700">كيف تتعرف عليه بالمسألة:</strong> <MathMarkdown inline content={form.howToIdentify} /></div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stage E & F: مثال محلول خطوة بخطوة وتفسير "لماذا؟" */}
      {structured?.workedExample && (
        <Card className="border-indigo-200 bg-gradient-to-b from-white to-indigo-50/20">
          <CardContent className="p-4 sm:p-6 md:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
              <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg min-w-0">
                <Target className="w-5 h-5 text-indigo-600 shrink-0" />
                <span className="break-words">المرحلة الخامسة: مثال محلول خطوة بخطوة مع بيان "لماذا قمنا بهذه الخطوة؟"</span>
              </div>
              <span className="text-xs bg-indigo-100 text-indigo-800 px-2.5 py-1 rounded-full font-bold shrink-0">
                نموذجي وزاري
              </span>
            </div>

            <div className="p-4 bg-indigo-50/60 rounded-xl border border-indigo-100">
              <span className="font-bold text-xs text-indigo-900 block mb-1">نص المسألة:</span>
              <div className={cn("text-slate-800 font-medium rtl", readingTextClass)}>
                <MathMarkdown content={structured.workedExample.problem} className="prose-sm" />
              </div>
            </div>

            {/* Step by Step Breakdown */}
            <div className="space-y-4 overflow-x-hidden">
              {structured.workedExample.steps.map((st) => (
                <div key={st.stepNumber} className="relative pl-0 pr-6 border-r-2 border-primary-400 space-y-2 min-w-0">
                  <div className="absolute -right-2.5 top-0 w-5 h-5 rounded-full bg-primary-600 text-white flex items-center justify-center text-xs font-bold">
                    {st.stepNumber}
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="font-bold text-slate-800 text-sm">
                      <MathMarkdown inline content={st.action} />
                    </span>
                    <span className="text-xs text-primary-700 bg-primary-50 px-2 py-0.5 rounded-full font-medium">
                      لماذا؟ <MathMarkdown inline content={st.why} />
                    </span>
                  </div>
                  <div className={cn("p-3 bg-white rounded-lg border border-slate-200 text-sm overflow-x-auto text-slate-900 rtl", readingMathSpacing)}>
                    <MathMarkdown mathOnlyDisplay content={st.math} />
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between gap-3 flex-wrap">
              <span className="text-xs font-bold text-emerald-800">الناتج النهائي:</span>
              <div className="font-bold text-emerald-900 text-sm">
                <MathMarkdown inline content={ensureLatexDelimited(structured.workedExample.result, false)} />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stage G: أخطاء شائعة */}
      {structured?.commonMistakes && structured.commonMistakes.length > 0 && (
        <Card className="border-rose-200 bg-rose-50/30">
          <CardContent className="p-6 md:p-7 space-y-4">
            <div className="flex items-center gap-2 text-rose-900 font-bold font-cairo text-lg">
              <AlertTriangle className="w-5 h-5 text-rose-600" />
              المرحلة السادسة: أخطاء شائعة (انتبه: الطلاب يقعون هنا عادة)
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {structured.commonMistakes.map((mistake, idx) => (
                <div key={idx} className="p-4 rounded-xl bg-white border border-rose-100 shadow-sm space-y-2">
                  <div className="flex items-start gap-2 text-rose-700 text-xs font-bold">
                    <X className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>الخطأ الشائع: <MathMarkdown inline content={mistake.mistake} /></span>
                  </div>
                  <div className="flex items-start gap-2 text-emerald-700 text-xs font-bold">
                    <Check className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                    <span>التصحيح: <MathMarkdown inline content={mistake.correction} /></span>
                  </div>
                  <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                    💡 <strong className="text-slate-700">نصيحة الامتحان:</strong> <MathMarkdown inline content={mistake.tip} />
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 🇮🇶 Real Ministerial Questions linked to this Lesson */}
      {(activeTab === 'all' || activeTab === 'ministerial') && (
        <Card className="border-emerald-200 bg-gradient-to-br from-emerald-50/40 via-white to-emerald-50/20 shadow-xs">
          <CardContent className="p-6 md:p-8 space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-emerald-100 pb-3">
              <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-lg">
                <ShieldAlert className="w-5 h-5 text-emerald-700" />
                الوزاريات المرتبطة بهذا الدرس (حقيقية وموثقة)
              </div>
              <span className="text-xs bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full font-bold">
                {ministerialQuestions.length} أسئلة وزارية معتمدة
              </span>
            </div>

            {ministerialQuestions.length === 0 ? (
              <div className="p-6 text-center text-slate-500 bg-white rounded-xl border border-slate-200 text-xs">
                لا توجد أسئلة وزارية مخصصة لهذا الدرس حالياً في قاعدة البيانات. يمكنك استعراض كافة الوزاريات من بنك الأسئلة.
              </div>
            ) : (
              <div className="space-y-4">
                {ministerialQuestions.map((q) => {
                  const isExpanded = expandedSolutions[q.id];
                  return (
                    <div key={q.id} className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <span className="bg-emerald-700 text-white text-xs font-bold px-2.5 py-0.5 rounded-full">
                            🇮🇶 وزاري {q.sourceYear || 'العراق'} - {q.sourceRound === 'first' ? 'الدور الأول' : q.sourceRound === 'second' ? 'الدور الثاني' : 'الدور التكميلي'}
                          </span>
                          <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-medium">
                            {q.topic}
                          </span>
                        </div>
                        <span className="text-[11px] text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full font-bold">
                          ✓ سؤال وزاري رسمي موثق
                        </span>
                      </div>

                      {/* Question Text */}
                      <div className="text-sm text-slate-900 font-medium leading-relaxed rtl pt-1">
                        <MathMarkdown content={q.questionText} className="prose-sm" />
                      </div>

                      {/* Toggle Model Solution */}
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between flex-wrap gap-2">
                        <button
                          onClick={() => toggleMinisterialSolution(q)}
                          disabled={Boolean(loadingSolutions[q.id])}
                          className="text-xs font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 transition-colors"
                        >
                          {loadingSolutions[q.id] ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                          {isExpanded ? 'إخفاء الحل النموذجي' : 'عرض الحل الوزاري النموذجي'}
                        </button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openAiTutorWithPrompt(`اشرح لي بالتفصيل خطوات حل هذا السؤال الوزاري (${q.sourceYear || ''}): ${q.questionText}`)}
                          className="text-xs text-primary-600 hover:bg-primary-50 gap-1"
                        >
                          <Bot className="w-3.5 h-3.5" /> اسأل المعلم الذكي عن هذا السؤال
                        </Button>
                      </div>

                      {isExpanded && (
                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2 text-xs text-slate-800 rtl">
                          <span className="font-bold text-slate-900 block">خطوات الحل النموذجي:</span>
                          <MathMarkdown content={String(q.solution || q.correctAnswer || '')} className="prose-sm" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ⏱️ "Before the Exam in 5 Minutes" Flash Cards linked to this Lesson */}
      {(activeTab === 'all' || activeTab === 'flashcards') && (
        <Card className="border-amber-200 bg-gradient-to-br from-amber-50/50 via-white to-orange-50/20 shadow-xs">
          <CardContent className="p-6 md:p-8 space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-amber-100 pb-3">
              <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-lg">
                <Zap className="w-5 h-5 text-amber-600 fill-amber-600" />
                قبل الامتحان بـ 5 دقائق (بطاقات مصورة ذكية للدرس)
              </div>
              <Link to="/student/flashcards">
                <Button size="sm" className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold gap-1">
                  فتح استوديو المراجعة السريعة <ExternalLink className="w-3.5 h-3.5" />
                </Button>
              </Link>
            </div>

            {flashcards.length === 0 ? (
              <div className="p-6 text-center text-slate-500 bg-white rounded-xl border border-slate-200 text-xs space-y-3">
                <p>لا توجد بطاقات خاصة بهذا الدرس حالياً. يمكنك تصفح بطاقات بقية الفصول.</p>
                <Link to="/student/flashcards">
                  <Button variant="outline" size="sm" className="text-xs">تصفح بطاقات المراجعة السريعة</Button>
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {flashcards.map((card) => (
                  <div key={card.id} className="bg-white p-4 rounded-xl border border-amber-200 shadow-xs space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-amber-900 bg-amber-100 px-2 py-0.5 rounded">
                        {card.topic}
                      </span>
                      {card.priority === 'high' && (
                        <span className="text-[10px] bg-red-100 text-red-700 font-bold px-2 py-0.5 rounded">
                          أولوية قصوى
                        </span>
                      )}
                    </div>

                    <h4 className="font-bold text-sm text-slate-900 font-cairo">
                      {card.aiExplanation?.simplifiedTitle || card.title}
                    </h4>

                    {/* Teacher Image Preview */}
                    <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center max-h-48">
                      <img 
                        src={card.originalImageUrl} 
                        alt={card.title} 
                        className="max-h-48 object-contain"
                      />
                    </div>

                    {card.aiExplanation && (
                      <div className="space-y-1.5 text-xs">
                        <div className="p-2 bg-red-50 text-red-900 rounded border border-red-100">
                          <span className="font-bold">⚠️ لماذا خطأ: </span>
                          {card.aiExplanation.whyIsItWrong}
                        </div>
                        <div className="p-2 bg-amber-50 text-amber-900 rounded border border-amber-200 font-bold">
                          <span>🧠 القاعدة الذهبية: </span>
                          {card.aiExplanation.whatToRemember}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Stage H: جرب بنفسك (سؤال تطبيقي فوري) */}
      {(activeTab === 'all' || activeTab === 'quiz') && structured?.tryYourself && (
        <Card className="border-emerald-200 bg-emerald-50/20">
          <CardContent className="p-4 sm:p-6 md:p-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 pb-3">
              <div className="flex items-center gap-2 text-emerald-900 font-bold font-cairo text-base sm:text-lg min-w-0">
                <HelpCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>المرحلة السابعة: جرب بنفسك (تطبيق فوري)</span>
              </div>
              <span className="text-xs bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full font-bold shrink-0">
                تفاعل مباشر
              </span>
            </div>

            <div className="text-sm sm:text-base text-slate-900 font-medium rtl">
              <MathMarkdown content={structured.tryYourself.questionText} className="prose-sm" />
            </div>

            {/* Options */}
            {structured.tryYourself.options && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {structured.tryYourself.options.map((opt, idx) => {
                  const isSelected = tryAnswer === opt;
                  const isCorrect = opt === structured.tryYourself!.correctAnswer;
                  let cls = "border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/30";
                  if (trySubmitted) {
                    if (isCorrect) cls = "border-emerald-500 bg-emerald-50 text-emerald-900 font-bold";
                    else if (isSelected && !isCorrect) cls = "border-rose-500 bg-rose-50 text-rose-900";
                    else cls = "border-slate-200 opacity-50";
                  } else if (isSelected) {
                    cls = "border-emerald-500 bg-emerald-50/80 font-bold ring-1 ring-emerald-500";
                  }

                  return (
                    <div 
                      key={idx}
                      onClick={() => !trySubmitted && setTryAnswer(opt)}
                      className={cn("p-3.5 rounded-xl border-2 transition-all cursor-pointer flex items-center justify-between", cls)}
                    >
                      <span className="text-sm"><MathMarkdown inline content={opt} /></span>
                      {trySubmitted && isCorrect && <CheckCircle className="w-4 h-4 text-emerald-600" />}
                      {trySubmitted && isSelected && !isCorrect && <X className="w-4 h-4 text-rose-600" />}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center gap-3 pt-3 flex-wrap">
              {!trySubmitted ? (
                <Button 
                  onClick={() => setTrySubmitted(true)} 
                  disabled={!tryAnswer}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-6"
                >
                  تحقق من إجابتي
                </Button>
              ) : (
                <div className="text-xs font-bold text-slate-800">
                  {tryAnswer === structured.tryYourself.correctAnswer ? (
                    <span className="text-emerald-700 flex items-center gap-1">
                      <CheckCircle className="w-4 h-4" /> إجابة صحيحة! أحسنت الفهم.
                    </span>
                  ) : (
                    <span className="text-rose-700 flex items-center gap-1">
                      <X className="w-4 h-4" /> إجابة خاطئة. راجع التلميح والشرح أدناه.
                    </span>
                  )}
                </div>
              )}

              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => setTryShowHint(!tryShowHint)}
                className="text-xs text-amber-700 border-amber-200 hover:bg-amber-50 gap-1"
              >
                <Lightbulb className="w-3.5 h-3.5" /> {tryShowHint ? 'إخفاء التلميح' : 'أريد تلميحاً'}
              </Button>
            </div>

            {tryShowHint && (
              <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900">
                💡 <strong className="font-bold">تلميح: </strong> <MathMarkdown inline content={structured.tryYourself.hint} />
              </div>
            )}

            {trySubmitted && (
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700">
                <strong className="text-slate-900">الشرح: </strong> <MathMarkdown inline content={structured.tryYourself.explanation} />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Stage I: تحقق من فهمك (Mini Quiz) */}
      {(activeTab === 'all' || activeTab === 'quiz') && structured?.miniQuiz && structured.miniQuiz.length > 0 && (
        <Card className="border-indigo-200">
          <CardContent className="p-4 sm:p-6 md:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
              <div className="flex items-center gap-2 text-slate-900 font-bold font-cairo text-base sm:text-lg min-w-0">
                <CheckCircle className="w-5 h-5 text-indigo-600 shrink-0" />
                <span>المرحلة الثامنة: تحقق من فهمك (Mini Quiz)</span>
              </div>
              <span className="text-xs text-indigo-700 font-bold bg-indigo-50 px-2.5 py-1 rounded-full shrink-0">
                {structured.miniQuiz.length} أسئلة سريعة
              </span>
            </div>

            <div className="space-y-6">
              {structured.miniQuiz.map((q, qIdx) => {
                const isSub = quizSubmitted[qIdx];
                const selected = quizAnswers[qIdx];
                const isCorrect = selected === q.correctAnswer;

                return (
                  <div key={qIdx} className="p-5 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-700 text-xs flex items-center justify-center font-bold shrink-0">
                        {qIdx + 1}
                      </span>
                      <MathMarkdown inline content={q.questionText} />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {q.options.map((opt, oIdx) => {
                        const isThisSelected = selected === opt;
                        let cls = "border-slate-200 hover:border-indigo-300";
                        if (isSub) {
                          if (opt === q.correctAnswer) cls = "border-emerald-500 bg-emerald-50 text-emerald-900 font-bold";
                          else if (isThisSelected) cls = "border-rose-500 bg-rose-50 text-rose-900";
                          else cls = "border-slate-100 opacity-50";
                        } else if (isThisSelected) {
                          cls = "border-indigo-500 bg-indigo-50 font-bold text-indigo-900";
                        }

                        return (
                          <button
                            key={oIdx}
                            onClick={() => !isSub && setQuizAnswers(prev => ({ ...prev, [qIdx]: opt }))}
                            className={cn("p-3 rounded-lg border text-right text-xs transition-all flex items-center justify-between", cls)}
                          >
                            <span><MathMarkdown inline content={opt} /></span>
                            {isSub && opt === q.correctAnswer && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      {!isSub ? (
                        <Button 
                          size="sm"
                          disabled={!selected}
                          onClick={() => setQuizSubmitted(prev => ({ ...prev, [qIdx]: true }))}
                          className="text-xs"
                        >
                          تأكيد الإجابة
                        </Button>
                      ) : (
                        <span className={cn("text-xs font-bold", isCorrect ? "text-emerald-700" : "text-rose-700")}>
                          {isCorrect ? '✓ إجابة صحيحة' : <>✗ الإجابة الصحيحة هي: <MathMarkdown inline content={q.correctAnswer} /></>}
                        </span>
                      )}
                    </div>

                    {isSub && q.explanation && (
                      <div className="text-xs text-slate-600 pt-2 border-t border-slate-100">
                        <MathMarkdown content={q.explanation} className="prose-xs" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stage J: إذا لم تفهم: زر بارز للاستعانة بالمعلم الذكي */}
      <Card className="border-indigo-200 bg-gradient-to-r from-indigo-900 to-slate-900 text-white">
        <CardContent className="p-6 md:p-8 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="space-y-2 text-center sm:text-right">
            <div className="inline-flex items-center gap-2 text-xs font-bold px-3 py-1 rounded-full bg-primary-500/20 text-primary-300 border border-primary-500/30">
              <Bot className="w-3.5 h-3.5" /> هل لا زلت تواجه صعوبة في فهم الدرس؟
            </div>
            <h3 className="text-xl font-bold font-cairo">
              المعلم الذكي جاهز لإعادة شرح أي فكرة بأسلوب مختلف
            </h3>
            <p className="text-slate-300 text-xs sm:text-sm max-w-xl">
              يمكنك طلب شرح أبسط، أمثلة بديلة، أو تدريب سقراطي يوجهك لاكتشاف الفكرة خطوة بخطوة.
            </p>
          </div>
          <Button 
            size="lg"
            onClick={() => openAiTutorWithPrompt(`أنا لم أفهم درس (${lesson.title}) بشكل كامل. يرجى شرحه لي بطريقة مبسطة جداً مع مثال ملموس خطوة بخطوة.`)}
            className="bg-primary-500 hover:bg-primary-600 text-white gap-2 shrink-0 text-sm shadow-lg shadow-primary-500/30"
          >
            <Sparkles className="w-4 h-4" />
            اشرح لي بطريقة أبسط الآن
          </Button>
        </CardContent>
      </Card>

      {/* Completion Button */}
      <div className="flex flex-col items-center gap-3 pt-6">
        <Button 
          size="lg" 
          onClick={handleComplete}
          disabled={isCompleted}
          className={cn(
            "w-full sm:w-auto px-12 h-14 text-base font-bold gap-3 shadow-lg shadow-primary-500/20",
            isCompleted && "bg-success-600 hover:bg-success-700 shadow-success-500/20 opacity-100"
          )}
        >
          <CheckCircle className="w-5 h-5" />
          {isCompleted ? 'لقد أتممت هذا الدرس بنجاح!' : 'إكمال الدرس والانتقال للتدريب التكيفي'}
        </Button>
        <Link to="/student/questions">
          <span className="text-xs text-slate-500 hover:text-primary-600 underline">
            الانتقال مباشرة لحل أسئلة بنك الأسئلة والوزاريات حول هذا الموضوع ←
          </span>
        </Link>
      </div>

      {/* Floating / Contextual AI Teacher Drawer */}
      {isAiDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-left duration-200">
            {/* Drawer Header */}
            <div className="p-4 pt-safe border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-primary-100 text-primary-700 flex items-center justify-center font-bold shrink-0">
                  <Bot className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-slate-900 font-cairo truncate">معلّم مِعيار الذكي للدرس</h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    سياق الدرس: {lesson.title}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setIsAiDrawerOpen(false)}
                aria-label="إغلاق الدردشة"
                className="w-11 h-11 rounded-xl hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Socratic Mode Switch & Quick Action Chips */}
            <div className="p-3 bg-primary-50/60 border-b border-primary-100 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-primary-900 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-primary-600" /> النمط السقراطي (التوجيه بدون إعطاء الحل)
                </span>
                <button 
                  onClick={() => setIsSocraticMode(!isSocraticMode)}
                  className={cn(
                    "text-[10px] font-bold px-2.5 py-1 rounded-full transition-all",
                    isSocraticMode ? "bg-primary-600 text-white" : "bg-white text-slate-600 border border-slate-200"
                  )}
                >
                  {isSocraticMode ? 'مفعّل' : 'معطّل'}
                </button>
              </div>

              {/* Quick contextual chips */}
              <div className="flex gap-1.5 overflow-x-auto pb-1 text-xs">
                {[
                  "اشرح بطريقة أبسط",
                  "أعطني مثالاً مشابهاً",
                  "لماذا استخدمنا هذا القانون؟",
                  "اختبرني بسؤال سريع",
                  "راجع معي القوانين"
                ].map((chip, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleSendAiMessage(chip)}
                    className="whitespace-nowrap px-2.5 py-1 bg-white border border-primary-200 text-primary-800 rounded-full hover:bg-primary-50 text-[11px] transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {aiChatMessages.length === 0 ? (
                <div className="text-center py-16 text-slate-400 space-y-3">
                  <Bot className="w-12 h-12 mx-auto text-primary-300" />
                  <p className="text-sm font-medium text-slate-700">أنا معلّم مِعيار المخصص لهذا الدرس.</p>
                  <p className="text-xs max-w-xs mx-auto">
                    اضغط على أي زر مساعدة بالأعلى أو اكتب سؤالك بالأسفل لأساعدك على الفهم.
                  </p>
                </div>
              ) : (
                aiChatMessages.map((msg, idx) => (
                  <div key={idx} className={cn("flex flex-col", msg.role === 'user' ? "items-start" : "items-end")}>
                    <div className={cn(
                      "p-3.5 rounded-2xl text-xs sm:text-sm max-w-[90%] leading-relaxed",
                      msg.role === 'user' 
                        ? "bg-primary-600 text-white rounded-br-none" 
                        : "bg-slate-100 text-slate-800 rounded-bl-none border border-slate-200"
                    )}>
                      <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
                        {msg.content}
                      </ReactMarkdown>
                    </div>
                  </div>
                ))
              )}
              {isAiTyping && (
                <div className="flex items-center gap-2 text-primary-600 text-xs p-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> المعلم الذكي يكتب الشرح...
                </div>
              )}
            </div>

            {/* Input area */}
            <div className="p-3 pb-safe border-t border-slate-200 bg-white">
              <form 
                onSubmit={(e) => { e.preventDefault(); handleSendAiMessage(); }} 
                className="flex gap-2"
              >
                <input 
                  type="text" 
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  placeholder="اسأل المعلم الذكي عن أي نقطة في الدرس..."
                  disabled={isAiTyping}
                  className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[44px] border border-slate-200 rounded-xl text-base sm:text-sm focus:border-primary-500 focus:outline-none"
                />
                <Button type="submit" disabled={isAiTyping || !aiInput.trim()} className="px-4 min-h-[44px] shrink-0">
                  <Send className="w-4 h-4 rtl:-scale-x-100" />
                </Button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
