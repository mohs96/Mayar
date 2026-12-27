import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileText,
  FlaskConical,
  GitBranch,
  Headphones,
  Layers,
  Loader2,
  MessageSquareText,
  Mic,
  NotebookPen,
  Pause,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  StopCircle,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { DomainProfile } from '../../../shared/curriculumTypes';
import { MathMarkdown } from '../ui/MathMarkdown';
import { ArgandDeMoivreLab } from './ArgandDeMoivreLab';
import {
  fetchStudioSources,
  fetchSynthesisNotes,
  generateStudioArtifact,
  promoteSynthesisNote,
  saveSynthesisNote,
  streamCortexReason,
  submitMasteryReview,
  type AudioOverviewPayload,
  type AudioSegment,
  type MindMapNode,
  type MindMapPayload,
  type StudentSynthesisNote,
  type StudioCitation,
  type StudioFlashcardItem,
  type StudioSourceItem,
} from '../../services/miyarStudioService';

export interface MiyarStudioShellProps {
  mode: 'full' | 'drawer';
  textbookId: string;
  unitId?: string | null;
  exerciseId?: string | null;
  initialQuestion?: string;
  currentStep?: string;
  headerSubtitle?: string;
  onClose?: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: StudioCitation[];
  tier?: 1 | 2 | 3;
  cacheHit?: boolean;
  casChecked?: boolean;
  correctedByCas?: boolean;
  verificationStatus?: string;
  pinned?: boolean;
  streaming?: boolean;
}

type StudioTab = 'audio_overview' | 'mind_map' | 'flashcards' | 'study_guide' | 'notes';
type MobilePane = 'sources' | 'chat' | 'studio' | 'lab';

const SOURCE_KIND_LABELS: Record<StudioSourceItem['kind'], string> = {
  textbook: 'الكتاب الرسمي',
  solutions: 'الحلول المعتمدة',
  ministerial: 'الأسئلة الوزارية',
  student_note: 'ملاحظتي المرقّاة',
};

function getMasteryNodeTone(mastery: number): string {
  if (mastery >= 80) {
    return 'border-[#9ED2B5] bg-[#EFF8F3] text-[#174D31] hover:border-[#1F7A4D]';
  }
  if (mastery >= 40) {
    return 'border-[#C6BFE4] bg-[#F2EFFA] text-[#3A2B6B] hover:border-[#4D3C82]';
  }
  return 'border-[#ECC99A] bg-[#FDF5E9] text-[#5C3408] hover:border-[#B97824]';
}

function getMasteryBadgeTone(mastery: number): string {
  if (mastery >= 80) return 'bg-[#DCF2E5] text-[#174D31]';
  if (mastery >= 40) return 'bg-[#E5E0F5] text-[#4D3C82]';
  return 'bg-[#F8E5C8] text-[#5C3408]';
}

/**
 * Splits markdown lines on `[1]`, `[2]` citation tokens so inline badges remain clickable
 * without modifying KaTeX expressions or breaking RTL alignment.
 */
