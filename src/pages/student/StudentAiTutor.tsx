import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import { useAuthStore } from '../../store/authStore';
import { getStudentPersona } from '../../lib/genderPersona';
import { useTranslation } from '../../i18n';
import {
  aiTutorService,
  AiConversation,
  AiMessage,
  EducationalContextPayload,
  GraphSpec,
  TeachingMode,
  TutorContextResponse,
  WhiteboardCommand,
} from '../../services/aiTutorService';
import { cortexTelemetry } from '../../services/cortexTelemetry';
import { classifyAiTopicCluster, inferPrimarySkillId } from '../../lib/cortex/knowledgeGraph';
import { CurriculumContextSelector } from '../../components/ai-tutor/CurriculumContextSelector';
import { MathEquationEditor } from '../../components/ai-tutor/MathEquationEditor';
import { DigitalWhiteboard } from '../../components/ai-tutor/DigitalWhiteboard';
import { FunctionGrapher } from '../../components/ai-tutor/FunctionGrapher';
import { TutorPracticePanel } from '../../components/ai-tutor/TutorPracticePanel';
import { Button } from '../../components/ui/Button';
import {
  Bot,
  Send,
  Sparkles,
  BookOpen,
  Lightbulb,
  AlertTriangle,
  ThumbsUp,
  ThumbsDown,
  ImagePlus,
  Mic,
  MicOff,
  Volume2,
  Presentation,
  LineChart,
  Target,
  Calculator,
  MessageSquarePlus,
  Trash2,
  ShieldCheck,
  FlaskConical,
  SlidersHorizontal,
  X,
  CheckCircle2,
  Brain,
  User as UserIcon,
} from 'lucide-react';

type WorkspaceTool = 'none' | 'whiteboard' | 'grapher' | 'practice' | 'equation';

