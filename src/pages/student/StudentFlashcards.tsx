import React, { useState, useEffect } from 'react';
import { useAuthStore } from '../../store/authStore';
import { useTranslation, getLocalizedField } from '../../i18n';
import { flashcardService } from '../../services/flashcardService';
import { curriculumService } from '../../services/curriculumService';
import { mistakeService } from '../../services/mistakeService';
import { masteryService } from '../../services/masteryService';
import { Flashcard, FlashcardReview, Chapter, StudentMistakeRecord } from '../../types';
import { 
  Zap, 
  Sparkles, 
  AlertTriangle, 
  CheckCircle2, 
  RotateCcw, 
  ChevronRight, 
  ChevronLeft, 
  Bot, 
  Lightbulb, 
  HelpCircle, 
  Filter, 
  Maximize2, 
  Eye, 
  EyeOff, 
  BookOpen, 
  Target, 
  Loader2,
  Clock,
  ShieldAlert,
  Send
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

type ReviewMode = 'blitz_5' | 'rapid_10' | 'deep_15';
type FilterType = 'mistakes' | 'priority' | 'all' | 'needs_review';

export function StudentFlashcards() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const [allCards, setAllCards] = useState<Flashcard[]>([]);
  const [filteredCards, setFilteredCards] = useState<Flashcard[]>([]);
  const [reviews, setReviews] = useState<Record<string, FlashcardReview>>({});
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filters
  const [selectedMode, setSelectedMode] = useState<ReviewMode>('blitz_5');
  const [filterType, setFilterType] = useState<FilterType>('all');
  const [selectedChapterId, setSelectedChapterId] = useState<string>('');

  // Active Deck State
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showExplanation, setShowExplanation] = useState(true);
  const [showFullScreenImage, setShowFullScreenImage] = useState(false);

  // In-Card AI Interaction Drawer / Panel
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiActiveAction, setAiActiveAction] = useState<string | null>(null);
  const [aiResponse, setAiResponse] = useState<string | null>(null);
  const [customQuestion, setCustomQuestion] = useState('');

  // Session Stats
  const [sessionCompleted, setSessionCompleted] = useState(false);
  const [masteredCount, setMasteredCount] = useState(0);

  // Real student learning signals
  const [studentMistakes, setStudentMistakes] = useState<StudentMistakeRecord[]>([]);
  const [weakTopicsList, setWeakTopicsList] = useState<string[]>([]);
  const [isPersonalized, setIsPersonalized] = useState(false);

  useEffect(() => {
    loadData();
  }, [user]);

  async function loadData() {
    setIsLoading(true);
    try {
      const [cardsData, chaptersData] = await Promise.all([
        flashcardService.getFlashcards({ status: 'published' }),
        curriculumService.getChapters()
      ]);
      setAllCards(cardsData);
      setChapters(chaptersData);

      if (user) {
        const [reviewsMap, mistakesData, weakTopics] = await Promise.all([
          flashcardService.getStudentReviews(user.uid),
          mistakeService.getStudentMistakes(user.uid, false),
          masteryService.getWeakTopics(user.uid)
        ]);
        setReviews(reviewsMap);
        setStudentMistakes(mistakesData);
        const weakList = weakTopics.map(w => w.topic.toLowerCase());
        setWeakTopicsList(weakList);
        setIsPersonalized(mistakesData.length > 0 || weakTopics.length > 0);
      }
    } catch (err) {
      console.error('Error loading flashcards:', err);
    } finally {
      setIsLoading(false);
    }
  }

  // Filter and prepare deck with strict real-data prioritization
  useEffect(() => {
    let result = [...allCards];

    // Chapter filter
    if (selectedChapterId) {
      result = result.filter(c => c.chapterId === selectedChapterId);
    }

    // Filter type
    if (filterType === 'priority') {
      result = result.filter(c => c.priority === 'high');
    } else if (filterType === 'needs_review') {
      result = result.filter(c => reviews[c.id]?.needsReview);
    } else if (filterType === 'mistakes') {
      const mistakeTopics = new Set(studentMistakes.map(m => m.topic.toLowerCase()));
      result = result.filter(c => 
        (c.topic && mistakeTopics.has(c.topic.toLowerCase())) ||
        studentMistakes.some(m => m.chapterId && m.chapterId === c.chapterId)
      );
    }

    // Sort by pedagogical priority:
    // 1. Verified mistakes topics (+100)
    // 2. Weak topics (+50)
    // 3. Delayed reviews (+30)
    // 4. Unmastered (+20)
    // 5. Admin priority
    result.sort((a, b) => {
      const aTopic = (a.topic || '').toLowerCase();
      const bTopic = (b.topic || '').toLowerCase();

      const aIsMistake = studentMistakes.some(m => (m.topic && m.topic.toLowerCase() === aTopic) || (m.chapterId && m.chapterId === a.chapterId)) ? 100 : 0;
      const bIsMistake = studentMistakes.some(m => (m.topic && m.topic.toLowerCase() === bTopic) || (m.chapterId && m.chapterId === b.chapterId)) ? 100 : 0;

      const aIsWeak = weakTopicsList.includes(aTopic) ? 50 : 0;
      const bIsWeak = weakTopicsList.includes(bTopic) ? 50 : 0;

      const aNeedsReview = reviews[a.id]?.needsReview ? 30 : 0;
      const bNeedsReview = reviews[b.id]?.needsReview ? 30 : 0;

      const aMastered = reviews[a.id]?.mastered ? -20 : 0;
      const bMastered = reviews[b.id]?.mastered ? -20 : 0;

      const pRank: Record<string, number> = { high: 5, medium: 2, low: 0 };
      const aPrio = pRank[a.priority] || 0;
      const bPrio = pRank[b.priority] || 0;

      const aScore = aIsMistake + aIsWeak + aNeedsReview + aMastered + aPrio;
      const bScore = bIsMistake + bIsWeak + bNeedsReview + bMastered + bPrio;

      return bScore - aScore;
    });

    // Apply Mode Limit
    if (selectedMode === 'blitz_5') {
      result = result.slice(0, 6);
    } else if (selectedMode === 'rapid_10') {
      result = result.slice(0, 12);
    } else {
      result = result.slice(0, 20);
    }

    setFilteredCards(result);
    setCurrentIndex(0);
    setSessionCompleted(false);
    setAiResponse(null);
    setAiActiveAction(null);
  }, [allCards, reviews, studentMistakes, weakTopicsList, selectedChapterId, filterType, selectedMode]);

  const currentCard = filteredCards[currentIndex];

  const handleNext = () => {
    setAiResponse(null);
    setAiActiveAction(null);
    if (currentIndex < filteredCards.length - 1) {
      setCurrentIndex(prev => prev + 1);
    } else {
      setSessionCompleted(true);
    }
  };

  const handlePrev = () => {
    setAiResponse(null);
    setAiActiveAction(null);
    if (currentIndex > 0) {
      setCurrentIndex(prev => prev - 1);
    }
  };

  const handleMarkReview = async (mastered: boolean) => {
    if (!currentCard || !user) return;
    try {
      await flashcardService.recordReview(user.uid, currentCard.id, mastered);
      setReviews(prev => ({
        ...prev,
        [currentCard.id]: {
          id: `${user.uid}_${currentCard.id}`,
          studentId: user.uid,
          flashcardId: currentCard.id,
          mastered,
          needsReview: !mastered,
          reviewedAt: new Date().toISOString(),
          reviewCount: (prev[currentCard.id]?.reviewCount || 0) + 1
        }
      }));

      if (mastered) {
        setMasteredCount(c => c + 1);
      }
      handleNext();
    } catch (e) {
      console.error(e);
    }
  };

  const handleAiAction = async (action: 'explain_more' | 'give_example' | 'test_me' | 'similar_trap' | 'custom_question') => {
    if (!currentCard) return;
    setIsAiLoading(true);
    setAiActiveAction(action);
    try {
      const res = await flashcardService.interactWithCard({
        cardTitle: currentCard.title,
        topic: currentCard.topic,
        whyIsItWrong: currentCard.aiExplanation?.whyIsItWrong,
        howToAvoid: currentCard.aiExplanation?.howToAvoid,
        whatToRemember: currentCard.aiExplanation?.whatToRemember,
        action,
        studentQuestion: action === 'custom_question' ? customQuestion : undefined
      });
      setAiResponse(res.reply);
      if (action === 'custom_question') {
        setCustomQuestion('');
      }
    } catch (err: any) {
      setAiResponse(err.message || (isEn ? 'Could not reach AI Tutor' : 'تعذر الاتصال بالمعلم الذكي'));
    } finally {
      setIsAiLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <Loader2 className="w-10 h-10 animate-spin text-amber-500 mb-4" />
        <p className="text-slate-600 font-medium">{isEn ? 'Preparing pre-exam flashcards...' : 'جاري تجهيز بطاقات قبل الامتحان...'}</p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-red-500 text-white rounded-2xl p-6 sm:p-8 shadow-xl shadow-orange-500/10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div>
          <div className="inline-flex items-center gap-2 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold mb-3">
            <Zap className="w-4 h-4 text-yellow-200 fill-yellow-200" />
            {isEn ? 'Rapid Visual Review' : 'نظام المراجعة البصرية الفائقة'}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold font-cairo">{isEn ? '5 Minutes Before the Exam' : 'قبل الامتحان بـ 5 دقائق'}</h1>
          <p className="text-amber-100 text-sm sm:text-base mt-2 max-w-xl">
            {isEn
              ? 'Smart visual flashcards highlighting ministerial traps, key warnings, and golden rules to remember.'
              : 'بطاقات مصورة ذكية تركز على الأخطاء الوزارية القاتلة، التحذيرات الحاسمة، والقواعد الذهبية التي يجب أن تتذكرها قبل دخول القاعة الامتحانية.'}
          </p>
        </div>

        {/* Quick Mode Buttons */}
        <div className="bg-black/20 backdrop-blur-md p-1.5 rounded-xl flex flex-wrap items-center gap-1 w-full md:w-auto">
          <button
            onClick={() => setSelectedMode('blitz_5')}
            className={cn(
              "flex-1 md:flex-none min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5",
              selectedMode === 'blitz_5' ? "bg-white text-orange-600 shadow" : "text-white/80 hover:bg-white/10"
            )}
          >
            <Zap className="w-4 h-4" />
            {isEn ? '5 min' : '5 دقائق'}
          </button>
          <button
            onClick={() => setSelectedMode('rapid_10')}
            className={cn(
              "flex-1 md:flex-none min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5",
              selectedMode === 'rapid_10' ? "bg-white text-orange-600 shadow" : "text-white/80 hover:bg-white/10"
            )}
          >
            <Clock className="w-4 h-4" />
            {isEn ? '10 min' : '10 دقائق'}
          </button>
          <button
            onClick={() => setSelectedMode('deep_15')}
            className={cn(
              "flex-1 md:flex-none min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5",
              selectedMode === 'deep_15' ? "bg-white text-orange-600 shadow" : "text-white/80 hover:bg-white/10"
            )}
          >
            <BookOpen className="w-4 h-4" />
            {isEn ? '15 min' : '15 دقيقة'}
          </button>
        </div>
      </div>

      {/* Control Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-500 flex items-center gap-1">
            <Filter className="w-3.5 h-3.5" /> {isEn ? 'Filter:' : 'الفرز:'}
          </span>
          <button
            onClick={() => setFilterType('all')}
            className={cn(
              "min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all",
              filterType === 'all' ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            )}
          >
            {isEn ? 'All' : 'الكل'} ({allCards.length})
          </button>
          <button
            onClick={() => setFilterType('priority')}
            className={cn(
              "min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1",
              filterType === 'priority' ? "bg-red-600 text-white" : "bg-red-50 text-red-700 hover:bg-red-100"
            )}
          >
            <ShieldAlert className="w-3.5 h-3.5" /> {isEn ? 'Top priority' : 'أولوية قصوى'}
          </button>
          <button
            onClick={() => setFilterType('needs_review')}
            className={cn(
              "min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1",
              filterType === 'needs_review' ? "bg-amber-600 text-white" : "bg-amber-50 text-amber-700 hover:bg-amber-100"
            )}
          >
            <RotateCcw className="w-3.5 h-3.5" /> {isEn ? 'Needs review' : 'تحتاج مراجعة'}
          </button>
          {studentMistakes.length > 0 && (
            <button
              onClick={() => setFilterType('mistakes')}
              className={cn(
                "min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1",
                filterType === 'mistakes' ? "bg-rose-600 text-white" : "bg-rose-50 text-rose-700 hover:bg-rose-100"
              )}
            >
              <AlertTriangle className="w-3.5 h-3.5" /> {isEn ? 'My mistakes' : 'أخطائي المسجلة'} ({studentMistakes.length})
            </button>
          )}
        </div>

        {/* Chapter selector */}
        <select
          value={selectedChapterId}
          onChange={(e) => setSelectedChapterId(e.target.value)}
          className="w-full sm:w-auto min-h-[44px] h-11 text-base sm:text-sm border border-slate-200 rounded-xl px-3 py-1.5 bg-slate-50 text-slate-700 focus:ring-2 focus:ring-amber-500 focus:outline-none"
        >
          <option value="">{isEn ? 'All chapters' : 'جميع الفصول'}</option>
          {chapters.map(ch => (
            <option key={ch.id} value={ch.id}>{getLocalizedField(ch.title, ch.titleEn, language)}</option>
          ))}
        </select>
      </div>

      {/* Real Data Transparency Banner */}
      {isPersonalized ? (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
          <div className="flex items-start sm:items-center gap-2 font-bold min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              {isEn
                ? `Personalized review: prioritized by your recorded mistakes (${studentMistakes.length}) and weak topics.`
                : `جلسة مراجعة مخصصة لبياناتك: تم ترتيب البطاقات بأولوية أخطائك المؤكدة من الأستاذ (${studentMistakes.length}) وموضوعاتك الضعيفة.`}
            </span>
          </div>
          <span className="bg-emerald-200/60 px-2 py-0.5 rounded font-bold text-[10px] shrink-0">{isEn ? 'Personalized' : 'مخصصة لك'}</span>
        </div>
      ) : (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-slate-500 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              {isEn
                ? 'Official ministerial review cards (no personal mistakes logged yet for prioritization).'
                : 'بطاقات المراجعة العامة الوزارية المعتمدة من إدارة المنهج (لا توجد أخطاء مسجلة أو بيانات كافية لتخصيص البطاقات).'}
            </span>
          </div>
          <span className="bg-slate-200 px-2 py-0.5 rounded font-bold text-[10px] shrink-0">{isEn ? 'General' : 'مراجعة عامة'}</span>
        </div>
      )}

      {/* Main Flash Card View */}
      {filteredCards.length === 0 ? (
        <Card className="text-center py-16">
          <CardContent className="space-y-4">
            <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto">
              <Zap className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-bold font-cairo text-slate-800">{isEn ? 'No cards in this filter right now' : 'لا توجد بطاقات في هذا التصنيف حالياً'}</h3>
            <p className="text-slate-500 max-w-md mx-auto text-sm">
              {isEn ? 'Choose another filter or click "All" to view every available card.' : 'اختر تصنيفاً آخر أو اضغط على "الكل" لعرض جميع بطاقات المراجعة السريعة المتاحة.'}
            </p>
            <Button onClick={() => { setFilterType('all'); setSelectedChapterId(''); }} variant="outline">
              {isEn ? 'Show all cards' : 'عرض كل البطاقات'}
            </Button>
          </CardContent>
        </Card>
      ) : sessionCompleted ? (
        /* Completion Screen */
        <Card className="border-2 border-emerald-500 bg-gradient-to-b from-emerald-50 to-white text-center py-12 px-6">
          <CardContent className="space-y-6 max-w-lg mx-auto">
            <div className="w-20 h-20 bg-emerald-500 text-white rounded-full flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/30">
              <CheckCircle2 className="w-10 h-10" />
            </div>
            <h2 className="text-2xl sm:text-3xl font-black font-cairo text-slate-900">
              {isEn ? 'Great job! Rapid review completed 🎉' : 'أحسنت! أتممت جلسة المراجعة السريعة بنجاح 🎉'}
            </h2>
            <p className="text-slate-600">
              {isEn
                ? `You reviewed ${filteredCards.length} key mistake alerts and golden rules. Keep them in mind during your exam!`
                : `راجعت ${filteredCards.length} بطاقة من أهم الأخطاء والتنبيهات الامتحانية. تذكر هذه الملاحظات جيداً أثناء الحل!`}
            </p>
            <div className="flex justify-center gap-4">
              <Button 
                onClick={() => {
                  setCurrentIndex(0);
                  setSessionCompleted(false);
                }}
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2 font-bold px-6"
              >
                <RotateCcw className="w-4 h-4" /> {isEn ? 'Review again' : 'إعادة المراجعة'}
              </Button>
              <Button 
                onClick={() => {
                  setSelectedMode('rapid_10');
                  setCurrentIndex(0);
                  setSessionCompleted(false);
                }}
                variant="outline"
                className="gap-2 font-bold"
              >
                {isEn ? 'Expand session (10 min)' : 'توسيع الجلسة (10 دقائق)'}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {/* Progress Indicator */}
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{isEn ? `Card ${currentIndex + 1} of ${filteredCards.length}` : `بطاقة ${currentIndex + 1} من ${filteredCards.length}`}</span>
            <span className="text-amber-600">{Math.round(((currentIndex + 1) / filteredCards.length) * 100)}% {isEn ? 'complete' : 'مكتمل'}</span>
          </div>
          <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
            <div 
              className="bg-gradient-to-r from-amber-500 to-orange-500 h-full transition-all duration-300 rounded-full"
              style={{ width: `${((currentIndex + 1) / filteredCards.length) * 100}%` }}
            />
          </div>

          {/* Card Frame */}
          <Card className="overflow-hidden border-2 border-slate-200 shadow-xl bg-white rounded-2xl">
            {/* Card Header Tag */}
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-3">
                <span className="bg-amber-500 text-black px-2.5 py-0.5 rounded-full text-xs font-black flex items-center gap-1">
                  <Zap className="w-3 h-3 fill-black" /> {currentCard.topic}
                </span>
                {currentCard.priority === 'high' && (
                  <span className="bg-red-500 text-white px-2.5 py-0.5 rounded-full text-xs font-bold flex items-center gap-1">
                    <ShieldAlert className="w-3 h-3" /> {isEn ? 'Top priority' : 'أولوية قصوى'}
                  </span>
                )}
                {reviews[currentCard.id]?.mastered && (
                  <span className="bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full text-xs font-medium flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> {isEn ? 'Mastered' : 'تم الإتقان'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-400">
                <button
                  onClick={() => setShowExplanation(!showExplanation)}
                  className="hover:text-white flex items-center gap-1 transition-colors px-2 py-1 rounded bg-slate-800"
                >
                  {showExplanation ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showExplanation ? (isEn ? 'Hide notes' : 'إخفاء الشرح') : (isEn ? 'Show notes' : 'إظهار الشرح')}
                </button>
              </div>
            </div>

            <CardContent className="p-4 sm:p-6 space-y-6">
              {/* Card Title & Simplified Rule */}
              <div className="space-y-1">
                <h2 className="text-xl sm:text-2xl font-black font-cairo text-slate-900 flex items-center gap-2">
                  {currentCard.aiExplanation?.simplifiedTitle || currentCard.title}
                </h2>
                {currentCard.aiExplanation?.shortExplanation && (
                  <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
                    {currentCard.aiExplanation.shortExplanation}
                  </p>
                )}
              </div>

              {/* Original Teacher Image Display (100% Intact) */}
              <div className="relative rounded-xl border border-slate-200 bg-slate-50 p-2 overflow-hidden group">
                <div className="absolute top-3 end-3 z-10">
                  <button
                    onClick={() => setShowFullScreenImage(true)}
                    className="p-1.5 bg-black/60 hover:bg-black text-white rounded-lg backdrop-blur-md transition-all opacity-80 hover:opacity-100"
                    title={isEn ? 'View full size' : 'تكبير الصورة بالحجم الكامل'}
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex justify-center items-center max-h-[300px] sm:max-h-[380px] overflow-hidden rounded-lg bg-slate-900/5">
                  <img 
                    src={currentCard.originalImageUrl} 
                    alt={currentCard.title}
                    className="max-h-[280px] sm:max-h-[360px] object-contain rounded-lg shadow-sm"
                    loading="lazy"
                  />
                </div>
                <div className="mt-2 text-center text-xs text-slate-400 font-medium">
                  📸 {isEn ? 'Verified teacher visual note' : 'الصورة الأصلية المعتمدة من أستاذ المادة'}
                </div>
              </div>

              {/* Explanations & Golden Rules */}
              {showExplanation && currentCard.aiExplanation && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Why Is It Wrong */}
                  <div className="p-4 rounded-xl bg-red-50/80 border border-red-200/70 space-y-1.5">
                    <div className="text-xs font-black text-red-700 uppercase tracking-wider flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-red-600" />
                      {isEn ? 'Why is this wrong?' : 'لماذا هذا خطأ؟'}
                    </div>
                    <p className="text-slate-800 text-sm leading-relaxed">
                      {currentCard.aiExplanation.whyIsItWrong}
                    </p>
                  </div>

                  {/* How To Avoid */}
                  <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200/70 space-y-1.5">
                    <div className="text-xs font-black text-emerald-700 uppercase tracking-wider flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      {isEn ? 'How to avoid it?' : 'كيف أتجنبه؟'}
                    </div>
                    <p className="text-slate-800 text-sm leading-relaxed">
                      {currentCard.aiExplanation.howToAvoid}
                    </p>
                  </div>

                  {/* What To Remember Golden Rule */}
                  <div className="md:col-span-2 p-4 rounded-xl bg-amber-50 border-2 border-amber-300 space-y-1.5">
                    <div className="text-xs font-black text-amber-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Zap className="w-4 h-4 text-amber-600 fill-amber-600" />
                      {isEn ? 'Golden rule to remember' : 'ماذا أتذكر في الامتحان؟ (القاعدة الذهبية)'}
                    </div>
                    <div className="text-slate-900 font-bold text-base font-cairo">
                      {currentCard.aiExplanation.whatToRemember}
                    </div>
                  </div>
                </div>
              )}

              {/* In-Card Interactive AI Tutor Actions */}
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <div className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
                  <Bot className="w-4 h-4 text-primary-600" />
                  {isEn ? 'Ask Miyar AI Tutor about this card:' : 'اسأل معلّم مِعيار الذكي حول هذه البطاقة:'}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleAiAction('explain_more')}
                    disabled={isAiLoading}
                    className={cn("min-h-[40px] text-xs font-bold gap-1.5", aiActiveAction === 'explain_more' && "border-primary-500 bg-primary-50")}
                  >
                    <Lightbulb className="w-3.5 h-3.5 text-amber-500" /> {isEn ? 'Explain more' : 'اشرح لي أكثر'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleAiAction('give_example')}
                    disabled={isAiLoading}
                    className={cn("min-h-[40px] text-xs font-bold gap-1.5", aiActiveAction === 'give_example' && "border-primary-500 bg-primary-50")}
                  >
                    <BookOpen className="w-3.5 h-3.5 text-blue-500" /> {isEn ? 'Give example' : 'أعطني مثالاً'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleAiAction('test_me')}
                    disabled={isAiLoading}
                    className={cn("min-h-[40px] text-xs font-bold gap-1.5", aiActiveAction === 'test_me' && "border-primary-500 bg-primary-50")}
                  >
                    <Target className="w-3.5 h-3.5 text-emerald-500" /> {isEn ? 'Test me' : 'اختبرني'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleAiAction('similar_trap')}
                    disabled={isAiLoading}
                    className={cn("min-h-[40px] text-xs font-bold gap-1.5", aiActiveAction === 'similar_trap' && "border-primary-500 bg-primary-50")}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-red-500" /> {isEn ? 'Similar trap?' : 'فخ مشابه؟'}
                  </Button>
                </div>

                {/* AI Loading State */}
                {isAiLoading && (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-3">
                    <Loader2 className="w-5 h-5 animate-spin text-primary-600" />
                    <span className="text-xs font-medium text-slate-600">{isEn ? 'AI Tutor is preparing the answer...' : 'المعلم الذكي يجهز الإجابة الدقيقة...'}</span>
                  </div>
                )}

                {/* AI Response Display */}
                {aiResponse && !isAiLoading && (
                  <div className="p-4 bg-gradient-to-r from-primary-50/50 to-amber-50/30 border border-primary-200 rounded-xl space-y-2 animate-fadeIn">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-primary-700">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-primary-600" /> {isEn ? 'AI Tutor response:' : 'إجابة المعلم الذكي:'}
                      </span>
                      <button 
                        onClick={() => setAiResponse(null)}
                        className="text-slate-400 hover:text-slate-600 text-xs min-h-[32px] px-2"
                      >
                        {isEn ? 'Close' : 'إغلاق'}
                      </button>
                    </div>
                    <div className="text-sm text-slate-800 leading-relaxed font-cairo">
                      <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                        {aiResponse}
                      </ReactMarkdown>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>

            {/* Bottom Actions Bar */}
            <div className="bg-slate-50 border-t border-slate-200 p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <Button
                  onClick={() => handleMarkReview(true)}
                  className="min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-2 flex-1 sm:flex-none"
                >
                  <CheckCircle2 className="w-4 h-4" /> {isEn ? 'Mastered it' : 'أتقنتها'}
                </Button>
                <Button
                  onClick={() => handleMarkReview(false)}
                  variant="outline"
                  className="min-h-[44px] border-amber-400 text-amber-800 hover:bg-amber-50 font-bold gap-2 flex-1 sm:flex-none"
                >
                  <RotateCcw className="w-4 h-4 text-amber-600" /> {isEn ? 'Review again' : 'أحتاج مراجعتها'}
                </Button>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                <Button
                  onClick={handlePrev}
                  disabled={currentIndex === 0}
                  variant="outline"
                  size="sm"
                  className="min-h-[44px] gap-1 text-xs flex-1 sm:flex-none"
                >
                  <ChevronRight className="w-4 h-4 ltr:rotate-180" /> {isEn ? 'Previous' : 'السابق'}
                </Button>
                <Button
                  onClick={handleNext}
                  className="min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white gap-1 text-xs font-bold flex-1 sm:flex-none"
                  size="sm"
                >
                  {currentIndex === filteredCards.length - 1 ? (isEn ? 'Finish' : 'إنهاء الجلسة') : (isEn ? 'Next' : 'التالي')}
                  <ChevronLeft className="w-4 h-4 ltr:rotate-180" />
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Full Screen Image Modal */}
      {showFullScreenImage && currentCard && (
        <div 
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer"
          onClick={() => setShowFullScreenImage(false)}
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <img 
              src={currentCard.originalImageUrl} 
              alt={currentCard.title}
              className="max-h-[85vh] w-auto rounded-xl shadow-2xl object-contain"
            />
            <div className="absolute top-4 end-4 bg-black/60 text-white text-xs px-3 py-1 rounded-full">
              {isEn ? 'Click anywhere to close ✕' : 'اضغط في أي مكان للإغلاق ✕'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