function renderAnswerWithCitations(
  content: string,
  citations: StudioCitation[] | undefined,
  onSelectCitation: (citation: StudioCitation) => void
) {
  if (!citations || citations.length === 0) {
    return <MathMarkdown forceDir="rtl" content={content} />;
  }

  const citationMap = new Map<number, StudioCitation>();
  for (const c of citations) {
    citationMap.set(c.citationIndex, c);
  }

  const segments = content.split(/(\[\d{1,2}\])/g);
  const usedIndices = new Set<number>();

  return (
    <div className="space-y-2.5">
      <div className="text-[14px] leading-relaxed text-[#1F1B30]">
        {segments.map((part, i) => {
          const match = /^\[(\d{1,2})\]$/.exec(part);
          if (match) {
            const idx = Number(match[1]);
            const cit = citationMap.get(idx);
            if (cit) {
              usedIndices.add(idx);
              return (
                <button
                  key={`cit-${i}-${idx}`}
                  type="button"
                  onClick={() => onSelectCitation(cit)}
                  title={`${cit.itemLabel}${cit.pageNumber ? ` — ص ${cit.pageNumber}` : ''}`}
                  className="mx-0.5 inline-flex items-center rounded-md border border-[#C9BFE3] bg-[#F0EDF8] px-1.5 py-0.5 align-baseline font-jakarta text-[11px] font-bold text-[#4D3C82] tabular-nums transition-colors hover:border-[#4D3C82] hover:bg-[#4D3C82] hover:text-white"
                >
                  [{idx}]
                </button>
              );
            }
          }
          if (!part) return null;
          return <MathMarkdown key={`seg-${i}`} forceDir="rtl" content={part} inline />;
        })}
      </div>

      {citations.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-semibold text-[#6B6682]">المصادر المستشهد بها:</span>
          {citations.map((cit) => (
            <button
              key={`foot-cit-${cit.citationIndex}-${cit.chunkId}`}
              type="button"
              onClick={() => onSelectCitation(cit)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E3F0] bg-[#FAF9FE] px-2 py-0.5 text-[11px] font-semibold text-[#4D3C82] transition-colors hover:border-[#8B85C9] hover:bg-[#F0EDF8]"
            >
              <span className="font-jakarta tabular-nums">[{cit.citationIndex}]</span>
              <span className="max-w-[140px] truncate">{cit.itemLabel}</span>
              {cit.pageNumber ? (
                <span className="text-[#7A7491] tabular-nums">ص{cit.pageNumber}</span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function MiyarStudioShell({
  mode,
  textbookId,
  unitId = null,
  exerciseId = null,
  initialQuestion = '',
  currentStep,
  headerSubtitle,
  onClose,
}: MiyarStudioShellProps) {
  const isDrawer = mode === 'drawer';

  // Sources & textbook metadata
  const [loadingSources, setLoadingSources] = useState(true);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [bookTitle, setBookTitle] = useState('استوديو مِعيار');
  const [domainProfile, setDomainProfile] = useState<DomainProfile>('stem_math');
  const [sources, setSources] = useState<StudioSourceItem[]>([]);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [activeCitation, setActiveCitation] = useState<StudioCitation | null>(null);

  // Scoped node context from Mind Map
  const [scopedUnitId, setScopedUnitId] = useState<string | null>(unitId);
  const [scopedUnitTitle, setScopedUnitTitle] = useState<string | null>(null);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [questionInput, setQuestionInput] = useState(initialQuestion);
  const [socraticMode, setSocraticMode] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [showLabInline, setShowLabInline] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const initialSentRef = useRef(false);

  // Studio left-pane tabs & artifacts
  const [activeTab, setActiveTab] = useState<StudioTab>('audio_overview');
  const [mobilePane, setMobilePane] = useState<MobilePane>('chat');
  const [artifactLoading, setArtifactLoading] = useState<Record<string, boolean>>({});
  const [artifactError, setArtifactError] = useState<string | null>(null);

  const [audioData, setAudioData] = useState<AudioOverviewPayload | null>(null);
  const [mindMapData, setMindMapData] = useState<MindMapPayload | null>(null);
  const [flashcards, setFlashcards] = useState<StudioFlashcardItem[]>([]);
  const [studyGuideMarkdown, setStudyGuideMarkdown] = useState<string | null>(null);

  // Audio playback state
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [activeSegmentIdx, setActiveSegmentIdx] = useState<number>(0);
  const wavAudioRef = useRef<HTMLAudioElement | null>(null);
  const speechIndexRef = useRef<number>(0);
  const speechCancelledRef = useRef<boolean>(false);

  // Flashcards SRS state
  const [cardIndex, setCardIndex] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [reviewingCard, setReviewingCard] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);

  // Synthesis Notes Loop
  const [notes, setNotes] = useState<StudentSynthesisNote[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [notesAuthRequired, setNotesAuthRequired] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [promotingNoteId, setPromotingNoteId] = useState<string | null>(null);
  const [noteNotice, setNoteNotice] = useState<string | null>(null);

  const isStemMath = domainProfile === 'stem_math';

  // Load sources matrix
  const loadSources = useCallback(async () => {
    if (!textbookId) return;
    setLoadingSources(true);
    setSourceError(null);
    try {
      const res = await fetchStudioSources(textbookId);
      setBookTitle(res.title || 'استوديو مِعيار');
      setDomainProfile(res.domainProfile || 'stem_math');
      setSources(res.sources || []);
      setSelectedSourceIds((prev) => {
        if (prev.length > 0) {
          const valid = new Set(res.sources.map((s) => s.id));
          const kept = prev.filter((id) => valid.has(id));
          if (kept.length > 0) return kept;
        }
        return res.sources.filter((s) => s.selectedByDefault).map((s) => s.id);
      });
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : 'تعذر تحميل مصفوفة المصادر.');
    } finally {
      setLoadingSources(false);
    }
  }, [textbookId]);

  const loadNotes = useCallback(async () => {
    if (!textbookId) return;
    setLoadingNotes(true);
    setNotesAuthRequired(false);
    try {
      const res = await fetchSynthesisNotes(textbookId);
      setNotes(res.notes || []);
    } catch {
      setNotesAuthRequired(true);
      setNotes([]);
    } finally {
      setLoadingNotes(false);
    }
  }, [textbookId]);

  useEffect(() => {
    setScopedUnitId(unitId || null);
    setScopedUnitTitle(null);
    loadSources();
    loadNotes();
  }, [textbookId, unitId, loadSources, loadNotes]);

  useEffect(() => {
    if (initialQuestion) setQuestionInput(initialQuestion);
  }, [initialQuestion]);

  // Clean up audio & streams on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopAllAudio();
    };
  }, []);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, isStreaming]);

  // If non-math domain loads while lab pane active, return to chat
  useEffect(() => {
    if (!isStemMath && mobilePane === 'lab') setMobilePane('chat');
    if (!isStemMath && showLabInline) setShowLabInline(false);
  }, [isStemMath, mobilePane, showLabInline]);

  const stopAllAudio = () => {
    speechCancelledRef.current = true;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (wavAudioRef.current) {
      wavAudioRef.current.pause();
      wavAudioRef.current.currentTime = 0;
    }
    setIsPlayingAudio(false);
  };

  const toggleSource = (id: string) => {
    setSelectedSourceIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev; // Keep at least one active source
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const activeSourceCountLabel = useMemo(() => {
    const activeChunks = sources
      .filter((s) => selectedSourceIds.includes(s.id))
      .reduce((acc, s) => acc + (s.chunkCount || 0), 0);
    return { count: selectedSourceIds.length, chunks: activeChunks };
  }, [sources, selectedSourceIds]);

  // Send grounded SSE reasoning prompt
  const handleSendQuestion = useCallback(
    async (overrideQuestion?: string, overrideStep?: string) => {
      const q = (overrideQuestion ?? questionInput).trim();
      if (!q || isStreaming || selectedSourceIds.length === 0) return;

      setChatError(null);
      if (!overrideQuestion) setQuestionInput('');
      setMobilePane('chat');

      const userMsgId = `u-${Date.now()}`;
      const botMsgId = `a-${Date.now()}`;

      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: 'user', content: q },
        { id: botMsgId, role: 'assistant', content: '', streaming: true },
      ]);
      setIsStreaming(true);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        await streamCortexReason(
          {
            textbookId,
            unitId: scopedUnitId,
            exerciseId,
            question: q,
            selectedSourceIds,
            socraticMode,
            currentStep: overrideStep ?? currentStep,
          },
          {
            onMeta: (meta) => {
              if (meta.domainProfile) setDomainProfile(meta.domainProfile);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === botMsgId
                    ? {
                        ...m,
                        tier: meta.tier,
                        cacheHit: meta.cacheHit,
                        citations: meta.citations,
                        casChecked: meta.casChecked,
                        verificationStatus: meta.verificationStatus,
                      }
                    : m
                )
              );
              if (meta.citations?.length && !activeCitation) {
                setActiveCitation(meta.citations[0]);
              }
            },
            onDelta: (chunk) => {
              setMessages((prev) =>
                prev.map((m) => (m.id === botMsgId ? { ...m, content: m.content + chunk } : m))
              );
            },
            onReplace: (text, correctedByCas) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === botMsgId ? { ...m, content: text, correctedByCas } : m
                )
              );
            },
            onDone: (final) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === botMsgId
                    ? {
                        ...m,
                        content: final.answer || m.content,
                        citations: final.citations || m.citations,
                        tier: final.tier,
                        cacheHit: final.cacheHit,
                        casChecked: final.casChecked,
                        verificationStatus: final.verificationStatus,
                        streaming: false,
                      }
                    : m
                )
              );
            },
            onError: (msg) => {
              setChatError(msg);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === botMsgId
                    ? { ...m, content: m.content || msg, streaming: false }
                    : m
                )
              );
            },
          },
          controller.signal
        );
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setChatError(err instanceof Error ? err.message : 'تعذر إتمام الاتصال بالمعلم الذكي.');
        }
      } finally {
        setIsStreaming(false);
        setMessages((prev) =>
          prev.map((m) => (m.id === botMsgId ? { ...m, streaming: false } : m))
        );
      }
    },
    [
      questionInput,
      isStreaming,
      selectedSourceIds,
      textbookId,
      scopedUnitId,
      exerciseId,
      socraticMode,
      currentStep,
      activeCitation,
    ]
  );

  // Auto-submit once if opened in drawer mode with an explicit initialQuestion
  useEffect(() => {
    if (
      isDrawer &&
      initialQuestion &&
      !initialSentRef.current &&
      !loadingSources &&
      selectedSourceIds.length > 0
    ) {
      initialSentRef.current = true;
      void handleSendQuestion(initialQuestion, currentStep);
    }
  }, [isDrawer, initialQuestion, loadingSources, selectedSourceIds.length, currentStep, handleSendQuestion]);

  // Generate Studio Artifact
  const handleGenerateArtifact = async (
    type: 'audio_overview' | 'mind_map' | 'flashcards' | 'study_guide',
    forceRegenerate = false
  ) => {
    if (selectedSourceIds.length === 0) {
      setArtifactError('اختر مصدراً واحداً على الأقل من المصفوفة أولاً.');
      return;
    }
    setArtifactError(null);
    setArtifactLoading((prev) => ({ ...prev, [type]: true }));
    try {
      const res = await generateStudioArtifact({
        textbookId,
        unitId: scopedUnitId,
        artifactType: type,
        selectedSourceIds,
        forceRegenerate,
      });

      if (type === 'audio_overview') {
        stopAllAudio();
        setActiveSegmentIdx(0);
        setAudioData(res.payload as AudioOverviewPayload);
      } else if (type === 'mind_map') {
        setMindMapData(res.payload as MindMapPayload);
      } else if (type === 'flashcards') {
        const cards = Array.isArray(res.payload?.cards)
          ? (res.payload.cards as StudioFlashcardItem[])
          : Array.isArray(res.payload)
          ? (res.payload as StudioFlashcardItem[])
          : [];
        setFlashcards(cards);
        setCardIndex(0);
        setCardFlipped(false);
        setReviewFeedback(null);
      } else if (type === 'study_guide') {
        const md =
          typeof res.payload?.markdown === 'string'
            ? res.payload.markdown
            : typeof res.payload?.content === 'string'
            ? res.payload.content
            : '';
        setStudyGuideMarkdown(md);
      }
    } catch (err) {
      setArtifactError(err instanceof Error ? err.message : 'تعذر توليد الأداة المطلوبة.');
    } finally {
      setArtifactLoading((prev) => ({ ...prev, [type]: false }));
    }
  };

  // Play Audio Overview (Gemini WAV or graceful Web Speech API Arabic fallback)
  const playSpeechFromSegment = (segments: AudioSegment[], startIdx: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setArtifactError('المتصفح الحالي لا يدعم القراءة الصوتية التلقائية.');
      return;
    }
    speechCancelledRef.current = false;
    window.speechSynthesis.cancel();
    setIsPlayingAudio(true);

    const speakNext = (idx: number) => {
      if (speechCancelledRef.current || idx >= segments.length) {
        setIsPlayingAudio(false);
        return;
      }
      speechIndexRef.current = idx;
      setActiveSegmentIdx(idx);
      const seg = segments[idx];
      const utterance = new SpeechSynthesisUtterance(seg.text);
      utterance.lang = 'ar-SA';
      utterance.rate = seg.speaker === 'teacher' ? 0.98 : 1.04;
      utterance.pitch = seg.speaker === 'teacher' ? 0.94 : 1.12;
      const voices = window.speechSynthesis.getVoices();
      const arVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ar'));
      if (arVoice) utterance.voice = arVoice;
      utterance.onend = () => speakNext(idx + 1);
      utterance.onerror = () => setIsPlayingAudio(false);
      window.speechSynthesis.speak(utterance);
    };

    speakNext(startIdx);
  };

  const handleToggleAudioPlay = () => {
    if (!audioData?.segments?.length) return;
    if (isPlayingAudio) {
      stopAllAudio();
      return;
    }

    if (audioData.audioWavBase64 && audioData.ttsMode === 'gemini_wav') {
      if (!wavAudioRef.current) {
        const audio = new Audio(`data:audio/wav;base64,${audioData.audioWavBase64}`);
        audio.onended = () => setIsPlayingAudio(false);
        audio.onerror = () => playSpeechFromSegment(audioData.segments, activeSegmentIdx);
        wavAudioRef.current = audio;
      }
      wavAudioRef.current
        .play()
        .then(() => setIsPlayingAudio(true))
        .catch(() => playSpeechFromSegment(audioData.segments, activeSegmentIdx));
      return;
    }

    playSpeechFromSegment(audioData.segments, activeSegmentIdx);
  };

  const handleInterruptAndAsk = (seg: AudioSegment) => {
    stopAllAudio();
    const prompt = `توقفت عند الفقرة ${seg.timestamp} (${seg.speakerName}): "${seg.text.slice(0, 120)}" — اشرح لي هذه النقطة بمثال أبسط مع ذكر الدليل من المصدر.`;
    setQuestionInput(prompt);
    if (seg.excerptMarkdown) {
      setActiveCitation({
        citationIndex: seg.citationIndex || 1,
        chunkId: seg.chunkId || `audio-${seg.index}`,
        itemLabel: seg.chapterTitle || 'البودكاست التفاعلي',
        excerptMarkdown: seg.excerptMarkdown,
        sourceKind: 'textbook',
      });
    }
    setMobilePane('chat');
  };

  // Mind Map node click -> filter chat context
  const handleSelectMindMapNode = (node: MindMapNode) => {
    setScopedUnitId(node.id);
    setScopedUnitTitle(node.title);
    setQuestionInput(`لخّص لي أهم الأفكار والقوانين في "${node.title}" ضمن المصادر المفعّلة.`);
    setMobilePane('chat');
  };

  // Flashcard mastery review
  const handleReviewCard = async (outcome: 'known' | 'review') => {
    const card = flashcards[cardIndex];
    if (!card || reviewingCard) return;
    setReviewingCard(true);
    setReviewFeedback(null);
    try {
      const res = await submitMasteryReview({
        textbookId,
        conceptId: card.id || `card-${cardIndex}`,
        conceptType: 'flashcard',
        outcome,
      });
      setReviewFeedback(
        outcome === 'known'
          ? `تم تسجيل الإتقان (${Math.round(res.masteryScore)}%).`
          : `أُضيفت للمراجعة اللاحقة (${Math.round(res.masteryScore)}%).`
      );
      setCardFlipped(false);
      if (cardIndex < flashcards.length - 1) {
        setTimeout(() => setCardIndex((idx) => Math.min(flashcards.length - 1, idx + 1)), 220);
      }
    } catch {
      setReviewFeedback('سجّل الدخول لحفظ تقدمك في الخريطة الذهنية والمراجعة.');
    } finally {
      setReviewingCard(false);
    }
  };

  // Pin AI response to synthesis notes
  const handlePinAnswer = async (msg: ChatMessage) => {
    if (!msg.content.trim()) return;
    setNoteNotice(null);
    try {
      const shortTitle = msg.content.replace(/[#*$]/g, '').trim().slice(0, 48) || 'ملاحظة مثبتة';
      const res = await saveSynthesisNote({
        textbookId,
        unitId: scopedUnitId,
        title: shortTitle,
        contentMarkdown: msg.content,
      });
      setNotes((prev) => [res.note, ...prev]);
      setNotesAuthRequired(false);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, pinned: true } : m)));
      setActiveTab('notes');
      setNoteNotice('تم تثبيت الإجابة في دفتر الملاحظات.');
    } catch {
      setNoteNotice('سجّل الدخول كطالب لحفظ الملاحظات وترقيتها إلى مصادر.');
      setActiveTab('notes');
    }
  };

  const handleSaveManualNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim() || savingNote) return;
    setSavingNote(true);
    setNoteNotice(null);
    try {
      const res = await saveSynthesisNote({
        textbookId,
        unitId: scopedUnitId,
        title: noteTitle.trim(),
        contentMarkdown: noteContent.trim(),
      });
      setNotes((prev) => [res.note, ...prev]);
      setNoteTitle('');
      setNoteContent('');
      setNotesAuthRequired(false);
      setNoteNotice('تم حفظ الملاحظة بنجاح.');
    } catch (err) {
      setNoteNotice(
        err instanceof Error ? err.message : 'سجّل الدخول لحفظ ملاحظاتك الدراسية.'
      );
    } finally {
      setSavingNote(false);
    }
  };

  const handlePromoteNote = async (noteId: string) => {
    if (promotingNoteId) return;
    setPromotingNoteId(noteId);
    setNoteNotice(null);
    try {
      const res = await promoteSynthesisNote(noteId);
      setNotes((prev) => prev.map((n) => (n.id === noteId ? res.note : n)));
      await loadSources();
      setSelectedSourceIds((prev) =>
        prev.includes(res.sourceId) ? prev : [...prev, res.sourceId]
      );
      setNoteNotice('تمت ترقية الملاحظة وإضافتها فوراً إلى مصفوفة المصادر.');
    } catch (err) {
      setNoteNotice(err instanceof Error ? err.message : 'تعذر ترقية الملاحظة.');
    } finally {
      setPromotingNoteId(null);
    }
  };

  const activeCard = flashcards[cardIndex] || null;
  const activeAudioSegment = audioData?.segments?.[activeSegmentIdx] || null;

  // Render Right Pane: Source Matrix + Source Inspector
  const renderSourcesPane = () => (
    <aside className="flex h-full min-h-0 flex-col bg-[#FFFFFF]">
      <div className="border-b border-[#E5E3F0] px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-cairo text-sm font-bold text-[#231B42]">مصفوفة المصادر</h2>
          <span className="rounded-md bg-[#F0EDF8] px-2 py-0.5 text-[11px] font-semibold text-[#4D3C82] tabular-nums">
            {activeSourceCountLabel.count}/{sources.length}
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-[#6B6682]">
          المعلم الذكي يستشهد حصرياً بالمصادر المفعّلة أدناه.
        </p>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {loadingSources ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#6B6682]">
            <Loader2 className="h-4 w-4 animate-spin text-[#4D3C82]" />
            <span>جاري تحميل المصادر...</span>
          </div>
        ) : sourceError ? (
          <div className="rounded-xl border border-[#E8D2CE] bg-[#FDF6F5] p-3 text-xs text-[#8C372B]">
            <p>{sourceError}</p>
            <button
              type="button"
              onClick={loadSources}
              className="mt-2 inline-flex items-center gap-1 font-semibold underline"
            >
              <RefreshCw className="h-3 w-3" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        ) : sources.length === 0 ? (
          <div className="rounded-xl border border-[#E5E3F0] bg-[#FAF9FE] p-4 text-center text-xs text-[#6B6682]">
            لا توجد مصادر مفهرسة ومعتمدة لهذا الكتاب بعد.
          </div>
        ) : (
          sources.map((src) => {
            const checked = selectedSourceIds.includes(src.id);
            const isNote = src.kind === 'student_note';
            return (
              <label
                key={src.id}
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${
                  checked
                    ? 'border-[#C2B8DF] bg-[#F5F2FB]'
                    : 'border-[#E5E3F0] bg-[#FFFFFF] hover:bg-[#FAF9FE]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleSource(src.id)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#B9B1D4] accent-[#4D3C82]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="truncate text-xs font-bold text-[#231B42]">{src.label}</span>
                    <span className="rounded bg-[#FFFFFF] px-1.5 py-0.5 text-[10px] font-semibold text-[#5E5875] tabular-nums">
                      {src.chunkCount}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <span
                      className={`text-[10px] font-semibold ${
                        isNote ? 'text-[#5C3408]' : 'text-[#6B6682]'
                      }`}
                    >
                      {SOURCE_KIND_LABELS[src.kind]}
                    </span>
                  </div>
                </div>
              </label>
            );
          })
        )}

        {/* Scoped Node Filter indicator */}
        {scopedUnitId ? (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-[#DDD8EE] bg-[#FAF9FE] px-3 py-2 text-[11px]">
            <span className="truncate font-semibold text-[#4D3C82]">
              نطاق: {scopedUnitTitle || 'درس محدد'}
            </span>
            <button
              type="button"
              onClick={() => {
                setScopedUnitId(null);
                setScopedUnitTitle(null);
              }}
              className="shrink-0 font-bold text-[#6B6682] hover:text-[#231B42]"
            >
              الكل
            </button>
          </div>
        ) : null}
      </div>

      {/* Source Inspector Panel */}
      <div className="border-t border-[#E5E3F0] bg-[#FAF9FE] p-3">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#231B42]">
            <FileText className="h-3.5 w-3.5 text-[#4D3C82]" />
            <span>معاين المصدر (Citation)</span>
          </div>
          {activeCitation ? (
            <button
              type="button"
              onClick={() => setActiveCitation(null)}
              className="text-[#7A7491] hover:text-[#231B42]"
              aria-label="إغلاق المعاين"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
        {activeCitation ? (
          <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-[#DDD8EE] bg-[#FFFFFF] p-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
              <span className="font-bold text-[#4D3C82]">
                [{activeCitation.citationIndex}] {activeCitation.itemLabel}
              </span>
              {activeCitation.pageNumber ? (
                <span className="text-[#6B6682] tabular-nums">ص {activeCitation.pageNumber}</span>
              ) : null}
            </div>
            <div className="text-[12px] leading-relaxed text-[#2F2944]">
              <MathMarkdown forceDir="rtl" content={activeCitation.excerptMarkdown} />
            </div>
          </div>
        ) : (
          <p className="text-[11px] leading-relaxed text-[#6B6682]">
            اضغط على أي رقم مرجع مثل <span className="font-jakarta font-bold text-[#4D3C82]">[1]</span> في
            الإجابة لعرض النص الأصلي الموثّق ورقم الصفحة هنا.
          </p>
        )}
      </div>
    </aside>
  );

  // Render Center Pane: Grounded SSE Reasoning Chat + Optional Inline Argand Lab
  const renderChatPane = () => (
    <section className="flex h-full min-h-0 flex-col bg-[#F8F7FC]">
      {/* Chat Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E3F0] bg-[#FFFFFF] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSocraticMode((v) => !v)}
            aria-pressed={socraticMode}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
              socraticMode
                ? 'border-[#4D3C82] bg-[#4D3C82] text-white'
                : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#4A4561] hover:border-[#C9BFE3]'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            <span>الوضع السقراطي</span>
          </button>

          {isStemMath ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-[#CFE7DA] bg-[#EFF8F3] px-2 py-1 text-[11px] font-semibold text-[#1C5D3B]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>تحقق رمزي CAS</span>
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {isStemMath ? (
            <button
              type="button"
              onClick={() => setShowLabInline((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                showLabInline
                  ? 'border-[#8B85C9] bg-[#F0EDF8] text-[#4D3C82]'
                  : 'border-[#E5E3F0] bg-[#FFFFFF] text-[#5E5875] hover:border-[#C9BFE3] hover:text-[#4D3C82]'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">مختبر أرغاند</span>
            </button>
          ) : null}
          <span className="text-[11px] text-[#6B6682] tabular-nums">
            {activeSourceCountLabel.chunks} مقطع مفهرس
          </span>
        </div>
      </div>

      {/* Scrollable Stream + Optional Lab */}
      <div ref={chatScrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {isStemMath && showLabInline ? (
          <div className="mx-auto max-w-2xl">
            <ArgandDeMoivreLab />
          </div>
        ) : null}

        {messages.length === 0 ? (
          <div className="mx-auto flex max-w-xl flex-col items-center justify-center rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-6 text-center shadow-[0_2px_12px_-4px_rgba(77,60,130,0.05)]">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#F0EDF8] text-[#4D3C82]">
              <Sparkles className="h-5 w-5" />
            </div>
            <h3 className="font-cairo text-base font-bold text-[#231B42]">
              المعلم الذكي الموثّق بمصادر {bookTitle}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#5E5875]">
              {socraticMode
                ? 'الوضع السقراطي مفعّل: سيوجهك المعلم بتلميحات متدرجة لتصل إلى الحل بنفسك.'
                : 'اطرح سؤالك ليتم الإجابة عليه استناداً إلى المصادر المفعّلة مع مراجع قابلة للنقر.'}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {[
                'لخّص أهم القواعد في هذا الفصل مع أرقام الصفحات',
                isStemMath
                  ? 'اشرح الصيغة القطبية ومبرهنة ديموافر مع مثال'
                  : 'استخرج أبرز المفاهيم والمصطلحات المهمة للامتحان',
                'اعرض لي خطأً شائعاً في الأسئلة الوزارية وكيف أتجنبه',
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => handleSendQuestion(suggestion)}
                  className="rounded-xl border border-[#DDD8EE] bg-[#FAF9FE] px-3 py-1.5 text-xs font-medium text-[#4D3C82] transition-colors hover:border-[#4D3C82] hover:bg-[#F0EDF8]"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex ${isUser ? 'justify-start' : 'justify-end'}`}
              >
                <article
                  className={`max-w-[92%] rounded-2xl px-4 py-3 sm:max-w-[85%] ${
                    isUser
                      ? 'bg-[#4D3C82] text-sm text-white'
                      : 'border border-[#E5E3F0] bg-[#FFFFFF] text-[#1F1B30] shadow-[0_2px_10px_-4px_rgba(77,60,130,0.05)]'
                  }`}
                >
                  {isUser ? (
                    <div className="leading-relaxed">
                      <MathMarkdown forceDir="rtl" content={msg.content} />
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F2F0F8] pb-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                          <span className="text-[#4D3C82]">معلم مِعيار</span>
                          {msg.tier ? (
                            <span
                              className={`rounded-md px-1.5 py-0.5 tabular-nums ${
                                msg.cacheHit
                                  ? 'bg-[#EFF8F3] text-[#1C5D3B]'
                                  : 'bg-[#F0EDF8] text-[#4D3C82]'
                              }`}
                            >
                              {msg.cacheHit ? `ذاكرة موثّقة T${msg.tier}` : 'تحليل مباشر T3'}
                            </span>
                          ) : null}
                          {msg.casChecked ? (
                            <span className="rounded-md bg-[#FDF4E7] px-1.5 py-0.5 text-[#5C3408]">
                              {msg.correctedByCas ? 'تم التصحيح رمزياً' : 'تم التحقق CAS'}
                            </span>
                          ) : null}
                        </div>
                        {!msg.streaming && msg.content ? (
                          <button
                            type="button"
                            onClick={() => handlePinAnswer(msg)}
                            disabled={msg.pinned}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-[#5E5875] transition-colors hover:bg-[#F0EDF8] hover:text-[#4D3C82] disabled:text-[#1C5D3B]"
                          >
                            {msg.pinned ? (
                              <>
                                <Check className="h-3 w-3" />
                                <span>مُثبّت</span>
                              </>
                            ) : (
                              <>
                                <Pin className="h-3 w-3" />
                                <span>تثبيت في الملاحظات</span>
                              </>
                            )}
                          </button>
                        ) : null}
                      </div>

                      {msg.streaming && !msg.content ? (
                        <div className="flex items-center gap-2 py-1 text-xs text-[#6B6682]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4D3C82]" />
                          <span>يبحث في المصادر المفعّلة ويبني الإجابة...</span>
                        </div>
                      ) : (
                        renderAnswerWithCitations(msg.content, msg.citations, (cit) => {
                          setActiveCitation(cit);
                          if (isDrawer || window.innerWidth < 1024) setMobilePane('sources');
                        })
                      )}
                    </div>
                  )}
                </article>
              </div>
            );
          })
        )}

        {chatError ? (
          <div className="rounded-xl border border-[#E8D2CE] bg-[#FDF6F5] px-3.5 py-2.5 text-xs text-[#8C372B]">
            {chatError}
          </div>
        ) : null}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSendQuestion();
        }}
        className="border-t border-[#E5E3F0] bg-[#FFFFFF] p-3"
      >
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={questionInput}
            onChange={(e) => setQuestionInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSendQuestion();
              }
            }}
            placeholder={
              socraticMode
                ? 'اكتب سؤالك أو محاولتك ليرشدك المعلم خطوة بخطوة...'
                : 'اسأل أي سؤال ضمن المصادر المفعّلة...'
            }
            className="min-h-[44px] flex-1 resize-none rounded-xl border border-[#E5E3F0] bg-[#FAF9FE] px-3.5 py-2.5 text-sm text-[#1F1B30] placeholder:text-[#86809E] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#8B85C9]/20"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#E8C5BF] bg-[#FDF2F0] text-[#9A3C2E] hover:bg-[#F9E3DF]"
              aria-label="إيقاف البث"
            >
              <Square className="h-4 w-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!questionInput.trim() || selectedSourceIds.length === 0}
              className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-[#4D3C82] text-white transition-colors hover:bg-[#3E306B] disabled:opacity-45"
              aria-label="إرسال السؤال"
            >
              <Send className="h-4 w-4 rotate-180" />
            </button>
          )}
        </div>
      </form>
    </section>
  );

  // Render Left Pane: 4 Interactive Studio Tabs (+ Study Guide option)
  const renderStudioToolsPane = () => {
    const tabs: Array<{ id: StudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
      { id: 'audio_overview', label: 'البودكاست', icon: Headphones },
      { id: 'mind_map', label: 'الخريطة', icon: GitBranch },
      { id: 'flashcards', label: 'البطاقات', icon: Layers },
      { id: 'study_guide', label: 'الملخص', icon: BookOpen },
      { id: 'notes', label: 'الملاحظات', icon: NotebookPen },
    ];

    return (
      <aside className="flex h-full min-h-0 flex-col bg-[#FFFFFF]">
        <div className="border-b border-[#E5E3F0] px-3 pt-3 pb-2">
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <h2 className="font-cairo text-sm font-bold text-[#231B42]">أدوات الاستوديو</h2>
            <span className="text-[11px] font-medium text-[#6B6682]">
              مبنية على المصادر المفعّلة
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1 rounded-xl border border-[#ECEAF4] bg-[#F8F7FC] p-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setArtifactError(null);
                  }}
                  className={`flex flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-[10px] font-semibold transition-colors ${
                    active
                      ? 'bg-[#FFFFFF] text-[#4D3C82] shadow-[0_1px_4px_rgba(77,60,130,0.08)]'
                      : 'text-[#6B6682] hover:text-[#231B42]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
          {artifactError ? (
            <div className="mb-3 rounded-xl border border-[#E8D2CE] bg-[#FDF6F5] px-3 py-2 text-xs text-[#8C372B]">
              {artifactError}
            </div>
          ) : null}

          {/* TAB 1: Audio Overview (Interactive Dual-Host Podcast + Interrupt & Ask) */}
          {activeTab === 'audio_overview' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-cairo text-sm font-bold text-[#231B42]">البودكاست التفاعلي</h3>
                  <p className="text-[11px] text-[#6B6682]">
                    حوار بين الأستاذ رامي ونور مع ميزة &laquo;قاطعني واسأل&raquo;.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={artifactLoading.audio_overview}
                  onClick={() => handleGenerateArtifact('audio_overview', Boolean(audioData))}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#4D3C82] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3E306B] disabled:opacity-50"
                >
                  {artifactLoading.audio_overview ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Mic className="h-3.5 w-3.5 text-[#F0B775]" />
                  )}
                  <span>{audioData ? 'إعادة التوليد' : 'توليد البودكاست'}</span>
                </button>
              </div>

              {audioData ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-[#DDD8EE] bg-[#F6F4FB] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-cairo text-xs font-bold text-[#231B42]">
                        {audioData.title}
                      </span>
                      <span className="shrink-0 text-[10px] font-semibold text-[#6B6682]">
                        {audioData.ttsMode === 'gemini_wav' ? 'صوت عصبي عالي الجودة' : 'قراءة صوتية مباشرة'}
                      </span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleToggleAudioPlay}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#4D3C82] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3E306B]"
                      >
                        {isPlayingAudio ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        <span>{isPlayingAudio ? 'إيقاف مؤقت' : 'تشغيل الحوار'}</span>
                      </button>

                      {activeAudioSegment ? (
                        <button
                          type="button"
                          onClick={() => handleInterruptAndAsk(activeAudioSegment)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#ECC99A] bg-[#FDF4E7] px-3 py-1.5 text-xs font-bold text-[#5C3408] hover:bg-[#FCE8CC]"
                        >
                          <StopCircle className="h-3.5 w-3.5" />
                          <span>قاطعني واسأل</span>
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {audioData.segments.map((seg, i) => {
                      const active = i === activeSegmentIdx;
                      return (
                        <div
                          key={`seg-${seg.index}-${i}`}
                          onClick={() => setActiveSegmentIdx(i)}
                          className={`cursor-pointer rounded-xl border p-2.5 transition-colors ${
                            active
                              ? 'border-[#8B85C9] bg-[#F5F2FB]'
                              : 'border-[#E5E3F0] bg-[#FFFFFF] hover:bg-[#FAF9FE]'
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                            <span
                              className={`font-bold ${
                                seg.speaker === 'teacher' ? 'text-[#4D3C82]' : 'text-[#5C3408]'
                              }`}
                            >
                              {seg.speakerName}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="font-jakarta text-[10px] text-[#7A7491] tabular-nums">
                                {seg.timestamp}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleInterruptAndAsk(seg);
                                }}
                                className="rounded bg-[#FDF4E7] px-1.5 py-0.5 text-[10px] font-bold text-[#5C3408] hover:bg-[#F7DFBD]"
                              >
                                اسأل هنا
                              </button>
                            </div>
                          </div>
                          <p className="text-xs leading-relaxed text-[#2C2640]">{seg.text}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#D6D0E8] bg-[#FAF9FE] p-6 text-center text-xs text-[#6B6682]">
                  اضغط &laquo;توليد البودكاست&raquo; لتحويل المصادر المفعّلة إلى حوار صوتي تفاعلي.
                </div>
              )}
            </div>
          ) : null}

          {/* TAB 2: Dependency Mind Map */}
          {activeTab === 'mind_map' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-cairo text-sm font-bold text-[#231B42]">الخريطة الذهنية التفاعلية</h3>
                  <p className="text-[11px] text-[#6B6682]">
                    ملوّنة حسب إتقانك. اضغط على أي عقدة لحصر الدردشة فيها.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={artifactLoading.mind_map}
                  onClick={() => handleGenerateArtifact('mind_map', Boolean(mindMapData))}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#4D3C82] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3E306B] disabled:opacity-50"
                >
                  {artifactLoading.mind_map ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <GitBranch className="h-3.5 w-3.5 text-[#F0B775]" />
                  )}
                  <span>{mindMapData ? 'تحديث الخريطة' : 'بناء الخريطة'}</span>
                </button>
              </div>

              {mindMapData?.nodes?.length ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold">
                    <span className="rounded bg-[#EFF8F3] px-1.5 py-0.5 text-[#174D31]">إتقان ≥80%</span>
                    <span className="rounded bg-[#F2EFFA] px-1.5 py-0.5 text-[#3A2B6B]">تقدّم 40–79%</span>
                    <span className="rounded bg-[#FDF5E9] px-1.5 py-0.5 text-[#5C3408]">بحاجة مراجعة</span>
                  </div>
                  <div className="space-y-2">
                    {mindMapData.nodes.map((node) => {
                      const isNested = Boolean(node.parentId);
                      const mastery = Math.round(Number(node.mastery || 0));
                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => handleSelectMindMapNode(node)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-right transition-colors ${getMasteryNodeTone(
                            mastery
                          )} ${isNested ? 'mr-4 w-[calc(100%-1rem)]' : ''}`}
                        >
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-bold">
                              {node.code ? `${node.code} · ` : ''}
                              {node.title}
                            </span>
                            <span className="text-[10px] opacity-80">{node.unitType}</span>
                          </div>
                          <span
                            className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums ${getMasteryBadgeTone(
                              mastery
                            )}`}
                          >
                            {mastery}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#D6D0E8] bg-[#FAF9FE] p-6 text-center text-xs text-[#6B6682]">
                  اضغط &laquo;بناء الخريطة&raquo; لعرض هيكل الوحدات ملوّناً بمستوى إتقانك الفعلي.
                </div>
              )}
            </div>
          ) : null}

          {/* TAB 3: Quizlet SRS 3D Flashcards */}
          {activeTab === 'flashcards' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-cairo text-sm font-bold text-[#231B42]">بطاقات المراجعة السريعة</h3>
                  <p className="text-[11px] text-[#6B6682]">
                    اضغط البطاقة للقلب وسجّل إتقانك لتحديث الخريطة الذهنية.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={artifactLoading.flashcards}
                  onClick={() => handleGenerateArtifact('flashcards', flashcards.length > 0)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#4D3C82] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3E306B] disabled:opacity-50"
                >
                  {artifactLoading.flashcards ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Layers className="h-3.5 w-3.5 text-[#F0B775]" />
                  )}
                  <span>{flashcards.length ? 'بطاقات جديدة' : 'توليد البطاقات'}</span>
                </button>
              </div>

              {activeCard ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-[#6B6682] tabular-nums">
                    <span>
                      بطاقة {cardIndex + 1} من {flashcards.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={cardIndex === 0}
                        onClick={() => {
                          setCardFlipped(false);
                          setCardIndex((i) => Math.max(0, i - 1));
                        }}
                        className="rounded-lg border border-[#E5E3F0] p-1 hover:bg-[#FAF9FE] disabled:opacity-40"
                        aria-label="البطاقة السابقة"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={cardIndex >= flashcards.length - 1}
                        onClick={() => {
                          setCardFlipped(false);
                          setCardIndex((i) => Math.min(flashcards.length - 1, i + 1));
                        }}
                        className="rounded-lg border border-[#E5E3F0] p-1 hover:bg-[#FAF9FE] disabled:opacity-40"
                        aria-label="البطاقة التالية"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* 3D Flip Card */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setCardFlipped((v) => !v)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setCardFlipped((v) => !v);
                      }
                    }}
                    className="group min-h-[200px] cursor-pointer [perspective:1000px]"
                  >
                    <div
                      className={`relative min-h-[200px] w-full transition-transform duration-500 [transform-style:preserve-3d] ${
                        cardFlipped ? '[transform:rotateY(180deg)]' : ''
                      }`}
                    >
                      {/* Front */}
                      <div className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl border border-[#DDD8EE] bg-[#FAF9FE] p-5 text-center [backface-visibility:hidden]">
                        <span className="mb-2 text-[10px] font-bold text-[#6B6682]">السؤال / المفهوم</span>
                        <div className="text-sm font-bold leading-relaxed text-[#231B42]">
                          <MathMarkdown forceDir="rtl" content={activeCard.front} />
                        </div>
                        {activeCard.hint ? (
                          <span className="mt-3 text-[11px] text-[#7A7491]">تلميح: {activeCard.hint}</span>
                        ) : null}
                        <span className="mt-4 inline-flex items-center gap-1 text-[10px] font-semibold text-[#4D3C82]">
                          <RotateCcw className="h-3 w-3" />
                          <span>اضغط لإظهار الإجابة</span>
                        </span>
                      </div>

                      {/* Back */}
                      <div className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl border border-[#C2B8DF] bg-[#F2EFFA] p-5 text-center [backface-visibility:hidden] [transform:rotateY(180deg)]">
                        <span className="mb-2 text-[10px] font-bold text-[#4D3C82]">الإجابة الموثّقة</span>
                        <div className="text-sm leading-relaxed text-[#231B42]">
                          <MathMarkdown forceDir="rtl" content={activeCard.back} />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={reviewingCard}
                      onClick={() => handleReviewCard('review')}
                      className="rounded-xl border border-[#ECC99A] bg-[#FDF5E9] px-3 py-2 text-xs font-bold text-[#5C3408] transition-colors hover:bg-[#F9E4C5] disabled:opacity-50"
                    >
                      أحتاج مراجعة
                    </button>
                    <button
                      type="button"
                      disabled={reviewingCard}
                      onClick={() => handleReviewCard('known')}
                      className="rounded-xl border border-[#9ED2B5] bg-[#EFF8F3] px-3 py-2 text-xs font-bold text-[#174D31] transition-colors hover:bg-[#D8EFE2] disabled:opacity-50"
                    >
                      أعرفها
                    </button>
                  </div>

                  {reviewFeedback ? (
                    <p className="text-center text-[11px] font-semibold text-[#4D3C82]">
                      {reviewFeedback}
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#D6D0E8] bg-[#FAF9FE] p-6 text-center text-xs text-[#6B6682]">
                  اضغط &laquo;توليد البطاقات&raquo; لإنشاء بطاقات مراجعة فورية من المصادر المفعّلة.
                </div>
              )}
            </div>
          ) : null}

          {/* TAB 4: Study Guide */}
          {activeTab === 'study_guide' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-cairo text-sm font-bold text-[#231B42]">دليل المذاكرة السريع</h3>
                  <p className="text-[11px] text-[#6B6682]">ملخص منظم ومستشهد به من المصادر المفعّلة.</p>
                </div>
                <button
                  type="button"
                  disabled={artifactLoading.study_guide}
                  onClick={() => handleGenerateArtifact('study_guide', Boolean(studyGuideMarkdown))}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#4D3C82] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3E306B] disabled:opacity-50"
                >
                  {artifactLoading.study_guide ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <BookOpen className="h-3.5 w-3.5 text-[#F0B775]" />
                  )}
                  <span>{studyGuideMarkdown ? 'تحديث الملخص' : 'إنشاء الملخص'}</span>
                </button>
              </div>
              {studyGuideMarkdown ? (
                <div className="rounded-xl border border-[#E5E3F0] bg-[#FAF9FE] p-4 text-xs leading-relaxed text-[#231B42]">
                  <MathMarkdown forceDir="rtl" content={studyGuideMarkdown} />
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#D6D0E8] bg-[#FAF9FE] p-6 text-center text-xs text-[#6B6682]">
                  اضغط &laquo;إنشاء الملخص&raquo; لاستخراج أبرز الأفكار والقوانين والتعريفات.
                </div>
              )}
            </div>
          ) : null}

          {/* TAB 5: Synthesis Notes -> Promote to Source Matrix Loop */}
          {activeTab === 'notes' ? (
            <div className="space-y-3">
              <div>
                <h3 className="font-cairo text-sm font-bold text-[#231B42]">دفتر الملاحظات التفاعلي</h3>
                <p className="text-[11px] text-[#6B6682]">
                  حوّل أي ملاحظة إلى مصدر رسمي داخل مصفوفة المصادر لتفهرسها وتُستخدم في الإجابات.
                </p>
              </div>

              {noteNotice ? (
                <div className="rounded-xl border border-[#DDD8EE] bg-[#F5F2FB] px-3 py-2 text-xs font-medium text-[#4D3C82]">
                  {noteNotice}
                </div>
              ) : null}

              {notesAuthRequired ? (
                <div className="rounded-xl border border-[#ECC99A] bg-[#FDF5E9] p-3 text-xs text-[#5C3408]">
                  سجّل دخولك لحفظ ملاحظاتك الخاصة وترقيتها إلى مصفوفة المصادر.
                </div>
              ) : (
                <form onSubmit={handleSaveManualNote} className="space-y-2 rounded-xl border border-[#E5E3F0] bg-[#FAF9FE] p-3">
                  <input
                    type="text"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="عنوان الملاحظة..."
                    className="w-full rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#1F1B30] focus:border-[#8B85C9] focus:outline-none"
                  />
                  <textarea
                    rows={3}
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="اكتب خلاصتك أو قاعدتك بصيغة نصية أو LaTeX..."
                    className="w-full resize-none rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#1F1B30] focus:border-[#8B85C9] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingNote || !noteTitle.trim() || !noteContent.trim()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#4D3C82] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3E306B] disabled:opacity-50"
                  >
                    {savingNote ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                    <span>حفظ الملاحظة</span>
                  </button>
                </form>
              )}

              {loadingNotes ? (
                <div className="flex items-center justify-center py-6 text-xs text-[#6B6682]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#4D3C82]" />
                </div>
              ) : notes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D6D0E8] bg-[#FAF9FE] p-4 text-center text-xs text-[#6B6682]">
                  ثبّت أي إجابة من المعلم الذكي أو أضف ملاحظتك الأولى بالأعلى.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {notes.map((note) => (
                    <div
                      key={note.id}
                      className="space-y-2 rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-cairo text-xs font-bold text-[#231B42]">{note.title}</h4>
                        {note.promoted_to_source ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#EFF8F3] px-1.5 py-0.5 text-[10px] font-bold text-[#174D31]">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>في المصفوفة</span>
                          </span>
                        ) : null}
                      </div>
                      <div className="line-clamp-4 text-xs leading-relaxed text-[#4A4561]">
                        <MathMarkdown forceDir="rtl" content={note.content_markdown} />
                      </div>
                      {!note.promoted_to_source ? (
                        <button
                          type="button"
                          disabled={promotingNoteId === note.id}
                          onClick={() => handlePromoteNote(note.id)}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#C9BFE3] bg-[#F5F2FB] px-2.5 py-1.5 text-[11px] font-bold text-[#4D3C82] transition-colors hover:bg-[#EAE4F7] disabled:opacity-50"
                        >
                          {promotingNoteId === note.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Sparkles className="h-3 w-3" />
                          )}
                          <span>تحويل إلى مصدر في المصفوفة</span>
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </aside>
    );
  };

  return (
    <div dir="rtl" className="flex h-full min-h-0 flex-col bg-[#F8F7FC] text-[#1F1B30]">
      {/* Top Studio Header */}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E3F0] bg-[#FFFFFF] px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          {!isDrawer ? (
            <Link
              to={`/curriculum/textbooks/${encodeURIComponent(textbookId)}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E3F0] bg-[#FAF9FE] px-2.5 py-1.5 text-xs font-semibold text-[#4D3C82] hover:bg-[#F0EDF8]"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">فهرس الكتاب</span>
            </Link>
          ) : null}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-[#4D3C82]" />
              <h1 className="truncate font-cairo text-sm font-bold text-[#231B42] sm:text-base">
                استوديو مِعيار · {bookTitle}
              </h1>
            </div>
            {headerSubtitle ? (
              <p className="truncate text-[11px] text-[#6B6682]">{headerSubtitle}</p>
            ) : null}
          </div>
        </div>

        {onClose ? (
          <button
            type="button"
            onClick={() => {
              stopAllAudio();
              onClose();
            }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5E3F0] text-[#5E5875] hover:bg-[#F0EDF8] hover:text-[#231B42]"
            aria-label="إغلاق الاستوديو"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </header>

      {/* Mobile / Drawer Pane Switcher */}
      <div
        className={`shrink-0 border-b border-[#E5E3F0] bg-[#FFFFFF] px-3 py-2 ${
          isDrawer ? 'block' : 'block lg:hidden'
        }`}
      >
        <div
          className={`grid gap-1 rounded-xl border border-[#ECEAF4] bg-[#F8F7FC] p-1 ${
            isStemMath ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          <button
            type="button"
            onClick={() => setMobilePane('chat')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold ${
              mobilePane === 'chat' ? 'bg-[#FFFFFF] text-[#4D3C82] shadow-xs' : 'text-[#6B6682]'
            }`}
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            <span>المعلم</span>
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('sources')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold ${
              mobilePane === 'sources' ? 'bg-[#FFFFFF] text-[#4D3C82] shadow-xs' : 'text-[#6B6682]'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>المصادر</span>
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('studio')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold ${
              mobilePane === 'studio' ? 'bg-[#FFFFFF] text-[#4D3C82] shadow-xs' : 'text-[#6B6682]'
            }`}
          >
            <Headphones className="h-3.5 w-3.5" />
            <span>الأدوات</span>
          </button>
          {isStemMath ? (
            <button
              type="button"
              onClick={() => setMobilePane('lab')}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold ${
                mobilePane === 'lab' ? 'bg-[#FFFFFF] text-[#4D3C82] shadow-xs' : 'text-[#6B6682]'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              <span>المختبر</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Main Content Layout */}
      {isDrawer ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          {mobilePane === 'sources' ? renderSourcesPane() : null}
          {mobilePane === 'chat' ? renderChatPane() : null}
          {mobilePane === 'studio' ? renderStudioToolsPane() : null}
          {mobilePane === 'lab' && isStemMath ? (
            <div className="h-full overflow-y-auto bg-[#F8F7FC] p-4">
              <ArgandDeMoivreLab />
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {/* Full-screen Desktop 3-Pane Spatial Workspace */}
          <div className="hidden min-h-0 flex-1 lg:grid lg:grid-cols-[290px_minmax(0,1fr)_360px]">
            <div className="min-h-0 overflow-hidden border-l border-[#E5E3F0]">
              {renderSourcesPane()}
            </div>
            <div className="min-h-0 overflow-hidden">{renderChatPane()}</div>
            <div className="min-h-0 overflow-hidden border-r border-[#E5E3F0]">
              {renderStudioToolsPane()}
            </div>
          </div>

          {/* Mobile / Tablet single active pane */}
          <div className="min-h-0 flex-1 overflow-hidden lg:hidden">
            {mobilePane === 'sources' ? renderSourcesPane() : null}
            {mobilePane === 'chat' ? renderChatPane() : null}
            {mobilePane === 'studio' ? renderStudioToolsPane() : null}
            {mobilePane === 'lab' && isStemMath ? (
              <div className="h-full overflow-y-auto bg-[#F8F7FC] p-4">
                <ArgandDeMoivreLab />
              </div>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