export function StudentAiTutor() {
  const { user } = useAuthStore();
  const { t, language } = useTranslation();
  const isEn = language === 'en';
  const [searchParams] = useSearchParams();
  const persona = useMemo(
    () => getStudentPersona(user?.gender, user?.fullName, language),
    [user?.gender, user?.fullName, language]
  );

  const teachingModes = useMemo<Array<{ id: TeachingMode; label: string; desc: string }>>(
    () => [
      { id: 'socratic', label: isEn ? 'Socratic' : 'سقراطي', desc: isEn ? 'Guided hints that lead you to the answer' : 'تدرج وتلميحات تقودك للحل' },
      { id: 'simple', label: isEn ? 'Simple' : 'مبسط', desc: isEn ? 'Step-by-step from basics with easy examples' : 'شرح من الصفر بأمثلة سهلة' },
      { id: 'detailed', label: isEn ? 'Detailed' : 'تفصيلي', desc: isEn ? 'Formula then full substitution steps' : 'قانون ثم تعويض خطوة بخطوة' },
      { id: 'advanced', label: isEn ? 'Ministerial' : 'وزاري متقدم', desc: isEn ? 'Exam traps and edge cases' : 'فخاخ وزارية وحالات خاصة' },
      { id: 'mistake_check', label: isEn ? 'Check Step' : 'فحص خطوة', desc: isEn ? 'Diagnose mistakes in your work' : 'تشخيص أخطاء حلك بدقة' },
      { id: 'experiment', label: isEn ? 'Experiment' : 'تجربة علمية', desc: isEn ? 'Tools, observation, and conclusion' : 'أدوات ومشاهدة واستنتاج' },
    ],
    [isEn]
  );

  // Conversations & Messages
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [currentConvId, setCurrentConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, 'helpful' | 'unhelpful'>>({});

  // Context, Learning Memory, Quota
  const [tutorCtxData, setTutorCtxData] = useState<TutorContextResponse | null>(null);
  const [eduContext, setEduContext] = useState<EducationalContextPayload>({
    countryId: 'iq',
    countryName: 'العراق',
    systemId: 'iq-public',
    systemName: 'التعليم العام الحكومي',
    stageId: 'iq-stage-preparatory',
    stageName: 'المرحلة الإعدادية',
    gradeId: 'iq-grade-12',
    gradeName: 'السادس الإعدادي (البكالوريا الوزارية)',
    branchId: 'iq-branch-scientific',
    branchName: 'الفرع العلمي',
    subjectId: 'iq-g12-sci-math',
    subjectName: 'الرياضيات (السادس العلمي)',
  });

  // Composer & Modes
  const [teachingMode, setTeachingMode] = useState<TeachingMode>('socratic');
  const [activeTool, setActiveTool] = useState<WorkspaceTool>('none');
  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // Interactive Boards state
  const [activeWhiteboardCmds, setActiveWhiteboardCmds] = useState<WhiteboardCommand[]>([]);
  const [activeGraphSpec, setActiveGraphSpec] = useState<GraphSpec | null>(null);
  const [prefilledStepCheck, setPrefilledStepCheck] = useState('');

  // Multimodal: Image + Voice
  const [attachedImage, setAttachedImage] = useState<{ dataUrl: string; mimeType: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [speakingMsgIdx, setSpeakingMsgIdx] = useState<number | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const topicTurnCountsRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!user) return;
    loadInitialData();
  }, [user?.uid]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  async function loadInitialData() {
    try {
      const [ctxRes, convList] = await Promise.all([
        aiTutorService.getTutorContext(),
        aiTutorService.getConversations(),
      ]);
      setTutorCtxData(ctxRes);
      setConversations(convList);

      // Apply URL query deep linking from Textbook Reader, LessonView, or Curriculum Workspace
      const paramBookId = searchParams.get('textbookId');
      const paramPage = searchParams.get('page');
      const paramLessonId = searchParams.get('lessonId');
      const paramChapterId = searchParams.get('chapterId');
      const paramTopic = searchParams.get('topic');
      const paramQuestion = searchParams.get('question');

      if (paramBookId || paramLessonId || paramChapterId || paramPage || paramTopic) {
        const matchedBook = ctxRes.catalog.textbooks.find((t: any) => t.id === paramBookId);
        const matchedLesson = ctxRes.catalog.lessons.find((l: any) => l.id === paramLessonId);
        const matchedChapter = ctxRes.catalog.chapters.find(
          (c: any) => c.id === (paramChapterId || matchedLesson?.chapterId)
        );
        setEduContext((prev) => ({
          ...prev,
          textbookId: matchedBook?.id || paramBookId || prev.textbookId,
          textbookTitle: matchedBook?.title || prev.textbookTitle,
          pageNumber: paramPage ? Number(paramPage) : matchedLesson?.textbookPageStart || prev.pageNumber,
          chapterId: matchedChapter?.id || paramChapterId || prev.chapterId,
          chapterTitle: matchedChapter?.title || prev.chapterTitle,
          lessonId: matchedLesson?.id || paramLessonId || prev.lessonId,
          lessonTitle: matchedLesson?.title || paramTopic || prev.lessonTitle,
        }));
      }

      if (paramQuestion) {
        setInputValue(paramQuestion);
      }

      if (convList.length > 0 && !paramBookId && !paramLessonId && !paramTopic && !paramQuestion) {
        await selectConversation(convList[0].id);
      }
    } catch (err: any) {
      setErrorBanner(err.message || t('aiTutor.errorGeneric'));
    }
  }

  async function refreshTutorContext() {
    try {
      const ctxRes = await aiTutorService.getTutorContext();
      setTutorCtxData(ctxRes);
    } catch {
      // silent refresh
    }
  }

  async function selectConversation(convId: string) {
    setCurrentConvId(convId);
    setErrorBanner(null);
    try {
      const msgs = await aiTutorService.getMessages(convId);
      setMessages(msgs);
      const lastStructured = [...msgs].reverse().find((m) => m.structuredResponse);
      if (lastStructured?.structuredResponse?.whiteboardCommands?.length) {
        setActiveWhiteboardCmds(lastStructured.structuredResponse.whiteboardCommands);
      }
      if (lastStructured?.structuredResponse?.graphSpec) {
        setActiveGraphSpec(lastStructured.structuredResponse.graphSpec);
      }
    } catch (err: any) {
      setErrorBanner(err.message || (isEn ? 'Could not load conversation history.' : 'تعذر تحميل سجل المحادثة.'));
    }
  }

  async function handleStartNewConversation(title = isEn ? 'New study session' : 'جلسة دراسية جديدة') {
    setErrorBanner(null);
    try {
      const created = await aiTutorService.startConversation(title, eduContext);
      setConversations((prev) => [created, ...prev]);
      setCurrentConvId(created.id);
      setMessages([]);
      setActiveWhiteboardCmds([]);
      setActiveGraphSpec(null);
      return created.id;
    } catch (err: any) {
      setErrorBanner(err.message || (isEn ? 'Could not create a new chat.' : 'تعذر إنشاء محادثة جديدة.'));
      return null;
    }
  }

  async function handleDeleteConversation(convId: string, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await aiTutorService.deleteConversation(convId);
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (currentConvId === convId) {
        setCurrentConvId(null);
        setMessages([]);
      }
    } catch (err: any) {
      setErrorBanner(err.message || (isEn ? 'Could not delete conversation.' : 'تعذر حذف المحادثة.'));
    }
  }

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setErrorBanner(isEn ? 'Image size must be under 6 MB.' : 'حجم الصورة يجب أن يكون أقل من 6 ميجابايت.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachedImage({
        dataUrl: String(reader.result || ''),
        mimeType: file.type || 'image/png',
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleToggleVoiceInput = async () => {
    setErrorBanner(null);
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognitionCtor && !navigator.mediaDevices?.getUserMedia) {
      const rec = new SpeechRecognitionCtor();
      rec.lang = language === 'en' ? 'en-US' : 'ar-IQ';
      rec.interimResults = false;
      setIsRecording(true);
      rec.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) setInputValue((prev) => (prev ? `${prev} ${transcript}` : transcript));
      };
      rec.onerror = () => setIsRecording(false);
      rec.onend = () => setIsRecording(false);
      rec.start();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorBanner(t('aiTutor.voiceNotSupported'));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          try {
            const { text } = await aiTutorService.transcribeAudio(
              String(reader.result || ''),
              blob.type || 'audio/webm'
            );
            if (text) setInputValue((prev) => (prev ? `${prev} ${text}` : text));
          } catch (err: any) {
            setErrorBanner(err.message || (isEn ? 'Could not transcribe audio.' : 'تعذر تحويل الصوت إلى نص.'));
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorBanner(isEn ? 'Please allow microphone access for voice input.' : 'يرجى السماح بالوصول للميكروفون لاستخدام الإدخال الصوتي.');
    }
  };

  const handleReadAloud = async (text: string, idx: number) => {
    if (speakingMsgIdx === idx) {
      audioPlayerRef.current?.pause();
      window.speechSynthesis?.cancel();
      setSpeakingMsgIdx(null);
      return;
    }

    setSpeakingMsgIdx(idx);
    try {
      const { audioBase64, mimeType } = await aiTutorService.synthesizeSpeech(text);
      const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
      audioPlayerRef.current = audio;
      audio.onended = () => setSpeakingMsgIdx(null);
      audio.onerror = () => setSpeakingMsgIdx(null);
      await audio.play();
    } catch {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text.replace(/\$+/g, ''));
        utter.lang = language === 'en' ? 'en-US' : 'ar-SA';
        utter.onend = () => setSpeakingMsgIdx(null);
        utter.onerror = () => setSpeakingMsgIdx(null);
        window.speechSynthesis.speak(utter);
      } else {
        setSpeakingMsgIdx(null);
      }
    }
  };

  const handleSend = async (
    overrideText?: string,
    overrideMode?: TeachingMode,
    overrideImage?: { dataUrl: string; mimeType: string },
    forceFresh?: boolean
  ) => {
    const text = (overrideText ?? inputValue).trim();
    const imgToSend = overrideImage ?? attachedImage;
    if ((!text && !imgToSend) || isTyping || !user) return;

    setErrorBanner(null);
    let convId = currentConvId;
    if (!convId) {
      convId = await handleStartNewConversation(text.slice(0, 40) || (isEn ? 'Image question' : 'سؤال مصور'));
    }

    const userMessage: AiMessage = {
      role: 'user',
      content: text || (isEn ? 'I attached an image of a question or solution. Please review and explain it.' : 'أرفقت صورة لحل أو سؤال، أرجو فحصه وشرحه.'),
      hasImage: Boolean(imgToSend),
      createdAtIso: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMessage];
    setMessages(nextHistory);
    if (!overrideText) setInputValue('');
    if (!overrideImage) setAttachedImage(null);
    setIsTyping(true);

    // Emit PII-free normalized topic cluster signal (never sends raw chat text)
    const activeMode = overrideMode || teachingMode;
    const topicCluster = classifyAiTopicCluster(
      text,
      eduContext.lessonTitle,
      eduContext.chapterTitle
    );
    const prevTurns = topicTurnCountsRef.current[topicCluster] || 0;
    const turnCount = prevTurns + 1;
    topicTurnCountsRef.current[topicCluster] = turnCount;
    const confusionLevel: 1 | 2 | 3 =
      turnCount >= 3 || activeMode === 'mistake_check'
        ? 3
        : turnCount === 2 || activeMode === 'simple'
          ? 2
          : 1;
    cortexTelemetry.track('ai_tutor_topic_signal', {
      lessonId: eduContext.lessonId,
      chapterId: eduContext.chapterId,
      skillId: inferPrimarySkillId({
        chapterId: eduContext.chapterId,
        chapterTitle: eduContext.chapterTitle,
        lessonTitle: eduContext.lessonTitle,
        text,
      }),
      topicCluster,
      confusionLevel,
      teachingMode: activeMode,
    });

    try {
      const response = await aiTutorService.askTutor({
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        conversationId: convId,
        context: eduContext,
        teachingMode: overrideMode || teachingMode,
        imageBase64: imgToSend?.dataUrl,
        mimeType: imgToSend?.mimeType,
        ...(forceFresh ? { forceFresh: true } : {}),
      });

      const aiMessage: AiMessage = {
        id: response.savedMessageId,
        role: 'ai',
        content: response.answer || '',
        structuredResponse: response,
        createdAtIso: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, aiMessage]);

      if (response.whiteboardCommands?.length) {
        setActiveWhiteboardCmds(response.whiteboardCommands);
      }
      if (response.graphSpec) {
        setActiveGraphSpec(response.graphSpec);
      }
      if (response.quota && tutorCtxData) {
        setTutorCtxData({
          ...tutorCtxData,
          quota: {
            ...tutorCtxData.quota,
            used: response.quota.used,
            limit: response.quota.limit,
            remaining: response.quota.remaining,
          },
        });
      }
    } catch (err: any) {
      setErrorBanner(err.message || t('aiTutor.errorGeneric'));
    } finally {
      setIsTyping(false);
    }
  };

  const handleFeedback = async (msgId: string | undefined, rating: 'helpful' | 'unhelpful') => {
    if (!msgId || !currentConvId) return;
    setFeedbackMap((prev) => ({ ...prev, [msgId]: rating }));
    try {
      await aiTutorService.submitFeedback(currentConvId, msgId, rating);
    } catch {
      // ignore non-blocking feedback error
    }
  };

  const quota = tutorCtxData?.quota;
  const memory = tutorCtxData?.memory;
  const quotaPct = quota ? Math.min(100, Math.round((quota.used / Math.max(1, quota.limit)) * 100)) : 0;

  const starterActions = [
    { label: isEn ? 'Explain the current lesson step by step' : 'اشرح الدرس الحالي خطوة بخطوة', mode: 'detailed' as TeachingMode },
    { label: isEn ? 'Quiz my understanding interactively' : 'اختبر فهمي بسؤال منهجي تفاعلي', mode: 'socratic' as TeachingMode },
    { label: isEn ? 'Highlight ministerial traps in this topic' : 'نبّهني على الأفخاخ الوزارية في هذا الموضوع', mode: 'advanced' as TeachingMode },
    { label: isEn ? 'Walk me through a guided lab/experiment' : 'أرني خطوات تجربة علمية في هذا الفصل', mode: 'experiment' as TeachingMode },
  ];

  return (
    <div className="h-[calc(100dvh-10.5rem)] min-h-[460px] md:h-[calc(100dvh-5rem)] w-full max-w-full min-w-0 overflow-x-hidden flex flex-col lg:flex-row gap-3 sm:gap-4 font-cairo relative">
      {/* Mobile Sidebar Overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-900/45 z-40 lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Side Rail: Context Selector, Student Memory, Conversations */}
      <aside
        className={`${
          isSidebarOpen
            ? 'fixed inset-y-0 start-0 z-50 w-[86vw] max-w-80 flex rounded-none sm:rounded-e-2xl'
            : 'hidden lg:flex lg:w-80 rounded-2xl'
        } bg-white border border-slate-200 flex-col overflow-hidden shrink-0 shadow-xs`}
      >
        <div className="p-3.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => handleStartNewConversation()}
            className="flex-1 gap-1.5 text-xs min-h-[40px] h-10"
          >
            <MessageSquarePlus className="w-4 h-4" />
            {t('aiTutor.newChat')}
          </Button>
          <button
            type="button"
            onClick={() => setIsSidebarOpen(false)}
            aria-label={t('aiTutor.closeSidebar')}
            className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
          {/* Quota Meter */}
          {quota && (
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-slate-700">{isEn ? 'Daily quota' : 'الحصة اليومية'}</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {quota.used} / {quota.limit}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    quotaPct > 85 ? 'bg-rose-500' : 'bg-primary-600'
                  }`}
                  style={{ width: `${quotaPct}%` }}
                />
              </div>
              <p className="text-[10px] text-slate-500 tabular-nums">
                {t('aiTutor.quotaRemaining')}: {quota.remaining} {isEn ? 'messages' : 'رسالة'}
              </p>
            </div>
          )}

          {/* Curriculum Context Selector */}
          <div className="p-3 rounded-xl border border-slate-200 bg-white">
            <CurriculumContextSelector
              value={eduContext}
              onChange={setEduContext}
              catalog={tutorCtxData?.catalog}
              compact
            />
          </div>

          {/* Personalized Learning Memory */}
          {memory && (
            <div className="p-3 rounded-xl border border-indigo-100 bg-indigo-50/40 space-y-2.5">
              <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                    <Brain className="w-4 h-4 text-indigo-600" />
                    {t('aiTutor.memoryTitle')}
                  </span>
                  <Link to="/student/study-plan" className="text-[10px] font-bold text-primary-700 hover:underline">
                    {isEn ? 'My Study Plan' : 'خطتي الدراسية'}
                  </Link>
                </div>

                {memory.weakTopics.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold text-rose-700 block">{t('aiTutor.memoryWeaknesses')}:</span>
                    {memory.weakTopics.slice(0, 3).map((w) => (
                      <button
                        key={w.topic}
                        type="button"
                        onClick={() =>
                          handleSend(
                            isEn
                              ? `Help strengthen my understanding of (${w.topic}) since my current accuracy is ${w.accuracy}%`
                              : `قوّني في موضوع (${w.topic}) لأن دقتي الحالية ${w.accuracy}%`
                          )
                        }
                        className="w-full text-start px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-[11px] text-slate-800 flex items-center justify-between"
                      >
                        <span className="truncate">{w.topic}</span>
                        <span className="text-rose-700 font-bold tabular-nums shrink-0">{w.accuracy}%</span>
                      </button>
                    ))}
                  </div>
                )}

                {memory.recurringMistakes.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold text-amber-800 block">
                      {isEn ? 'Recurring mistakes to review:' : 'أخطاء متكررة للمراجعة:'}
                    </span>
                    {memory.recurringMistakes.slice(0, 2).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          handleSend(
                            isEn
                              ? `Review my recurring mistake in (${m.topic}) [${m.category}]: ${m.diagnosis}`
                              : `راجع معي خطئي المتكرر في (${m.topic}) من فئة (${m.category}): ${m.diagnosis}`,
                            'mistake_check'
                          )
                        }
                        className="w-full text-start px-2.5 py-1.5 rounded-lg bg-white border border-amber-200 hover:bg-amber-50 text-[11px] text-slate-700 truncate"
                      >
                        {m.topic}: {m.category}
                      </button>
                    ))}
                  </div>
                )}

                {memory.masteredTopics.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {memory.masteredTopics.slice(0, 3).map((m) => (
                      <span
                        key={m.topic}
                        className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-semibold"
                      >
                        ✓ {m.topic}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Conversations History */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-500 block">{t('aiTutor.conversations')}</span>
              {conversations.length === 0 ? (
                <p className="text-[11px] text-slate-400 py-2">{t('aiTutor.noChats')}</p>
              ) : (
                conversations.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => {
                      selectConversation(c.id);
                      setIsSidebarOpen(false);
                    }}
                    className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                      currentConvId === c.id
                        ? 'bg-primary-50 text-primary-900 font-bold border border-primary-200'
                        : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <span className="truncate flex-1">{c.title}</span>
                    <button
                      type="button"
                      aria-label={t('aiTutor.deleteChat')}
                      onClick={(e) => handleDeleteConversation(c.id, e)}
                      className="opacity-80 lg:opacity-0 lg:group-hover:opacity-100 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 transition-opacity shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>

      {/* Main Studio Area */}
      <main className="flex-1 min-w-0 w-full bg-white rounded-2xl border border-slate-200 flex flex-col overflow-hidden shadow-xs">
        {/* Top Header: Active Context + Teaching Mode + Interactive Boards */}
        <div className="border-b border-slate-200 bg-slate-50/60 px-3 sm:px-4 py-3 space-y-2.5 min-w-0 max-w-full">
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                aria-label={t('aiTutor.openSidebar')}
                className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shrink-0"
                title={t('aiTutor.openSidebar')}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
              <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                  <h1 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                    {isEn ? 'Miyar AI Tutor' : 'مُعلّم مِعيار الذكي'}
                  </h1>
                  <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md truncate max-w-[160px] sm:max-w-none">
                    {isEn ? 'Iraqi Curriculum' : eduContext.subjectName || 'المنهج العراقي'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 truncate">
                  {isEn ? '6th Preparatory • Scientific Math' : `${eduContext.gradeName} • ${eduContext.branchName}`}
                  {eduContext.lessonTitle ? ` • ${eduContext.lessonTitle}` : ''}
                  {eduContext.pageNumber ? ` • ${t('aiTutor.sourcePage')} ${eduContext.pageNumber}` : ''}
                </p>
              </div>
            </div>

            {/* Interactive Math & Science Tools Switcher */}
            <div className="flex flex-wrap items-center gap-1.5 max-w-full">
              <button
                type="button"
                onClick={() => setActiveTool(activeTool === 'whiteboard' ? 'none' : 'whiteboard')}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  activeTool === 'whiteboard'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Presentation className="w-3.5 h-3.5" />
                {isEn ? 'Whiteboard' : 'السبورة'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTool(activeTool === 'grapher' ? 'none' : 'grapher')}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  activeTool === 'grapher'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <LineChart className="w-3.5 h-3.5" />
                {isEn ? 'Grapher' : 'راسم الدوال'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTool(activeTool === 'practice' ? 'none' : 'practice')}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  activeTool === 'practice'
                    ? 'bg-primary-600 text-white border-primary-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Target className="w-3.5 h-3.5" />
                {isEn ? 'Practice' : 'تدريب ووزاريات'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTool(activeTool === 'equation' ? 'none' : 'equation')}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  activeTool === 'equation'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Calculator className="w-3.5 h-3.5" />
                {isEn ? 'Equations' : 'محرر المعادلات'}
              </button>
            </div>
          </div>

          {/* Teaching Mode Selector Bar */}
          <div className="w-full max-w-full min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {teachingModes.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setTeachingMode(m.id)}
                title={m.desc}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 border transition-colors ${
                  teachingMode === m.id
                    ? 'bg-primary-600 text-white border-primary-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Error Alert Banner */}
        {errorBanner && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              {errorBanner}
            </span>
            <button type="button" onClick={() => setErrorBanner(null)} className="text-rose-600 hover:text-rose-800">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active Interactive Workspace Drawer if toggled */}
        {activeTool !== 'none' && (
          <div className="border-b border-slate-200 bg-slate-50/70 p-3.5 max-h-[55%] overflow-y-auto">
            {activeTool === 'whiteboard' && (
              <DigitalWhiteboard
                commands={activeWhiteboardCmds}
                isBusy={isTyping}
                onSendDrawingToTutor={(dataUrl, prompt) => {
                  handleSend(prompt, 'mistake_check', { dataUrl, mimeType: 'image/png' });
                }}
              />
            )}
            {activeTool === 'grapher' && <FunctionGrapher spec={activeGraphSpec} />}
            {activeTool === 'practice' && (
              <TutorPracticePanel
                context={eduContext}
                prefilledStepCheck={prefilledStepCheck}
                onMasteryUpdated={refreshTutorContext}
              />
            )}
            {activeTool === 'equation' && (
              <MathEquationEditor
                onInsertLatex={(snippet) => {
                  setInputValue((prev) => (prev ? `${prev} ${snippet}` : snippet));
                  setActiveTool('none');
                }}
                onUseForStepCheck={(snippet) => {
                  setPrefilledStepCheck(`$${snippet}$`);
                  setActiveTool('practice');
                }}
              />
            )}
          </div>
        )}

        {/* Conversation Messages Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {messages.length === 0 && !isTyping && (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto py-6 sm:py-8 space-y-5">
              <div className="w-16 h-16 rounded-2xl bg-primary-50 border border-primary-100 flex items-center justify-center text-primary-600">
                <Sparkles className="w-8 h-8" />
              </div>
              <div className="space-y-1.5 px-2">
                <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
                  {persona.aiStudioWelcome}
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                  {persona.aiStudioSubtitle}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
                {starterActions.map((act) => (
                  <button
                    key={act.label}
                    type="button"
                    onClick={() => {
                      setTeachingMode(act.mode);
                      handleSend(act.label, act.mode);
                    }}
                    className="min-h-[48px] p-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-primary-50 hover:border-primary-200 text-start text-xs font-semibold text-slate-800 transition-colors"
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, idx) => {
            const sr = msg.structuredResponse;
            const msgFeedbackKey = msg.id || `idx_${idx}`;
            return (
              <div key={idx} className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                <div
                  className={`w-8 h-8 shrink-0 rounded-lg flex items-center justify-center ${
                    msg.role === 'user' ? 'bg-slate-200 text-slate-700' : 'bg-slate-900 text-white'
                  }`}
                >
                  {msg.role === 'user' ? <UserIcon className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                </div>

                <div
                  className={`min-w-0 max-w-[88%] rounded-2xl p-3.5 sm:p-4 space-y-3 overflow-x-auto ${
                    msg.role === 'user'
                      ? 'bg-primary-600 text-white rounded-ss-none'
                      : 'bg-slate-50 border border-slate-200 text-slate-800 rounded-se-none'
                  }`}
                >
                  {msg.hasImage && msg.role === 'user' && (
                    <span className="inline-block text-[10px] bg-white/20 px-2 py-0.5 rounded font-semibold">
                      {isEn ? 'Attached problem / board image' : 'مرفق صورة مسألة/سبورة'}
                    </span>
                  )}

                  {msg.role === 'ai' && sr?.qaMemoryStatus === 'teacher_verified' && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>{isEn ? 'Verified by Miyar' : 'إجابة معتمدة من مِعيار'}</span>
                    </div>
                  )}

                  <div className={`prose prose-sm max-w-none ${msg.role === 'user' ? 'prose-invert' : 'prose-slate'}`}>
                    <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                      {msg.content}
                    </ReactMarkdown>
                  </div>

                  {/* AI Structured Educational Sections */}
                  {msg.role === 'ai' && sr && (
                    <div className="space-y-3 pt-2 border-t border-slate-200/80">
                      {/* Zero-Hallucination Notice */}
                      {sr.hasSufficientSources === false && sr.insufficientSourceNotice && (
                        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <div>
                            <strong className="block mb-0.5">{isEn ? 'Source Fidelity Notice:' : 'تنبيه الأمانة المنهجية:'}</strong>
                            <span>{sr.insufficientSourceNotice}</span>
                          </div>
                        </div>
                      )}

                      {/* Ordered Pedagogical Steps */}
                      {Array.isArray(sr.steps) && sr.steps.length > 0 && (
                        <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                          <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-primary-600" />
                            {isEn ? 'Explanation & solution steps:' : 'خطوات الشرح والحل:'}
                          </h4>
                          <div className="space-y-2">
                            {sr.steps.map((st, sIdx) => (
                              <div key={sIdx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs space-y-1">
                                <div className="font-bold text-slate-800">
                                  {st.stepNumber || sIdx + 1}. {st.title}
                                </div>
                                <div className="text-slate-700 prose prose-xs max-w-none">
                                  <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                                    {st.explanation || ''}
                                  </ReactMarkdown>
                                </div>
                                {st.formulaLatex && (
                                  <div className="bg-white rounded px-2 py-1 border border-slate-200 overflow-x-auto" dir="ltr">
                                    <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                                      {`$$${st.formulaLatex}$$`}
                                    </ReactMarkdown>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Experiment Guide */}
                      {sr.experimentGuide && sr.experimentGuide.title && (
                        <div className="bg-emerald-50/60 rounded-xl border border-emerald-200 p-3.5 space-y-2 text-xs text-slate-800">
                          <div className="font-bold text-emerald-950 flex items-center gap-1.5">
                            <FlaskConical className="w-4 h-4 text-emerald-700" />
                            {isEn ? 'Experiment:' : 'تجربة علمية:'} {sr.experimentGuide.title}
                          </div>
                          {sr.experimentGuide.materials?.length > 0 && (
                            <p>
                              <strong>{isEn ? 'Materials:' : 'الأدوات:'}</strong> {sr.experimentGuide.materials.join(isEn ? ', ' : '، ')}
                            </p>
                          )}
                          {sr.experimentGuide.steps?.length > 0 && (
                            <ol className="list-decimal list-inside space-y-0.5">
                              {sr.experimentGuide.steps.map((step, eIdx) => (
                                <li key={eIdx}>{step}</li>
                              ))}
                            </ol>
                          )}
                          <p>
                            <strong>{isEn ? 'Observation:' : 'المشاهدة:'}</strong> {sr.experimentGuide.observation}
                          </p>
                          <p>
                            <strong>{isEn ? 'Conclusion:' : 'الاستنتاج:'}</strong> {sr.experimentGuide.conclusion}
                          </p>
                          <p className="text-amber-800 font-semibold">
                            <strong>{isEn ? 'Safety:' : 'السلامة:'}</strong> {sr.experimentGuide.safetyNote}
                          </p>
                        </div>
                      )}

                      {/* Hints */}
                      {Array.isArray(sr.hints) && sr.hints.length > 0 && (
                        <div className="bg-amber-50/60 rounded-xl border border-amber-200 p-3 text-xs text-amber-950 space-y-1">
                          <span className="font-bold flex items-center gap-1.5">
                            <Lightbulb className="w-3.5 h-3.5 text-amber-600" /> {isEn ? 'Helpful hints:' : 'تلميحات مساعدة:'}
                          </span>
                          <ul className="list-disc list-inside space-y-0.5">
                            {sr.hints.map((h, hIdx) => (
                              <li key={hIdx}>{h}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Interactive Comprehension Check */}
                      {sr.comprehensionCheck?.question && (
                        <div className="bg-indigo-50/60 rounded-xl border border-indigo-200 p-3.5 space-y-2 text-xs">
                          <span className="font-bold text-indigo-950 block">{isEn ? 'Quick comprehension check:' : 'تحقق من فهمك السريع:'}</span>
                          <p className="text-slate-800 font-medium">{sr.comprehensionCheck.question}</p>
                          {sr.comprehensionCheck.options && sr.comprehensionCheck.options.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {sr.comprehensionCheck.options.map((opt, oIdx) => (
                                <button
                                  key={oIdx}
                                  type="button"
                                  onClick={() => handleSend(isEn ? `My answer to the check question is: ${opt}` : `إجابتي على سؤال التحقق هي: ${opt}`)}
                                  className="px-2.5 py-1.5 rounded-lg bg-white border border-indigo-200 hover:bg-indigo-600 hover:text-white text-slate-800 font-medium transition-colors"
                                >
                                  {opt}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Citations */}
                      {Array.isArray(sr.citations) && sr.citations.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                            <BookOpen className="w-3.5 h-3.5" /> {t('aiTutor.sourcesTitle')}:
                          </span>
                          {sr.citations.map((cit, cIdx) => {
                            const pillClasses = `inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors ${
                              cit.verifiedOfficial
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                            }`;
                            const label = `${cit.sourceTitle}${cit.pageNumber ? ` (${isEn ? 'p.' : 'ص'} ${cit.pageNumber})` : ''}`;

                            return cit.textbookId ? (
                              <Link
                                key={cIdx}
                                to={`/student/textbooks/${cit.textbookId}${cit.pageNumber ? `?page=${cit.pageNumber}` : ''}`}
                                className={pillClasses}
                                title={isEn ? 'Open page in digital textbook' : 'فتح الصفحة في الكتاب المنهجي الرقمي'}
                              >
                                {cit.verifiedOfficial && <ShieldCheck className="w-3 h-3" />}
                                <span className="underline decoration-dotted underline-offset-2">{label}</span>
                              </Link>
                            ) : (
                              <span key={cIdx} className={pillClasses}>
                                {cit.verifiedOfficial && <ShieldCheck className="w-3 h-3" />}
                                {label}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {/* Quick Launchers + Audio & Feedback */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1.5">
                          {sr.whiteboardCommands && sr.whiteboardCommands.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveWhiteboardCmds(sr.whiteboardCommands || []);
                                setActiveTool('whiteboard');
                              }}
                              className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 flex items-center gap-1"
                            >
                              <Presentation className="w-3.5 h-3.5 text-primary-600" />
                              {isEn ? 'Show on whiteboard' : 'عرض على السبورة'}
                            </button>
                          )}
                          {sr.graphSpec?.expression && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveGraphSpec(sr.graphSpec || null);
                                setActiveTool('grapher');
                              }}
                              className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 flex items-center gap-1"
                            >
                              <LineChart className="w-3.5 h-3.5 text-emerald-600" />
                              {isEn ? 'Plot function' : 'ارسم الدالة'}
                            </button>
                          )}
                          {sr.cacheHit && idx > 0 && messages[idx - 1]?.role === 'user' && (
                            <button
                              type="button"
                              disabled={isTyping}
                              onClick={() =>
                                handleSend(messages[idx - 1].content, 'simple', undefined, true)
                              }
                              className="px-2.5 py-1 rounded-md bg-white border border-[#8B85C9]/40 hover:bg-[#F3F1FA] text-[11px] font-semibold text-[#4D3C82] flex items-center gap-1 disabled:opacity-50"
                            >
                              <Sparkles className="w-3 h-3 text-[#C76A15]" />
                              {isEn ? 'Explain differently' : 'اشرح لي بأسلوب مختلف'}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleReadAloud(msg.content, idx)}
                            className={`p-1.5 rounded-md border text-xs transition-colors ${
                              speakingMsgIdx === idx
                                ? 'bg-primary-50 border-primary-300 text-primary-700'
                                : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
                            }`}
                            title={t('aiTutor.speak')}
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleFeedback(msg.id, 'helpful')}
                            className={`p-1.5 rounded-md border text-xs transition-colors ${
                              feedbackMap[msgFeedbackKey] === 'helpful'
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                : 'bg-white border-slate-200 text-slate-500 hover:text-emerald-700'
                            }`}
                            title={t('aiTutor.helpful')}
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleFeedback(msg.id, 'unhelpful')}
                            className={`p-1.5 rounded-md border text-xs transition-colors ${
                              feedbackMap[msgFeedbackKey] === 'unhelpful'
                                ? 'bg-rose-50 border-rose-300 text-rose-700'
                                : 'bg-white border-slate-200 text-slate-500 hover:text-rose-700'
                            }`}
                            title={t('aiTutor.notHelpful')}
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {isTyping && (
            <div className="flex gap-3">
              <div className="w-8 h-8 shrink-0 rounded-lg bg-slate-900 text-white flex items-center justify-center">
                <Bot className="w-4 h-4" />
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-2xl rounded-se-none px-4 py-3 text-xs text-slate-600">
                {t('aiTutor.thinking')}
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Multimodal Composer */}
        <div className="p-3.5 bg-white border-t border-slate-200 space-y-2">
          {attachedImage && (
            <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div className="flex items-center gap-2">
                <img
                  src={attachedImage.dataUrl}
                  alt={isEn ? 'Attachment preview' : 'معاينة المرفق'}
                  className="w-10 h-10 object-cover rounded border border-slate-300"
                />
                <span className="text-slate-700 font-medium">{isEn ? 'Attached image ready for analysis' : 'صورة مرفقة جاهزة للتحليل'}</span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                className="text-slate-500 hover:text-rose-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-xl border border-slate-200 focus-within:border-primary-500 focus-within:bg-white transition-colors"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImagePick}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isTyping}
              title={t('aiTutor.attachImage')}
              className="w-10 h-10 flex items-center justify-center rounded-lg text-slate-500 hover:text-primary-700 hover:bg-slate-100 shrink-0"
            >
              <ImagePlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleToggleVoiceInput}
              disabled={isTyping}
              title={isRecording ? t('aiTutor.stopVoice') : t('aiTutor.voiceInput')}
              className={`w-10 h-10 flex items-center justify-center rounded-lg transition-colors shrink-0 ${
                isRecording
                  ? 'bg-rose-100 text-rose-700'
                  : 'text-slate-500 hover:text-primary-700 hover:bg-slate-100'
              }`}
            >
              {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={t('aiTutor.askPlaceholder')}
              className="flex-1 min-w-0 bg-transparent border-none focus:outline-none px-2 py-2 text-base sm:text-sm text-slate-800"
              disabled={isTyping}
            />

            <Button
              type="submit"
              variant="primary"
              size="sm"
              className="min-h-[40px] h-10 px-3.5 gap-1.5 shrink-0"
              disabled={(!inputValue.trim() && !attachedImage) || isTyping}
            >
              <Send className="w-4 h-4 rtl:-scale-x-100" />
              <span className="hidden sm:inline text-xs font-bold">{t('aiTutor.send')}</span>
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
