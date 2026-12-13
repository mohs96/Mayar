import React, { useState, useEffect } from 'react';
import { 
  collection, 
  getDocs, 
  doc, 
  updateDoc, 
  query, 
  where, 
  limit, 
  writeBatch 
} from 'firebase/firestore';
import { db } from '../../firebase/config';
import { 
  MinisterialQuestion, 
  Flashcard, 
  TextbookPage, 
  Question,
  Chapter,
  Lesson 
} from '../../types';
import { curriculumService } from '../../services/curriculumService';
import { useAuthStore } from '../../store/authStore';
import { 
  Sparkles, 
  CheckCircle2, 
  XCircle, 
  Edit3, 
  Filter, 
  CheckCheck, 
  Loader2, 
  AlertTriangle, 
  BookOpen, 
  Zap, 
  HelpCircle,
  Copy,
  ChevronDown,
  RefreshCw,
  Info
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { Card, CardContent } from '../ui/Card';
import { Input } from '../ui/Input';

type ReviewTab = 'ministerial' | 'flashcards' | 'textbook';

interface MinisterialWithQuestion {
  ministerial: MinisterialQuestion;
  question?: Question;
}

export function AiReviewDashboard() {
  const { user, isLoading: isAuthLoading } = useAuthStore();
  const [activeTab, setActiveTab] = useState<ReviewTab>('ministerial');
  const [isLoading, setIsLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Curriculum data for reference
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);

  // Pending Items
  const [ministerialItems, setMinisterialItems] = useState<MinisterialWithQuestion[]>([]);
  const [flashcardItems, setFlashcardItems] = useState<Flashcard[]>([]);
  const [textbookItems, setTextbookItems] = useState<TextbookPage[]>([]);

  // Selection for bulk actions
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isProcessingBulk, setIsProcessingBulk] = useState(false);
  const [confirmReject, setConfirmReject] = useState(false);

  // Edit Modal/State
  const [editingItem, setEditingItem] = useState<{
    type: 'ministerial' | 'flashcard' | 'textbook';
    id: string;
    chapterId: string;
    lessonId: string;
    topic: string;
    difficulty?: string;
  } | null>(null);

  useEffect(() => {
    if (isAuthLoading) return;
    if (!user) {
      setIsLoading(false);
      return;
    }
    loadAllPendingData();
  }, [user, isAuthLoading]);

  async function loadAllPendingData() {
    setIsLoading(true);
    setStatusMessage(null);
    try {
      const [chaptersData] = await Promise.all([
        curriculumService.getChapters(true)
      ]);
      setChapters(chaptersData);

      // 1. Fetch Ministerial questions with AI suggestions
      const mSnap = await getDocs(query(collection(db, 'ministerialQuestions'), limit(60)));
      const mList: MinisterialQuestion[] = mSnap.docs.map(d => ({ id: d.id, ...d.data() } as MinisterialQuestion));
      
      // Filter for items that have AI classification pending or need review
      const pendingMinisterials = mList.filter(
        m => m.aiClassification && (m.aiClassificationStatus === 'pending' || !m.aiClassificationStatus)
      );

      // Fetch corresponding question text for preview
      const ministerialWithQ: MinisterialWithQuestion[] = [];
      for (const m of pendingMinisterials) {
        if (m.questionBankId) {
          try {
            const qSnap = await getDocs(query(collection(db, 'questionBank'), where('id', '==', m.questionBankId), limit(1)));
            const q = qSnap.docs[0]?.data() as Question | undefined;
            ministerialWithQ.push({ ministerial: m, question: q });
          } catch {
            ministerialWithQ.push({ ministerial: m });
          }
        } else {
          ministerialWithQ.push({ ministerial: m });
        }
      }
      setMinisterialItems(ministerialWithQ);

      // 2. Fetch Flashcards with AI suggestions
      const fSnap = await getDocs(query(collection(db, 'flashcards'), limit(60)));
      const fList: Flashcard[] = fSnap.docs.map(d => ({ id: d.id, ...d.data() } as Flashcard));
      const pendingFlashcards = fList.filter(
        f => f.aiClassification && (f.aiClassificationStatus === 'pending' || !f.aiClassificationStatus)
      );
      setFlashcardItems(pendingFlashcards);

      // 3. Fetch Textbook pages with AI linking suggestions
      const tSnap = await getDocs(query(collection(db, 'textbookPages'), limit(60)));
      const tList: TextbookPage[] = tSnap.docs.map(d => ({ id: d.id, ...d.data() } as TextbookPage));
      const pendingPages = tList.filter(
        p => p.aiLinking && (p.aiLinking.status === 'pending' || !p.aiLinking.status)
      );
      setTextbookItems(pendingPages);

    } catch (err: any) {
      console.warn('Notice loading AI suggestions:', err?.message || err);
    } finally {
      setIsLoading(false);
    }
  }

  // Handle Checkbox Selection
  const toggleSelect = (id: string) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const selectAllCurrent = () => {
    if (activeTab === 'ministerial') {
      const allIds = ministerialItems.map(m => m.ministerial.id);
      setSelectedIds(selectedIds.length === allIds.length ? [] : allIds);
    } else if (activeTab === 'flashcards') {
      const allIds = flashcardItems.map(f => f.id);
      setSelectedIds(selectedIds.length === allIds.length ? [] : allIds);
    } else {
      const allIds = textbookItems.map(t => t.id);
      setSelectedIds(selectedIds.length === allIds.length ? [] : allIds);
    }
  };

  // Bulk Approve
  const handleBulkApprove = async (overrideIds?: string[]) => {
    const targetIds = overrideIds && overrideIds.length > 0 ? overrideIds : selectedIds;
    if (targetIds.length === 0) return;
    setIsProcessingBulk(true);
    setStatusMessage(null);
    setErrorMessage(null);
    setConfirmReject(false);
    try {
      const batch = writeBatch(db);

      if (activeTab === 'ministerial') {
        for (const id of targetIds) {
          const item = ministerialItems.find(m => m.ministerial.id === id);
          if (!item) continue;
          const ref = doc(db, 'ministerialQuestions', id);
          const aiCls = item.ministerial.aiClassification;
          
          // Match chapter if exists in available chapters
          let targetChapterId = item.ministerial.chapterId;
          if (!targetChapterId && aiCls?.chapterTitle) {
            const matched = chapters.find(c => c.title.includes(aiCls.chapterTitle || ''));
            if (matched) targetChapterId = matched.id;
          }

          batch.update(ref, {
            aiClassificationStatus: 'approved',
            topic: aiCls?.topic || item.ministerial.topic,
            chapterId: targetChapterId || item.ministerial.chapterId,
            verificationStatus: 'verified',
            updatedAt: new Date().toISOString()
          });

          if (item.ministerial.questionBankId) {
            const qRef = doc(db, 'questionBank', item.ministerial.questionBankId);
            batch.update(qRef, {
              status: 'approved',
              topic: aiCls?.topic || item.question?.topic,
              chapterId: targetChapterId || item.question?.chapterId,
              difficulty: aiCls?.difficulty || item.question?.difficulty || 'medium',
              updatedAt: new Date().toISOString()
            });
          }
        }
        await batch.commit();
        setMinisterialItems(prev => prev.filter(m => !targetIds.includes(m.ministerial.id)));
      } else if (activeTab === 'flashcards') {
        for (const id of targetIds) {
          const f = flashcardItems.find(x => x.id === id);
          if (!f) continue;
          const ref = doc(db, 'flashcards', id);
          const aiCls = f.aiClassification;

          let targetChapterId = f.chapterId;
          if (!targetChapterId && aiCls?.chapterTitle) {
            const matched = chapters.find(c => c.title.includes(aiCls.chapterTitle || ''));
            if (matched) targetChapterId = matched.id;
          }

          batch.update(ref, {
            aiClassificationStatus: 'approved',
            status: 'approved',
            topic: aiCls?.topic || f.topic,
            chapterId: targetChapterId || f.chapterId,
            priority: aiCls?.priority || f.priority,
            category: aiCls?.mistakeCategory || f.category,
            updatedAt: new Date().toISOString()
          });
        }
        await batch.commit();
        setFlashcardItems(prev => prev.filter(f => !targetIds.includes(f.id)));
      } else {
        for (const id of targetIds) {
          const p = textbookItems.find(x => x.id === id);
          if (!p) continue;
          const ref = doc(db, 'textbookPages', id);
          batch.update(ref, {
            'aiLinking.status': 'approved',
            status: 'approved',
            chapterId: p.aiLinking?.suggestedChapterId || p.chapterId,
            lessonId: p.aiLinking?.suggestedLessonId || p.lessonId,
            title: p.aiLinking?.heading || p.title
          });
        }
        await batch.commit();
        setTextbookItems(prev => prev.filter(t => !targetIds.includes(t.id)));
      }

      setStatusMessage(`تم بنجاح اعتماد وتوثيق ${targetIds.length} عنصر ونقلها إلى حالة Approved!`);
      setSelectedIds(prev => prev.filter(id => !targetIds.includes(id)));
    } catch (err: any) {
      setErrorMessage(err?.message || 'فشل الاعتماد الجماعي');
    } finally {
      setIsProcessingBulk(false);
    }
  };

  // Bulk Reject
  const handleBulkReject = async () => {
    if (selectedIds.length === 0) return;

    setIsProcessingBulk(true);
    setErrorMessage(null);
    setConfirmReject(false);
    try {
      const batch = writeBatch(db);
      if (activeTab === 'ministerial') {
        for (const id of selectedIds) {
          const ref = doc(db, 'ministerialQuestions', id);
          batch.update(ref, {
            aiClassificationStatus: 'rejected',
            updatedAt: new Date().toISOString()
          });
        }
        await batch.commit();
        setMinisterialItems(prev => prev.filter(m => !selectedIds.includes(m.ministerial.id)));
      } else if (activeTab === 'flashcards') {
        for (const id of selectedIds) {
          const ref = doc(db, 'flashcards', id);
          batch.update(ref, {
            aiClassificationStatus: 'rejected',
            updatedAt: new Date().toISOString()
          });
        }
        await batch.commit();
        setFlashcardItems(prev => prev.filter(f => !selectedIds.includes(f.id)));
      } else {
        for (const id of selectedIds) {
          const ref = doc(db, 'textbookPages', id);
          batch.update(ref, {
            'aiLinking.status': 'rejected'
          });
        }
        await batch.commit();
        setTextbookItems(prev => prev.filter(t => !selectedIds.includes(t.id)));
      }

      setStatusMessage(`تم رفض مقترحات ${selectedIds.length} عنصر بنجاح.`);
      setSelectedIds([]);
    } catch (err: any) {
      setErrorMessage(err?.message || 'فشل رفض المقترحات');
    } finally {
      setIsProcessingBulk(false);
    }
  };

  // Save Manual Edit
  const handleSaveEdit = async () => {
    if (!editingItem) return;
    setErrorMessage(null);
    try {
      if (editingItem.type === 'ministerial') {
        const ref = doc(db, 'ministerialQuestions', editingItem.id);
        await updateDoc(ref, {
          chapterId: editingItem.chapterId,
          lessonId: editingItem.lessonId,
          topic: editingItem.topic,
          aiClassificationStatus: 'modified',
          verificationStatus: 'verified',
          updatedAt: new Date().toISOString()
        });

        // Also update questionBank
        const item = ministerialItems.find(m => m.ministerial.id === editingItem.id);
        if (item?.ministerial.questionBankId) {
          const qRef = doc(db, 'questionBank', item.ministerial.questionBankId);
          await updateDoc(qRef, {
            chapterId: editingItem.chapterId,
            lessonId: editingItem.lessonId,
            topic: editingItem.topic,
            difficulty: (editingItem.difficulty as any) || 'medium',
            status: 'approved',
            updatedAt: new Date().toISOString()
          });
        }
        setMinisterialItems(prev => prev.filter(m => m.ministerial.id !== editingItem.id));
      } else if (editingItem.type === 'flashcard') {
        const ref = doc(db, 'flashcards', editingItem.id);
        await updateDoc(ref, {
          chapterId: editingItem.chapterId,
          lessonId: editingItem.lessonId,
          topic: editingItem.topic,
          aiClassificationStatus: 'modified',
          status: 'approved',
          updatedAt: new Date().toISOString()
        });
        setFlashcardItems(prev => prev.filter(f => f.id !== editingItem.id));
      } else {
        const ref = doc(db, 'textbookPages', editingItem.id);
        await updateDoc(ref, {
          chapterId: editingItem.chapterId,
          lessonId: editingItem.lessonId,
          'aiLinking.status': 'approved',
          status: 'approved'
        });
        setTextbookItems(prev => prev.filter(t => t.id !== editingItem.id));
      }

      setEditingItem(null);
      setStatusMessage('تم حفظ التعديل اليدوي واعتماد العنصر بنجاح!');
    } catch (err: any) {
      setErrorMessage(err?.message || 'فشل حفظ التعديل');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-indigo-900 via-purple-900 to-slate-900 text-white p-6 rounded-2xl shadow-md flex items-center justify-between flex-wrap gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 bg-white/20 px-3 py-1 rounded-full text-xs font-bold mb-2">
            <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
            طبقة التصنيف الذكي ومراجعة البيانات (Human-in-the-Loop)
          </div>
          <h2 className="text-xl sm:text-2xl font-black font-cairo">لوحة مراجعة مقترحات الذكاء الاصطناعي (AI Suggestions)</h2>
          <p className="text-indigo-100 text-xs sm:text-sm mt-1 max-w-2xl">
            مراجعة وتدقيق اقتراحات الذكاء الاصطناعي للفصول والمواضيع وصور الأخطاء قبل اعتمادها النهائي. لا يتم نشر أي محتوى تلقائياً دون إشرافك المباشر.
          </p>
        </div>

        <Button
          onClick={loadAllPendingData}
          variant="outline"
          className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          تحديث الاقتراحات
        </Button>
      </div>

      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-300 text-rose-900 rounded-xl flex items-center justify-between gap-2 text-sm font-bold">
          <span>{errorMessage}</span>
          <button type="button" onClick={() => setErrorMessage(null)} className="text-xs underline">
            إغلاق
          </button>
        </div>
      )}

      {statusMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl flex items-center gap-2 text-sm font-bold animate-fadeIn">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
          {statusMessage}
        </div>
      )}

      {/* Navigation Sub-Tabs & Counts */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
          <button
            onClick={() => { setActiveTab('ministerial'); setSelectedIds([]); }}
            className={cn(
              "px-4 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-2",
              activeTab === 'ministerial' ? "bg-white text-indigo-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <HelpCircle className="w-4 h-4 text-emerald-600" />
            الأسئلة الوزارية المقترحة
            <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2 py-0.5 rounded-full">
              {ministerialItems.length}
            </span>
          </button>

          <button
            onClick={() => { setActiveTab('flashcards'); setSelectedIds([]); }}
            className={cn(
              "px-4 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-2",
              activeTab === 'flashcards' ? "bg-white text-indigo-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Zap className="w-4 h-4 text-amber-500" />
            بطاقات الأخطاء والملاحظات
            <span className="bg-amber-100 text-amber-800 text-[10px] font-black px-2 py-0.5 rounded-full">
              {flashcardItems.length}
            </span>
          </button>

          <button
            onClick={() => { setActiveTab('textbook'); setSelectedIds([]); }}
            className={cn(
              "px-4 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-2",
              activeTab === 'textbook' ? "bg-white text-indigo-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <BookOpen className="w-4 h-4 text-blue-600" />
            ربط صفحات الكتاب المنهجي
            <span className="bg-blue-100 text-blue-800 text-[10px] font-black px-2 py-0.5 rounded-full">
              {textbookItems.length}
            </span>
          </button>
        </div>

        {/* Bulk Action Controls */}
        <div className="flex items-center gap-2">
          <Button
            onClick={selectAllCurrent}
            variant="outline"
            size="sm"
            className="text-xs"
          >
            تحديد الكل ({selectedIds.length})
          </Button>

          <Button
            onClick={() => handleBulkApprove()}
            disabled={selectedIds.length === 0 || isProcessingBulk}
            size="sm"
            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1.5"
          >
            {isProcessingBulk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCheck className="w-3.5 h-3.5" />}
            اعتماد المحدد ({selectedIds.length})
          </Button>

          {confirmReject ? (
            <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 px-2.5 py-1 rounded-xl">
              <span className="text-[11px] font-bold text-red-800">رفض {selectedIds.length}؟</span>
              <Button
                onClick={handleBulkReject}
                disabled={isProcessingBulk}
                size="sm"
                className="bg-red-600 hover:bg-red-700 text-white text-xs h-7 px-2"
              >
                تأكيد
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmReject(false)}
                className="text-xs h-7 px-2"
              >
                إلغاء
              </Button>
            </div>
          ) : (
            <Button
              onClick={() => setConfirmReject(true)}
              disabled={selectedIds.length === 0 || isProcessingBulk}
              variant="outline"
              size="sm"
              className="text-red-600 border-red-200 hover:bg-red-50 text-xs gap-1"
            >
              <XCircle className="w-3.5 h-3.5" />
              رفض المحدد
            </Button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
          <p className="text-xs font-bold">جاري تحميل مقترحات الذكاء الاصطناعي المعلقة...</p>
        </div>
      ) : null}

      {/* ========================================================================= */}
      {/* 1. Ministerial Questions Tab */}
      {/* ========================================================================= */}
      {!isLoading && activeTab === 'ministerial' && (
        <div className="space-y-4">
          {ministerialItems.length === 0 ? (
            <div className="text-center py-16 bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2 opacity-80" />
              <h3 className="text-sm font-bold text-slate-700">لا توجد أسئلة وزارية معلقة للمراجعة</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                جميع الأسئلة الوزارية التي تم تصنيفها بالذكاء الاصطناعي معتمدة أو تم استيرادها مسبقاً.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {ministerialItems.map(({ ministerial: m, question: q }) => {
                const isSelected = selectedIds.includes(m.id);
                const ai = m.aiClassification;
                const dup = m.duplicateInfo;
                const chapterConf = Math.round((ai?.chapterConfidence || 0) * 100);
                const topicConf = Math.round((ai?.topicConfidence || 0) * 100);
                const isLowConfidence = (ai?.overallConfidence || 1) < 0.85;

                return (
                  <Card 
                    key={m.id} 
                    className={cn(
                      "transition-all border",
                      isSelected ? "border-indigo-400 bg-indigo-50/20" : "border-slate-200 hover:border-slate-300"
                    )}
                  >
                    <CardContent className="p-5">
                      <div className="flex items-start gap-4">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(m.id)}
                          className="mt-1 w-4 h-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500 cursor-pointer"
                        />

                        <div className="flex-1 space-y-3">
                          {/* Top Badges */}
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-black bg-emerald-100 text-emerald-900 px-2.5 py-0.5 rounded-full">
                              وزاري {m.year} - {m.round === 'first' ? 'الدور الأول' : m.round === 'second' ? 'الدور الثاني' : 'التكميلي'}
                            </span>

                            {isLowConfidence ? (
                              <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-900 text-xs font-bold px-2.5 py-0.5 rounded-full border border-amber-300">
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                يحتاج مراجعة (ثقة منخفضة)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 bg-blue-100 text-blue-900 text-xs font-bold px-2.5 py-0.5 rounded-full">
                                <Sparkles className="w-3 h-3 text-blue-600" />
                                اقتراح ذكي موثوق
                              </span>
                            )}

                            {/* Duplicate Warning */}
                            {dup && dup.matchStatus === 'duplicate' && (
                              <span className="inline-flex items-center gap-1 bg-red-100 text-red-900 text-xs font-bold px-2.5 py-0.5 rounded-full border border-red-300">
                                <Copy className="w-3 h-3 text-red-600" />
                                سؤال مكرر محتمل ({Math.round(dup.similarityScore * 100)}%)
                              </span>
                            )}
                            {dup && dup.matchStatus === 'similar' && (
                              <span className="inline-flex items-center gap-1 bg-purple-100 text-purple-900 text-xs font-bold px-2.5 py-0.5 rounded-full">
                                مشابه لسؤال سابق ({Math.round(dup.similarityScore * 100)}%)
                              </span>
                            )}
                          </div>

                          {/* Question Text */}
                          <p className="text-sm font-bold text-slate-900 font-cairo leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-100">
                            {q?.questionText || 'نص السؤال قيد المعالجة...'}
                          </p>

                          {/* AI Suggestions Box */}
                          {ai && (
                            <div className="bg-gradient-to-r from-indigo-50 to-slate-50 p-3.5 rounded-xl border border-indigo-100 space-y-2">
                              <div className="text-xs font-black text-indigo-900 flex items-center gap-1.5">
                                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                                التصنيف المقترح من الذكاء الاصطناعي:
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                                <div className="bg-white p-2 rounded-lg border border-indigo-100">
                                  <span className="text-slate-500 block text-[10px]">الفصل المقترح:</span>
                                  <span className="font-bold text-slate-800">{ai.chapterTitle || 'غير محدد'}</span>
                                  <span className="text-[10px] text-emerald-600 block mt-0.5">ثقة: {chapterConf}%</span>
                                </div>

                                <div className="bg-white p-2 rounded-lg border border-indigo-100">
                                  <span className="text-slate-500 block text-[10px]">الموضوع الدقيق:</span>
                                  <span className="font-bold text-slate-800">{ai.topic || 'غير محدد'}</span>
                                  <span className="text-[10px] text-emerald-600 block mt-0.5">ثقة: {topicConf}%</span>
                                </div>

                                <div className="bg-white p-2 rounded-lg border border-indigo-100">
                                  <span className="text-slate-500 block text-[10px]">الدرس / الوحدة:</span>
                                  <span className="font-bold text-slate-800">{ai.lessonTitle || ai.unitTitle || 'عام'}</span>
                                </div>

                                <div className="bg-white p-2 rounded-lg border border-indigo-100">
                                  <span className="text-slate-500 block text-[10px]">الصعوبة والنوع:</span>
                                  <span className="font-bold text-slate-800">{ai.difficulty || 'medium'} | {ai.questionType || 'essay'}</span>
                                </div>
                              </div>

                              {ai.explanation && (
                                <p className="text-[11px] text-slate-600 italic">
                                  سبب الاقتراح: {ai.explanation}
                                </p>
                              )}
                            </div>
                          )}

                          {/* Action Buttons for this card */}
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <Button
                              onClick={() => {
                                setEditingItem({
                                  type: 'ministerial',
                                  id: m.id,
                                  chapterId: m.chapterId || '',
                                  lessonId: m.lessonId || '',
                                  topic: ai?.topic || m.topic || '',
                                  difficulty: ai?.difficulty || q?.difficulty || 'medium'
                                });
                              }}
                              variant="outline"
                              size="sm"
                              className="text-xs gap-1 border-slate-300 hover:bg-slate-50"
                            >
                              <Edit3 className="w-3 h-3 text-slate-600" />
                              تعديل يدوي
                            </Button>

                            <Button
                              onClick={() => handleBulkApprove([m.id])}
                              size="sm"
                              disabled={isProcessingBulk}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              اعتماد التصنيف
                            </Button>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. Flashcards Tab */}
      {/* ========================================================================= */}
      {!isLoading && activeTab === 'flashcards' && (
        <div className="space-y-4">
          {flashcardItems.length === 0 ? (
            <div className="text-center py-16 bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2 opacity-80" />
              <h3 className="text-sm font-bold text-slate-700">لا توجد بطاقات أخطاء معلقة للمراجعة</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                جميع بطاقات الأخطاء والملاحظات مستقرة وتم اعتمادها.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {flashcardItems.map((f) => {
                const isSelected = selectedIds.includes(f.id);
                const ai = f.aiClassification;
                const isReliable = ai?.isReliable !== false;

                return (
                  <Card 
                    key={f.id} 
                    className={cn(
                      "transition-all border",
                      isSelected ? "border-amber-400 bg-amber-50/20" : "border-slate-200 hover:border-slate-300"
                    )}
                  >
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(f.id)}
                          className="mt-1 w-4 h-4 rounded text-amber-600 border-slate-300 focus:ring-amber-500 cursor-pointer"
                        />

                        <div className="flex-1 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full">
                              {f.category}
                            </span>
                            {!isReliable ? (
                              <span className="text-[10px] font-black bg-red-100 text-red-800 px-2 py-0.5 rounded-full border border-red-200">
                                ⚠️ صورة غير واضحة (Needs Review)
                              </span>
                            ) : (
                              <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                                ثقة: {Math.round((ai?.confidence || 0.9) * 100)}%
                              </span>
                            )}
                          </div>

                          <h4 className="font-bold text-slate-900 text-sm">{f.title}</h4>

                          {/* Image Thumbnail */}
                          {f.originalImageUrl && (
                            <div className="h-32 bg-slate-100 rounded-lg overflow-hidden border border-slate-200 flex items-center justify-center">
                              <img 
                                src={f.originalImageUrl} 
                                alt={f.title} 
                                className="h-full w-full object-contain"
                                referrerPolicy="no-referrer"
                              />
                            </div>
                          )}

                          {/* AI Breakdown */}
                          {ai && (
                            <div className="bg-slate-50 p-2.5 rounded-lg text-xs space-y-1.5 border border-slate-200 text-slate-700">
                              <div><span className="font-bold text-slate-900">الفصل المقترح:</span> {ai.chapterTitle || 'غير محدد'}</div>
                              <div><span className="font-bold text-slate-900">الموضوع:</span> {ai.topic || f.topic}</div>
                              {ai.goldenRule && <div><span className="font-bold text-amber-700">القاعدة الذهبية:</span> {ai.goldenRule}</div>}
                              {!isReliable && ai.unreliableReason && (
                                <p className="text-[10px] text-red-600 font-bold">
                                  ملاحظة الموثوقية: {ai.unreliableReason}
                                </p>
                              )}
                            </div>
                          )}

                          {/* Actions */}
                          <div className="flex items-center justify-end gap-2 pt-2">
                            <Button
                              onClick={() => {
                                setEditingItem({
                                  type: 'flashcard',
                                  id: f.id,
                                  chapterId: f.chapterId || '',
                                  lessonId: f.lessonId || '',
                                  topic: ai?.topic || f.topic
                                });
                              }}
                              variant="outline"
                              size="sm"
                              className="text-xs"
                            >
                              تعديل
                            </Button>
                            <Button
                              onClick={() => handleBulkApprove([f.id])}
                              size="sm"
                              disabled={isProcessingBulk}
                              className="bg-amber-600 hover:bg-amber-700 text-white text-xs"
                            >
                              اعتماد البطاقة
                            </Button>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. Textbook Linking Tab */}
      {/* ========================================================================= */}
      {!isLoading && activeTab === 'textbook' && (
        <div className="space-y-4">
          {textbookItems.length === 0 ? (
            <div className="text-center py-16 bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2 opacity-80" />
              <h3 className="text-sm font-bold text-slate-700">لا توجد صفحات كتاب معلقة للربط</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                جميع صفحات الكتاب مفهرسة ومرتبطة بدروس المنهج المقابلة.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {textbookItems.map((p) => {
                const isSelected = selectedIds.includes(p.id);
                const ai = p.aiLinking;

                return (
                  <Card 
                    key={p.id} 
                    className={cn(
                      "transition-all border",
                      isSelected ? "border-blue-400 bg-blue-50/20" : "border-slate-200 hover:border-slate-300"
                    )}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-start gap-4">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(p.id)}
                          className="mt-1 w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                        />

                        <div className="flex-1 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black bg-blue-100 text-blue-900 px-2.5 py-0.5 rounded-full">
                              الصفحة رقم {p.pageNumber}
                            </span>
                            <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                              ثقة الربط: {Math.round((ai?.confidence || 0.85) * 100)}%
                            </span>
                          </div>

                          <h4 className="font-bold text-sm text-slate-900">{p.title || ai?.heading || 'صفحة كتاب منهجي'}</h4>
                          <p className="text-xs text-slate-600 line-clamp-2">
                            {p.extractedText || p.summary || 'النص الأصلي للكتاب المنهجي محفوظ بدون أي تعديل.'}
                          </p>

                          {/* AI Linking Suggestion Box */}
                          {ai && (
                            <div className="bg-blue-50/50 border border-blue-100 p-3 rounded-xl text-xs space-y-1">
                              <div className="font-bold text-blue-900">الربط المقترح بالمنهج:</div>
                              <div className="flex flex-wrap gap-4 text-slate-700">
                                <div><span className="font-bold">الفصل:</span> {ai.suggestedChapterTitle || 'الفصل المنهجي المقابل'}</div>
                                <div><span className="font-bold">الدرس المقترح:</span> {ai.suggestedLessonTitle || 'الدرس المنهجي'}</div>
                              </div>
                              {ai.extractedKeyTopics && ai.extractedKeyTopics.length > 0 && (
                                <div className="flex items-center gap-1 flex-wrap pt-1">
                                  <span className="text-[10px] font-bold text-slate-500">المفاهيم المستخرجة:</span>
                                  {ai.extractedKeyTopics.map((top, idx) => (
                                    <span key={idx} className="bg-white border border-blue-200 text-blue-800 text-[10px] px-1.5 py-0.5 rounded">
                                      {top}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-2 pt-2">
                            <Button
                              onClick={() => {
                                setEditingItem({
                                  type: 'textbook',
                                  id: p.id,
                                  chapterId: p.chapterId || ai?.suggestedChapterId || '',
                                  lessonId: p.lessonId || ai?.suggestedLessonId || '',
                                  topic: p.title || ''
                                });
                              }}
                              variant="outline"
                              size="sm"
                              className="text-xs"
                            >
                              تعديل الربط
                            </Button>
                            <Button
                              onClick={() => handleBulkApprove([p.id])}
                              size="sm"
                              disabled={isProcessingBulk}
                              className="bg-blue-600 hover:bg-blue-700 text-white text-xs"
                            >
                              اعتماد وربط بالدرس
                            </Button>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* Manual Edit Modal */}
      {/* ========================================================================= */}
      {editingItem && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <Card className="w-full max-w-lg bg-white shadow-2xl rounded-2xl animate-scaleUp">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-bold text-slate-900 text-base font-cairo flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-indigo-600" />
                  تعديل التصنيف والربط المنهجي
                </h3>
                <button
                  onClick={() => setEditingItem(null)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الفصل المنهجي:</label>
                  <select
                    value={editingItem.chapterId}
                    onChange={(e) => setEditingItem({ ...editingItem, chapterId: e.target.value })}
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-slate-50"
                  >
                    <option value="">اختر الفصل...</option>
                    {chapters.map(c => (
                      <option key={c.id} value={c.id}>{c.title}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الموضوع الدقيق:</label>
                  <Input
                    value={editingItem.topic}
                    onChange={(e) => setEditingItem({ ...editingItem, topic: e.target.value })}
                    placeholder="مثال: مبرهنة رول"
                    className="text-xs"
                  />
                </div>

                {editingItem.type === 'ministerial' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">مستوى الصعوبة:</label>
                    <select
                      value={editingItem.difficulty || 'medium'}
                      onChange={(e) => setEditingItem({ ...editingItem, difficulty: e.target.value })}
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-slate-50"
                    >
                      <option value="easy">سهل</option>
                      <option value="medium">متوسط</option>
                      <option value="hard">صعب</option>
                      <option value="very_hard">صعب جداً (فخ وزاري)</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <Button
                  onClick={() => setEditingItem(null)}
                  variant="outline"
                  size="sm"
                  className="text-xs"
                >
                  إلغاء
                </Button>
                <Button
                  onClick={handleSaveEdit}
                  size="sm"
                  className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  حفظ واعتماد التعديل
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
