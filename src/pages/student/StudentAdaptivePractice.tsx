import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  adaptivePracticeService,
  AdaptiveSessionState,
  StudentAcademicProfile,
} from '../../services/adaptivePracticeService';
import { curriculumService } from '../../services/curriculumService';
import { questionBankService } from '../../services/questionBankService';
import { mistakeService } from '../../services/mistakeService';
import { aiLearningService } from '../../services/aiLearningService';
import { cortexProfileService } from '../../services/cortexProfileService';
import { mapToSkillNodes } from '../../lib/cortex/knowledgeGraph';
import type { StudentCognitiveProfile, ZpdRecommendation } from '../../lib/cortex/neuralEngine';
import { Chapter, CommonMistakeGuidanceItem, Difficulty, Question } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { useTranslation, getLocalizedField } from '../../i18n';
import {
  ArrowRight,
  Award,
  Bot,
  CheckCircle,
  Eye,
  GraduationCap,
  Lightbulb,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Target,
  XCircle,
  Zap,
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { MathMarkdown } from '../../components/ui/MathMarkdown';

type PracticeQuestion = Question & {
  isAiGenerated?: boolean;
  mistakeTrap?: string;
};

export function StudentAdaptivePractice() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';

  const [profile, setProfile] = useState<StudentAcademicProfile | null>(null);
  const [cortexProfile, setCortexProfile] = useState<StudentCognitiveProfile | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [allQuestions, setAllQuestions] = useState<PracticeQuestion[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState<string>('all');
  const [selectedTopic, setSelectedTopic] = useState<string>('all');
  const [prioritizeWeakTopics, setPrioritizeWeakTopics] = useState<boolean>(true);

  const [currentQuestion, setCurrentQuestion] = useState<PracticeQuestion | null>(null);
  const [answeredIds, setAnsweredIds] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);

  const [sessionState, setSessionState] = useState<AdaptiveSessionState>({
    topic: 'رياضيات السادس الإعدادي',
    currentDifficulty: 'medium',
    currentStreak: 0,
    totalAnswered: 0,
    correctCount: 0,
    wrongCount: 0,
    history: [],
  });

  // Current question attempt interaction
  const [selectedAnswer, setSelectedAnswer] = useState<string>('');
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  const [hintText, setHintText] = useState<string | null>(null);
  const [isHintLoading, setIsHintLoading] = useState(false);
  const [diagnosisText, setDiagnosisText] = useState<string | null>(null);
  const [isGeneratingCustom, setIsGeneratingCustom] = useState(false);

  const filteredPool = useMemo(() => {
    return allQuestions.filter((q) => {
      if (selectedChapterId !== 'all' && q.chapterId !== selectedChapterId) return false;
      if (selectedTopic !== 'all' && q.topic !== selectedTopic) return false;
      return true;
    });
  }, [allQuestions, selectedChapterId, selectedTopic]);

  const availableTopics = useMemo(() => {
    const set = new Set<string>();
    allQuestions.forEach((q) => {
      if (selectedChapterId === 'all' || q.chapterId === selectedChapterId) {
        if (q.topic) set.add(q.topic);
      }
    });
    return Array.from(set);
  }, [allQuestions, selectedChapterId]);

  const matchZpdTarget = (
    question: PracticeQuestion | null,
    activeCortex: StudentCognitiveProfile | null
  ): ZpdRecommendation | null => {
    if (!question || !activeCortex?.focusTopics?.length) return null;
    const mappedIds = new Set(
      mapToSkillNodes({
        chapterId: question.chapterId,
        topic: question.topic,
        text: question.questionText,
      })
        .slice(0, 3)
        .map((n) => n.id)
    );
    if (mappedIds.size === 0) return null;
    return activeCortex.focusTopics.find((t) => mappedIds.has(t.skillId)) || null;
  };

  const selectSmartQuestion = (
    poolSource: PracticeQuestion[],
    nextState: AdaptiveSessionState,
    nextAnswered: Set<string>,
    useWeakPriority: boolean,
    academicProf: StudentAcademicProfile | null,
    activeCortex: StudentCognitiveProfile | null
  ): PracticeQuestion | null => {
    const zpdTargets = activeCortex?.focusTopics || [];
    const mergedPreferredTopics = Array.from(
      new Set([
        ...(academicProf?.weakTopics || []),
        ...zpdTargets.slice(0, 3).map((t) => t.chapterTitleAr),
        ...zpdTargets.slice(0, 3).map((t) => t.titleAr),
      ])
    );

    if (useWeakPriority && zpdTargets.length > 0) {
      const unasked = poolSource.filter((q) => !nextAnswered.has(q.id));
      const zpdCandidates = unasked.filter((q) => Boolean(matchZpdTarget(q, activeCortex)));
      if (zpdCandidates.length > 0) {
        return adaptivePracticeService.selectNextQuestion(zpdCandidates, nextState, nextAnswered, {
          preferredTopics: mergedPreferredTopics,
          prioritizeWeakTopics: true,
        });
      }
    }

    return adaptivePracticeService.selectNextQuestion(poolSource, nextState, nextAnswered, {
      preferredTopics: mergedPreferredTopics,
      prioritizeWeakTopics: useWeakPriority,
    });
  };

  useEffect(() => {
    let active = true;
    async function init() {
      setIsLoading(true);
      try {
        const [studentProfile, loadedCortex, loadedChapters, loadedQuestions] = await Promise.all([
          user?.uid
            ? adaptivePracticeService.getStudentAcademicProfile(user.uid)
            : Promise.resolve(null),
          user?.uid ? cortexProfileService.getMyCortexProfile() : Promise.resolve(null),
          curriculumService.getChapters(false).catch(() => []),
          adaptivePracticeService.getQuestionsForTopic(),
        ]);

        if (!active) return;

        setProfile(studentProfile);
        setCortexProfile(loadedCortex);
        setChapters(loadedChapters);
        setAllQuestions(loadedQuestions);

        const initialDifficulty: Difficulty =
          studentProfile?.recommendedDifficulty || 'medium';
        const initialState: AdaptiveSessionState = {
          topic:
            studentProfile?.weakTopics?.[0] ||
            loadedCortex?.focusTopics?.[0]?.chapterTitleAr ||
            'رياضيات السادس الإعدادي',
          currentDifficulty: initialDifficulty,
          currentStreak: 0,
          totalAnswered: 0,
          correctCount: 0,
          wrongCount: 0,
          history: [],
        };
        setSessionState(initialState);

        if (loadedQuestions.length > 0) {
          const firstQ = selectSmartQuestion(
            loadedQuestions,
            initialState,
            new Set(),
            true,
            studentProfile,
            loadedCortex
          );
          setCurrentQuestion(firstQ);
        }
      } catch (err) {
        console.error('Adaptive init error:', err);
      } finally {
        if (active) setIsLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [user?.uid]);

  const pickQuestionFromFiltered = (
    poolSource: PracticeQuestion[],
    nextState: AdaptiveSessionState,
    nextAnswered: Set<string>,
    useWeakPriority: boolean
  ) => {
    return selectSmartQuestion(
      poolSource,
      nextState,
      nextAnswered,
      useWeakPriority,
      profile,
      cortexProfile
    );
  };

  const activeZpdMatch = useMemo(
    () => matchZpdTarget(currentQuestion, cortexProfile),
    [currentQuestion, cortexProfile]
  );

  const handleFilterChange = (
    nextChapterId: string,
    nextTopic: string,
    nextWeakPriority: boolean
  ) => {
    setSelectedChapterId(nextChapterId);
    setSelectedTopic(nextTopic);
    setPrioritizeWeakTopics(nextWeakPriority);

    const nextPool = allQuestions.filter((q) => {
      if (nextChapterId !== 'all' && q.chapterId !== nextChapterId) return false;
      if (nextTopic !== 'all' && q.topic !== nextTopic) return false;
      return true;
    });

    const q = pickQuestionFromFiltered(nextPool, sessionState, answeredIds, nextWeakPriority);
    setCurrentQuestion(q);
    setSelectedAnswer('');
    setIsSubmitted(false);
    setIsCorrect(null);
    setHintText(null);
    setDiagnosisText(null);
  };

  const handleCheckAnswer = async () => {
    if (!currentQuestion || !user) return;
    if (!selectedAnswer && currentQuestion.questionType !== 'essay') return;

    setIsChecking(true);
    try {
      let correct = false;
      let updatedQuestion: PracticeQuestion = currentQuestion;

      if (currentQuestion.isAiGenerated) {
        const norm = (v: string) => String(v || '').trim().toLowerCase();
        correct = norm(selectedAnswer) === norm(String(currentQuestion.correctAnswer || ''));
      } else if (currentQuestion.questionType === 'essay') {
        const revealed = await questionBankService.revealSolution(currentQuestion.id);
        updatedQuestion = {
          ...currentQuestion,
          correctAnswer: revealed.correctAnswer,
          acceptedAnswers: revealed.acceptedAnswers,
          solution: revealed.solution || '',
          explanation: revealed.explanation || '',
          commonMistakeGuidance: revealed.commonMistakeGuidance || [],
        };
        // Essay questions are revealed for guided self-evaluation unless the student explicitly checks
        setCurrentQuestion(updatedQuestion);
        setIsSubmitted(true);
        setIsCorrect(null);
        setIsChecking(false);
        return;
      } else {
        const checkRes = await questionBankService.checkAnswer(currentQuestion.id, {
          userAnswer: selectedAnswer,
          timeSpent: 30,
        });

        correct = checkRes.isCorrect;
        updatedQuestion = {
          ...currentQuestion,
          correctAnswer: checkRes.correctAnswer,
          acceptedAnswers: checkRes.acceptedAnswers,
          solution: checkRes.solution || '',
          explanation: checkRes.explanation || '',
          commonMistakeGuidance: checkRes.commonMistakeGuidance || [],
        };
        setAllQuestions((prev) =>
          prev.map((q) => (q.id === updatedQuestion.id ? updatedQuestion : q))
        );
      }

      setCurrentQuestion(updatedQuestion);
      setIsCorrect(correct);
      setIsSubmitted(true);

      const { nextDifficulty, newStreak } = adaptivePracticeService.computeNextDifficulty(
        sessionState.currentDifficulty,
        correct,
        sessionState.currentStreak
      );

      setSessionState((prev) => ({
        ...prev,
        currentDifficulty: nextDifficulty,
        currentStreak: newStreak,
        totalAnswered: prev.totalAnswered + 1,
        correctCount: correct ? prev.correctCount + 1 : prev.correctCount,
        wrongCount: !correct ? prev.wrongCount + 1 : prev.wrongCount,
        history: [
          ...prev.history,
          {
            questionId: currentQuestion.id,
            isCorrect: correct,
            difficulty: currentQuestion.difficulty || 'medium',
          },
        ],
      }));

      if (!currentQuestion.isAiGenerated) {
        if (!correct) {
          const rec = await mistakeService.recordMistake(
            user.uid,
            updatedQuestion,
            selectedAnswer
          );
          setDiagnosisText(rec.diagnosis);
        } else {
          await mistakeService.resolveMistake(user.uid, currentQuestion.id);
        }
      }
    } catch (e) {
      console.error('Adaptive check answer error:', e);
    } finally {
      setIsChecking(false);
    }
  };

  const handleEssaySelfAssess = async (selfCorrect: boolean) => {
    if (!currentQuestion || !user) return;
    setIsCorrect(selfCorrect);

    const { nextDifficulty, newStreak } = adaptivePracticeService.computeNextDifficulty(
      sessionState.currentDifficulty,
      selfCorrect,
      sessionState.currentStreak
    );

    setSessionState((prev) => ({
      ...prev,
      currentDifficulty: nextDifficulty,
      currentStreak: newStreak,
      totalAnswered: prev.totalAnswered + 1,
      correctCount: selfCorrect ? prev.correctCount + 1 : prev.correctCount,
      wrongCount: !selfCorrect ? prev.wrongCount + 1 : prev.wrongCount,
      history: [
        ...prev.history,
        {
          questionId: currentQuestion.id,
          isCorrect: selfCorrect,
          difficulty: currentQuestion.difficulty || 'medium',
        },
      ],
    }));

    if (!currentQuestion.isAiGenerated) {
      if (!selfCorrect) {
        const rec = await mistakeService.recordMistake(
          user.uid,
          currentQuestion,
          selectedAnswer || 'مراجعة الحل المقالي'
        );
        setDiagnosisText(rec.diagnosis);
      } else {
        await mistakeService.resolveMistake(user.uid, currentQuestion.id);
      }
    }
  };

  const handleNextQuestion = () => {
    if (!currentQuestion) return;
    const newAnswered = new Set(answeredIds);
    newAnswered.add(currentQuestion.id);
    setAnsweredIds(newAnswered);

    const nextQ = pickQuestionFromFiltered(
      filteredPool,
      sessionState,
      newAnswered,
      prioritizeWeakTopics
    );
    setCurrentQuestion(nextQ);
    setSelectedAnswer('');
    setIsSubmitted(false);
    setIsCorrect(null);
    setHintText(null);
    setDiagnosisText(null);
  };

  const handleRestartSession = () => {
    const emptyAnswered = new Set<string>();
    setAnsweredIds(emptyAnswered);
    const resetState: AdaptiveSessionState = {
      topic: profile?.weakTopics?.[0] || 'رياضيات السادس الإعدادي',
      currentDifficulty: profile?.recommendedDifficulty || 'medium',
      currentStreak: 0,
      totalAnswered: 0,
      correctCount: 0,
      wrongCount: 0,
      history: [],
    };
    setSessionState(resetState);
    setCurrentQuestion(
      pickQuestionFromFiltered(filteredPool, resetState, emptyAnswered, prioritizeWeakTopics)
    );
    setSelectedAnswer('');
    setIsSubmitted(false);
    setIsCorrect(null);
    setHintText(null);
    setDiagnosisText(null);
  };

  const handleGeneratePersonalizedQuestion = async () => {
    setIsGeneratingCustom(true);
    try {
      const targetTopic =
        selectedTopic !== 'all'
          ? selectedTopic
          : profile?.weakTopics?.[0] || 'التفاضل والتكامل والأعداد المركبة';
      const targetDiff: 'easy' | 'medium' | 'hard' =
        sessionState.currentDifficulty === 'easy' ||
        sessionState.currentDifficulty === 'hard'
          ? sessionState.currentDifficulty
          : 'medium';

      const generated = await aiLearningService.generateQuestion({
        topic: targetTopic,
        difficulty: targetDiff,
        focusArea:
          profile?.academicTier === 'foundation'
            ? 'الأساسيات ومعالجة أخطاء الإشارات والخطوات الأولى'
            : profile?.academicTier === 'advanced'
            ? 'أفكار وزارية متقدمة ومتعددة الخطوات'
            : 'تثبيت المهارة المنهجية والوزارية',
      });

      const adaptedQ: PracticeQuestion = {
        id: generated.id || `ai_${Date.now()}`,
        questionText: generated.questionText,
        questionType: 'multiple_choice',
        options: generated.options || [],
        correctAnswer: generated.correctAnswer,
        solution: generated.solution,
        explanation: generated.explanation,
        hints: generated.hints || [],
        topic: generated.topic || targetTopic,
        difficulty: targetDiff,
        tags: [targetTopic, 'مولد لمستواك'],
        isMinisterial: false,
        status: 'published',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        isAiGenerated: true,
        mistakeTrap: generated.mistakeTrap,
        commonMistakeGuidance: generated.mistakeTrap
          ? [
              {
                severity: 'intermediate',
                title: 'تنبيه خطأ شائع في هذا النمط',
                wrongPattern: generated.mistakeTrap,
                whyStudentsFallForIt: 'التسرع في الحسابات أو الخلط بين القواعد المتشابهة.',
                correctionGuide: generated.explanation || generated.solution,
              },
            ]
          : undefined,
      };

      setCurrentQuestion(adaptedQ);
      setSelectedAnswer('');
      setIsSubmitted(false);
      setIsCorrect(null);
      setHintText(null);
      setDiagnosisText(null);
    } catch (err) {
      console.error('Custom AI question generation error:', err);
    } finally {
      setIsGeneratingCustom(false);
    }
  };

  const handleRequestHint = async () => {
    if (!currentQuestion) return;
    setIsHintLoading(true);
    try {
      const res = await aiLearningService.getProgressiveHint({
        questionText: currentQuestion.questionText,
        topic: currentQuestion.topic,
        hintLevel: 1,
      });
      setHintText(res.hintText);
    } catch (e) {
      console.error(e);
    } finally {
      setIsHintLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
      </div>
    );
  }

  const difficultyLabels: Record<string, string> = {
    easy: isEn ? 'Easy (Foundations)' : 'سهل (بناء الأساس)',
    medium: isEn ? 'Medium (Curriculum)' : 'متوسط (منهجي وزاري)',
    hard: isEn ? 'Advanced (Traps)' : 'متقدم (تحدي وفخاخ)',
    very_hard: isEn ? 'Ministerial Challenge' : 'تحدي وزاري متقدم',
  };

  const tierMeta =
    profile?.academicTier === 'advanced'
      ? {
          title: isEn ? 'Academic Tier: Advanced' : 'المستوى الأكاديمي: متقدم',
          desc: isEn
            ? 'Your performance is strong — we serve high-level ministerial problems.'
            : 'أداؤك مستقر، يقترح لك النظام مسائل وزارية وأفكاراً عالية المستوى.',
          cls: 'bg-emerald-500/20 border-emerald-400/30 text-emerald-200',
        }
      : profile?.academicTier === 'foundation'
      ? {
          title: isEn ? 'Academic Tier: Guided Foundations' : 'المستوى الأكاديمي: تأسيسي موجّه',
          desc: isEn
            ? 'We reinforce core rules in your focus topics before moving to harder problems.'
            : 'نبدأ بتعزيز القواعد الأساسية في موضوعاتك التي تحتاج تركيزاً قبل الانتقال للأسئلة المتقدمة.',
          cls: 'bg-amber-500/20 border-amber-400/30 text-amber-200',
        }
      : {
          title: isEn ? 'Academic Tier: Growing' : 'المستوى الأكاديمي: متنامٍ (منهجي)',
          desc: isEn
            ? 'Balanced track between curriculum reinforcement and progressive ministerial questions.'
            : 'يتوازن مسارك بين التثبيت المنهجي والأسئلة الوزارية المتدرجة.',
          cls: 'bg-sky-500/20 border-sky-400/30 text-sky-200',
        };

  return (
    <div className="space-y-5 sm:space-y-6 max-w-4xl mx-auto pb-20 min-w-0">
      {/* Navigation & Header */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-primary-600 transition-colors min-h-[40px]"
        >
          <ArrowRight className="w-4 h-4 ltr:rotate-180" />
          {isEn ? 'Back' : 'العودة'}
        </button>
        <div className="text-xs font-bold text-slate-500">
          {isEn ? 'Answered:' : 'تمت الإجابة:'} {sessionState.totalAnswered}{' '}
          {isEn ? 'questions' : 'سؤال'} | {isEn ? 'Accuracy:' : 'الدقة:'}{' '}
          {sessionState.totalAnswered > 0
            ? Math.round((sessionState.correctCount / sessionState.totalAnswered) * 100)
            : 0}
          %
        </div>
      </div>

      {/* Personalized Academic Profile & Adaptive Status */}
      <div className="rtl:bg-gradient-to-l ltr:bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-4 sm:p-6 rounded-2xl text-white space-y-4 shadow-md">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-primary-400 shrink-0" />
              <h2 className="font-bold text-base sm:text-lg font-cairo">
                {isEn ? 'Adaptive Practice Track Tailored to You' : 'مسار التدريب التكيفي المخصص لمستواك'}
              </h2>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{tierMeta.desc}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto sm:shrink-0">
            <div className="flex-1 sm:flex-none text-center px-3.5 py-2 bg-white/10 rounded-xl border border-white/10">
              <div className="text-[10px] text-slate-300">{isEn ? 'Current Difficulty' : 'الصعوبة الحالية'}</div>
              <div className="text-xs sm:text-sm font-bold text-primary-300 mt-0.5">
                {difficultyLabels[sessionState.currentDifficulty] || difficultyLabels.medium}
              </div>
            </div>
            <div className="flex-1 sm:flex-none text-center px-3.5 py-2 bg-white/10 rounded-xl border border-white/10">
              <div className="text-[10px] text-slate-300">{isEn ? 'Streak' : 'سلسلة النجاح'}</div>
              <div className="text-xs sm:text-sm font-bold text-amber-300 flex items-center justify-center gap-1 mt-0.5">
                <Zap className="w-4 h-4 fill-amber-400 text-amber-400" />{' '}
                {sessionState.currentStreak}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('px-2.5 py-1 rounded-lg border font-bold inline-flex items-center gap-1.5', tierMeta.cls)}>
              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              {tierMeta.title}
            </span>
            {profile && profile.weakTopics.length > 0 && (
              <span className="text-slate-300">
                {isEn ? 'Focus priority:' : 'أولوية التقوية:'}{' '}
                <strong className="text-white">{profile.weakTopics.slice(0, 2).join(isEn ? ', ' : '، ')}</strong>
              </span>
            )}
          </div>

          <Button
            type="button"
            size="sm"
            onClick={handleGeneratePersonalizedQuestion}
            disabled={isGeneratingCustom}
            className="w-full sm:w-auto min-h-[42px] text-xs gap-1.5 bg-white/15 hover:bg-white/25 text-white border border-white/20"
          >
            {isGeneratingCustom ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Bot className="w-3.5 h-3.5" />
            )}
            {isEn ? 'Generate tailored question' : 'توليد سؤال مخصص لمستواي'}
          </Button>
        </div>
      </div>

      {/* Topic / Chapter Filter & Weak-Topic Mode */}
      <Card className="border-slate-200">
        <CardContent className="p-3.5 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
            <select
              value={selectedChapterId}
              onChange={(e) =>
                handleFilterChange(e.target.value, 'all', prioritizeWeakTopics)
              }
              className="min-h-[44px] h-11 px-3 rounded-lg border border-slate-200 bg-white font-medium text-base sm:text-xs"
            >
              <option value="all">{isEn ? 'All chapters' : 'جميع فصول السادس الإعدادي'}</option>
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {getLocalizedField(ch.title, ch.titleEn, language)}
                </option>
              ))}
            </select>

            <select
              value={selectedTopic}
              onChange={(e) =>
                handleFilterChange(selectedChapterId, e.target.value, prioritizeWeakTopics)
              }
              className="min-h-[44px] h-11 px-3 rounded-lg border border-slate-200 bg-white font-medium text-base sm:text-xs"
            >
              <option value="all">{isEn ? 'All available topics' : 'كل الموضوعات المتاحة'}</option>
              {availableTopics.map((topic) => (
                <option key={topic} value={topic}>
                  {topic}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-2 px-3 py-2 min-h-[44px] rounded-lg bg-slate-50 border border-slate-200 cursor-pointer font-bold text-slate-700 shrink-0">
            <input
              type="checkbox"
              checked={prioritizeWeakTopics}
              onChange={(e) =>
                handleFilterChange(selectedChapterId, selectedTopic, e.target.checked)
              }
              className="w-4 h-4 rounded text-primary-600"
            />
            <Target className="w-3.5 h-3.5 text-primary-600" />
            {isEn ? 'Prioritize weak topics' : 'إعطاء الأولوية لنقاط الضعف'}
          </label>
        </CardContent>
      </Card>

      {/* Main Question Card */}
      {currentQuestion ? (
        <Card className="border-slate-200">
          <CardContent className="p-4 sm:p-6 md:p-8 space-y-5 sm:space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-slate-100 text-slate-700">
                  {getLocalizedField(currentQuestion.topic, currentQuestion.topicEn, language) || (isEn ? 'Mathematics' : 'رياضيات')}
                </span>
                {currentQuestion.isMinisterial && (
                  <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-amber-100 text-amber-800">
                    {isEn ? 'Ministerial' : 'سؤال وزاري'} {currentQuestion.sourceYear || ''}
                  </span>
                )}
                {currentQuestion.isAiGenerated && (
                  <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-indigo-100 text-indigo-800">
                    {isEn ? 'AI Tailored' : 'تدريب ذكي مخصص لمستواك'}
                  </span>
                )}
                {activeZpdMatch && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md bg-[#4D3C82]/10 border border-[#8B85C9]/30 text-[#4D3C82]">
                    <Target className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isEn
                        ? `Precision-picked to close gap: ${activeZpdMatch.titleEn}`
                        : `مختار لك بدقة لسد فجوة: ${activeZpdMatch.titleAr}`}
                    </span>
                  </span>
                )}
              </div>
              <span
                className={cn(
                  'text-xs font-bold px-3 py-1 rounded-md',
                  currentQuestion.difficulty === 'easy'
                    ? 'bg-green-100 text-green-800'
                    : currentQuestion.difficulty === 'hard' ||
                      currentQuestion.difficulty === 'very_hard'
                    ? 'bg-red-100 text-red-800'
                    : 'bg-blue-100 text-blue-800'
                )}
              >
                {isEn ? 'Difficulty:' : 'صعوبة السؤال:'}{' '}
                {currentQuestion.difficulty === 'easy'
                  ? isEn ? 'Easy' : 'سهل'
                  : currentQuestion.difficulty === 'hard' ||
                    currentQuestion.difficulty === 'very_hard'
                  ? isEn ? 'Advanced' : 'متقدم'
                  : isEn ? 'Medium' : 'متوسط'}
              </span>
            </div>

            <MathMarkdown content={getLocalizedField(currentQuestion.questionText, currentQuestion.questionTextEn, language)} className="prose-lg text-slate-900" />

            {/* Multiple Choice Options with KaTeX */}
            {currentQuestion.questionType === 'multiple_choice' &&
              Array.isArray(currentQuestion.options) &&
              currentQuestion.options.length > 0 && (
                <div className="space-y-3 pt-2">
                  {currentQuestion.options.map((opt, idx) => {
                    const isSelected = selectedAnswer === opt;
                    let cls =
                      'border-slate-200 hover:border-primary-300 hover:bg-slate-50';

                    if (isSubmitted) {
                      if (opt === currentQuestion.correctAnswer) {
                        cls = 'border-emerald-500 bg-emerald-50 text-emerald-900 font-bold';
                      } else if (isSelected && opt !== currentQuestion.correctAnswer) {
                        cls = 'border-rose-500 bg-rose-50 text-rose-900';
                      } else {
                        cls = 'border-slate-100 opacity-50';
                      }
                    } else if (isSelected) {
                      cls =
                        'border-primary-500 bg-primary-50 text-primary-900 ring-1 ring-primary-500';
                    }

                    return (
                      <div
                        key={idx}
                        onClick={() => !isSubmitted && setSelectedAnswer(opt)}
                        className={cn(
                          'p-4 rounded-xl border-2 transition-all cursor-pointer flex items-center justify-between gap-3',
                          cls
                        )}
                      >
                        <div className="text-sm font-medium">
                          <MathMarkdown inline content={opt} />
                        </div>
                        {isSubmitted && opt === currentQuestion.correctAnswer && (
                          <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                        )}
                        {isSubmitted &&
                          isSelected &&
                          opt !== currentQuestion.correctAnswer && (
                            <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                          )}
                      </div>
                    );
                  })}
                </div>
              )}

            {/* Numerical / Fill-blank Input */}
            {(currentQuestion.questionType === 'numerical' ||
              currentQuestion.questionType === 'NUMERIC' ||
              currentQuestion.questionType === 'fill_blank' ||
              currentQuestion.questionType === 'SHORT_TEXT' ||
              currentQuestion.questionType === 'definition') && (
              <div className="space-y-2 pt-2">
                <label className="text-xs font-bold text-slate-600 block">
                  {isEn ? 'Enter your final answer:' : 'أدخل الناتج النهائي:'}
                </label>
                <Input
                  value={selectedAnswer}
                  onChange={(e) => setSelectedAnswer(e.target.value)}
                  disabled={isSubmitted}
                  placeholder={isEn ? 'Write your answer here...' : 'اكتب إجابتك هنا...'}
                  className="text-sm"
                />
              </div>
            )}

            {/* Essay / Ministerial Step-by-Step Self-Study Scratchpad */}
            {currentQuestion.questionType === 'essay' && (
              <div className="space-y-2 pt-2">
                <label className="text-xs font-bold text-slate-600 block">
                  {isEn ? 'Draft your solution steps before comparing with the model answer:' : 'مسودة خطوات حلك قبل مقارنة الإجابة النموذجية:'}
                </label>
                <textarea
                  rows={4}
                  value={selectedAnswer}
                  onChange={(e) => setSelectedAnswer(e.target.value)}
                  disabled={isSubmitted}
                  placeholder={isEn ? 'Outline your steps or final answer then reveal the model solution...' : 'اكتب خلاصة خطوات حلك أو النتيجة النهائية ثم اعرض الحل النموذجي للمطابقة...'}
                  className="w-full p-3 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
            )}

            {/* Hint Box if requested */}
            {hintText && !isSubmitted && (
              <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900">
                <strong className="font-bold">{isEn ? 'Smart hint:' : 'تلميح ذكي:'}</strong>{' '}
                <MathMarkdown inline content={hintText} />
              </div>
            )}

            {/* Essay self-check buttons */}
            {isSubmitted &&
              currentQuestion.questionType === 'essay' &&
              isCorrect === null && (
                <div className="p-3.5 sm:p-4 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <span className="font-bold text-indigo-950">
                    {isEn ? 'After comparing with the model solution below, did your steps match?' : 'بعد مقارنة حلك بالحل النموذجي أدناه، هل طابقت خطواتك الحل الصحيح؟'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleEssaySelfAssess(true)}
                      className="flex-1 sm:flex-none min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                    >
                      {isEn ? 'Yes, my solution matched' : 'نعم، حلي مطابق'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleEssaySelfAssess(false)}
                      className="flex-1 sm:flex-none min-h-[44px] border-rose-300 text-rose-800 hover:bg-rose-50 text-xs"
                    >
                      {isEn ? 'I made a mistake — review' : 'وقعت في خطأ وأحتاج مراجعة'}
                    </Button>
                  </div>
                </div>
              )}

            {/* Diagnosis if wrong */}
            {isSubmitted && isCorrect === false && (
              <div className="p-4 bg-rose-50 rounded-xl border border-rose-200 space-y-2 text-xs text-rose-900">
                <div className="font-bold flex items-center gap-1.5 text-rose-800">
                  <Bot className="w-4 h-4" /> {isEn ? 'Practice track adjusted to your level:' : 'تم تعديل مسار التدريب آلياً لمستواك:'}
                </div>
                <p>
                  {diagnosisText ||
                    (isEn
                      ? 'Difficulty adjusted to reinforce the core concept before advancing.'
                      : 'تم ضبط الصعوبة لتثبيت الفكرة الأساسية قبل الانتقال إلى مسائل أعلى.')}
                </p>
                {!currentQuestion.isAiGenerated && (
                  <p className="text-slate-600">{isEn ? 'This question was saved to your mistake log.' : 'تم تدوين السؤال تلقائياً في دفتر أخطائك.'}</p>
                )}
              </div>
            )}

            {/* Solution preview on submit */}
            {isSubmitted && (
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-3">
                <div>
                  <div className="font-bold text-slate-900 mb-1">{isEn ? 'Final answer & model solution:' : 'الإجابة النهائية والحل النموذجي:'}</div>
                  <MathMarkdown
                    content={getLocalizedField(currentQuestion.solution, currentQuestion.solutionEn, language) || String(currentQuestion.correctAnswer || '')}
                    className="prose-xs"
                  />
                </div>

                {/* Tiered Common Mistake Guidance */}
                {Array.isArray(currentQuestion.commonMistakeGuidance) &&
                  currentQuestion.commonMistakeGuidance.length > 0 && (
                    <div className="border-t border-slate-200 pt-3 space-y-2">
                      <div className="font-bold text-rose-900 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-rose-600" />
                        {isEn ? 'Common mistake traps (simple → intermediate → complex):' : 'تنبيهات الأخطاء الشائعة المتوقعة (بسيط ← متوسط ← معقد):'}
                      </div>
                      <div className="space-y-2">
                        {currentQuestion.commonMistakeGuidance.map(
                          (g: CommonMistakeGuidanceItem, idx: number) => (
                            <div
                              key={idx}
                              className="p-3 rounded-lg bg-white border border-rose-200 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900">{g.title}</span>
                                <span
                                  className={cn(
                                    'px-2 py-0.5 rounded text-[10px] font-bold',
                                    g.severity === 'complex'
                                      ? 'bg-rose-100 text-rose-900'
                                      : g.severity === 'intermediate'
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-sky-100 text-sky-900'
                                  )}
                                >
                                  {g.severity === 'complex'
                                    ? isEn ? 'Complex' : 'معقد'
                                    : g.severity === 'intermediate'
                                    ? isEn ? 'Intermediate' : 'متوسط'
                                    : isEn ? 'Simple' : 'بسيط'}
                                </span>
                              </div>
                              <div className="text-rose-800">
                                <strong>{isEn ? 'Common error: ' : 'الخطأ الشائع: '}</strong>
                                <MathMarkdown inline content={g.wrongPattern} />
                              </div>
                              <div className="text-emerald-900">
                                <strong>{isEn ? 'How to fix: ' : 'التوجيه الصحيح: '}</strong>
                                <MathMarkdown inline content={g.correctionGuide} />
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  )}
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-100 flex-wrap gap-3">
              {!isSubmitted ? (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
                  <Button
                    onClick={handleCheckAnswer}
                    disabled={
                      isChecking ||
                      (!selectedAnswer && currentQuestion.questionType !== 'essay')
                    }
                    className="w-full sm:w-auto min-h-[44px] px-6 gap-1.5"
                  >
                    {isChecking ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : currentQuestion.questionType === 'essay' ? (
                      <Eye className="w-4 h-4" />
                    ) : null}
                    {currentQuestion.questionType === 'essay'
                      ? isEn ? 'Reveal model solution' : 'مراجعة الحل النموذجي'
                      : isEn ? 'Check answer' : 'تأكيد الإجابة'}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleRequestHint}
                    disabled={isHintLoading || !!hintText}
                    className="w-full sm:w-auto min-h-[44px] gap-1.5 text-xs text-amber-700 border-amber-200 hover:bg-amber-50"
                  >
                    <Lightbulb className="w-3.5 h-3.5" /> {isEn ? 'Need a hint' : 'أريد تلميحاً'}
                  </Button>
                </div>
              ) : (
                <Button
                  onClick={handleNextQuestion}
                  className="w-full sm:w-auto min-h-[44px] px-8 bg-indigo-600 hover:bg-indigo-700 text-white gap-2"
                >
                  {isEn ? 'Next adaptive question' : 'السؤال التالي في المسار التكيفي'} <ArrowRight className="w-4 h-4 ltr:rotate-180" />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-slate-200">
          <CardContent className="py-12 px-4 sm:py-16 text-center space-y-4">
            <Award className="w-12 h-12 text-primary-600 mx-auto" />
            <h3 className="text-xl font-bold text-slate-900">
              {isEn ? 'You completed this adaptive practice round!' : 'أنهيت جولة التدريب التكيفي الحالية!'}
            </h3>
            <p className="text-slate-500 text-sm max-w-md mx-auto">
              {isEn
                ? `You answered ${sessionState.totalAnswered} questions with ${sessionState.totalAnswered > 0 ? Math.round((sessionState.correctCount / sessionState.totalAnswered) * 100) : 0}% accuracy.`
                : `أجبت على ${sessionState.totalAnswered} سؤالاً بدقة ${sessionState.totalAnswered > 0 ? Math.round((sessionState.correctCount / sessionState.totalAnswered) * 100) : 0}%.`}
            </p>
            <div className="flex flex-col sm:flex-row flex-wrap justify-center gap-2.5 pt-2">
              <Button onClick={handleRestartSession} className="w-full sm:w-auto min-h-[44px] gap-1.5">
                <RotateCcw className="w-4 h-4" />
                {isEn ? 'New round' : 'جولة جديدة'}
              </Button>
              <Button
                variant="outline"
                onClick={handleGeneratePersonalizedQuestion}
                disabled={isGeneratingCustom}
                className="w-full sm:w-auto min-h-[44px] gap-1.5"
              >
                {isGeneratingCustom ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {isEn ? 'Generate tailored question' : 'توليد سؤال جديد لمستواي'}
              </Button>
              <Button variant="outline" onClick={() => navigate('/student/mistakes')} className="w-full sm:w-auto min-h-[44px]">
                {isEn ? 'Review mistake log' : 'مراجعة دفتر الأخطاء'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
