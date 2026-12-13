import React, { useState, useEffect, useRef } from 'react';
import { flashcardService } from '../../services/flashcardService';
import { curriculumService } from '../../services/curriculumService';
import { aiLearningService } from '../../services/aiLearningService';
import { Flashcard, Chapter, Lesson, ContentWorkflowStatus, FlashcardAiClassification } from '../../types';
import { 
  Zap, 
  Upload, 
  Sparkles, 
  Loader2, 
  CheckCircle, 
  AlertTriangle, 
  Trash2, 
  Eye, 
  Save, 
  ShieldCheck, 
  Tag, 
  FileImage,
  RefreshCw
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { Card, CardContent } from '../ui/Card';
import { Input } from '../ui/Input';

export function FlashcardsStudioTab() {
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(true);

  // Form State
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [topic, setTopic] = useState('التكامل غير المحدد');
  const [priority, setPriority] = useState<'high' | 'medium' | 'low'>('high');
  const [category, setCategory] = useState<'sign_error' | 'missing_constant' | 'simplification_trap' | 'domain_error' | 'formula_confusion' | 'other'>('missing_constant');
  const [status, setStatus] = useState<ContentWorkflowStatus>('draft');

  // Image Upload
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string>('image/jpeg');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Breakdown Fields
  const [title, setTitle] = useState('');
  const [simplifiedTitle, setSimplifiedTitle] = useState('');
  const [shortExplanation, setShortExplanation] = useState('');
  const [whyIsItWrong, setWhyIsItWrong] = useState('');
  const [howToAvoid, setHowToAvoid] = useState('');
  const [whatToRemember, setWhatToRemember] = useState('');
  const [relatedFormula, setRelatedFormula] = useState('');

  // AI Analysis State
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [aiClassificationResult, setAiClassificationResult] = useState<FlashcardAiClassification | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    loadInitialData();
  }, []);

  async function loadInitialData() {
    setIsLoadingList(true);
    try {
      const [cardsData, chaptersData] = await Promise.all([
        flashcardService.getFlashcards(),
        curriculumService.getChapters()
      ]);
      setCards(cardsData);
      setChapters(chaptersData);
      if (chaptersData.length > 0) {
        setSelectedChapterId(chaptersData[0].id);
        const lsnData = await curriculumService.getLessonsByChapter(chaptersData[0].id);
        setLessons(lsnData);
        if (lsnData.length > 0) setSelectedLessonId(lsnData[0].id);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingList(false);
    }
  }

  const handleChapterChange = async (chId: string) => {
    setSelectedChapterId(chId);
    try {
      const lsns = await curriculumService.getLessonsByChapter(chId);
      setLessons(lsns);
      if (lsns.length > 0) setSelectedLessonId(lsns[0].id);
      else setSelectedLessonId('');
    } catch (e) {
      console.error(e);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImageMimeType(file.type || 'image/jpeg');
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setImagePreview(result);
      const base64Data = result.split(',')[1];
      setImageBase64(base64Data);
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyzeWithAi = async () => {
    setErrorMessage(null);
    if (!imageBase64) {
      setErrorMessage('يرجى اختيار صورة أولاً لتحليلها');
      return;
    }

    setIsAnalyzing(true);
    setSuccessMessage(null);
    try {
      const currentChapter = chapters.find(c => c.id === selectedChapterId);
      
      // Call vision classification endpoint
      const classification = await aiLearningService.classifyFlashcardImage({
        imageBase64,
        mimeType: imageMimeType,
        availableChapters: chapters.map(c => ({ id: c.id, title: c.title }))
      });

      setAiClassificationResult(classification);

      // Auto-match chapter if found
      if (classification.chapterTitle) {
        const matched = chapters.find(c => c.title.includes(classification.chapterTitle));
        if (matched) {
          setSelectedChapterId(matched.id);
          const lsns = await curriculumService.getLessonsByChapter(matched.id);
          setLessons(lsns);
          if (classification.lessonTitle) {
            const matchedLsn = lsns.find(l => l.title.includes(classification.lessonTitle!));
            if (matchedLsn) setSelectedLessonId(matchedLsn.id);
          }
        }
      }

      if (classification.topic) setTopic(classification.topic);
      if (classification.priority) setPriority(classification.priority as any);
      if (classification.title) setTitle(classification.title);
      if (classification.whyIsItWrong) setWhyIsItWrong(classification.whyIsItWrong);
      if (classification.howToAvoid) setHowToAvoid(classification.howToAvoid);
      if (classification.whatToRemember) setWhatToRemember(classification.whatToRemember);
      if (classification.shortExample) setRelatedFormula(classification.shortExample);

      if (!classification.isReliable) {
        setStatus('needs_review' as any);
        setSuccessMessage('⚠️ تم فحص الصورة: تبدو مشوشة أو منخفضة الدقة وتحتاج إلى مراجعة يدوية (Needs Review).');
      } else {
        setSuccessMessage(`تم تحليل وتصنيف صورة الخطأ بنجاح بدقة ${(classification.confidence * 100).toFixed(0)}%!`);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'فشل تحليل الصورة بالذكاء الاصطناعي');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!imagePreview) {
      setErrorMessage('يرجى رفع صورة الخطأ الشائع');
      return;
    }
    if (!title) {
      setErrorMessage('يرجى كتابة عنوان للبطاقة');
      return;
    }

    setIsSaving(true);
    try {
      await flashcardService.createFlashcard({
        chapterId: selectedChapterId,
        lessonId: selectedLessonId || undefined,
        topic,
        title,
        originalImageUrl: imagePreview,
        priority,
        category,
        status,
        aiClassification: aiClassificationResult || undefined,
        aiClassificationStatus: aiClassificationResult ? 'pending' : undefined,
        aiExplanation: {
          simplifiedTitle: title,
          shortExplanation: whyIsItWrong,
          whyIsItWrong,
          howToAvoid,
          whatToRemember,
          relatedFormula
        }
      });

      setSuccessMessage('تم حفظ البطاقة بنجاح وإرسالها للمراجعة والاعتماد!');
      // Reset form
      setImagePreview(null);
      setImageBase64(null);
      setAiClassificationResult(null);
      setTitle('');
      setSimplifiedTitle('');
      setShortExplanation('');
      setWhyIsItWrong('');
      setHowToAvoid('');
      setWhatToRemember('');
      setRelatedFormula('');
      
      // Reload list
      const updated = await flashcardService.getFlashcards();
      setCards(updated);
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر حفظ البطاقة');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateStatus = async (cardId: string, newStatus: ContentWorkflowStatus) => {
    try {
      await flashcardService.updateFlashcard(cardId, { status: newStatus });
      setCards(prev => prev.map(c => c.id === cardId ? { ...c, status: newStatus } : c));
    } catch (e) {
      console.error(e);
    }
  };

  const handleDelete = async (cardId: string) => {
    setErrorMessage(null);
    try {
      await flashcardService.deleteFlashcard(cardId);
      setCards(prev => prev.filter(c => c.id !== cardId));
      setConfirmDeleteId(null);
    } catch (e: any) {
      console.error(e);
      setErrorMessage(e?.message || 'تعذر حذف البطاقة');
    }
  };

  return (
    <div className="space-y-8">
      {/* Introduction Banner */}
      <div className="bg-gradient-to-r from-amber-500 to-orange-600 text-white p-6 rounded-2xl shadow-lg flex items-center justify-between flex-wrap gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 bg-white/20 px-3 py-1 rounded-full text-xs font-bold mb-2">
            <Zap className="w-3.5 h-3.5 fill-yellow-200" />
            استوديو صور الأخطاء الشائعة ("قبل الامتحان بـ5 دقائق")
          </div>
          <h2 className="text-2xl font-black font-cairo">رفع وتحليل بطاقات المراجعة السريعة</h2>
          <p className="text-amber-100 text-xs sm:text-sm mt-1 max-w-2xl">
            ارفع صور الأخطاء الحقيقية من كراساتك وملازمك، ودع الذكاء الاصطناعي يستخرج منها الأسباب والحلول ويصنع بطاقات مصورة مركزة لطلاب السادس العلمي.
          </p>
        </div>
      </div>

      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-300 text-rose-900 rounded-xl flex items-center justify-between gap-2 text-sm font-bold">
          <span>{errorMessage}</span>
          <button type="button" onClick={() => setErrorMessage(null)} className="text-xs underline">
            إغلاق
          </button>
        </div>
      )}

      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl flex items-center gap-2 text-sm font-bold animate-fadeIn">
          <CheckCircle className="w-5 h-5 text-emerald-600" />
          {successMessage}
        </div>
      )}

      {/* Upload and Generation Form */}
      <form onSubmit={handleSaveCard} className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
        <h3 className="text-lg font-bold font-cairo text-slate-900 border-b border-slate-100 pb-3 flex items-center gap-2">
          <Upload className="w-5 h-5 text-amber-600" />
          إضافة بطاقة مصورة جديدة
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Chapter */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">الفصل المنهجي:</label>
            <select
              value={selectedChapterId}
              onChange={(e) => handleChapterChange(e.target.value)}
              className="w-full text-xs sm:text-sm border border-slate-200 rounded-xl p-2.5 bg-slate-50 focus:ring-2 focus:ring-amber-500"
            >
              {chapters.map(ch => (
                <option key={ch.id} value={ch.id}>{ch.title}</option>
              ))}
            </select>
          </div>

          {/* Lesson */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">الدرس المرتبط (اختياري):</label>
            <select
              value={selectedLessonId}
              onChange={(e) => setSelectedLessonId(e.target.value)}
              className="w-full text-xs sm:text-sm border border-slate-200 rounded-xl p-2.5 bg-slate-50 focus:ring-2 focus:ring-amber-500"
            >
              <option value="">عام لكامل الفصل</option>
              {lessons.map(lsn => (
                <option key={lsn.id} value={lsn.id}>{lsn.title}</option>
              ))}
            </select>
          </div>

          {/* Topic */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">الموضوع / الفكرة:</label>
            <Input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="مثلاً: تكامل الدوال المثلثية"
              required
            />
          </div>
        </div>

        {/* Image Upload Area */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-2">
              صورة الخطأ الشائع (تُحفظ كما هي بدون تعديل):
            </label>
            <div 
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-amber-300 hover:border-amber-500 rounded-2xl p-6 text-center cursor-pointer bg-amber-50/30 hover:bg-amber-50/60 transition-all space-y-2"
            >
              <FileImage className="w-10 h-10 text-amber-500 mx-auto" />
              <p className="text-xs font-bold text-slate-800">اضغط لرفع صورة الخطأ (PNG, JPG, WebP)</p>
              <p className="text-[11px] text-slate-500">أو اسحب الصورة وأفلتها هنا</p>
              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleFileSelect} 
                accept="image/*" 
                className="hidden" 
              />
            </div>
          </div>

          {/* Image Preview & AI Trigger */}
          <div className="flex flex-col items-center justify-center p-4 bg-slate-50 rounded-2xl border border-slate-200 min-h-[220px]">
            {imagePreview ? (
              <div className="space-y-3 w-full text-center">
                <div className="max-h-48 overflow-hidden rounded-xl border border-slate-200 bg-white flex items-center justify-center">
                  <img src={imagePreview} alt="معاينة" className="max-h-48 object-contain" />
                </div>
                <Button
                  type="button"
                  onClick={handleAnalyzeWithAi}
                  disabled={isAnalyzing}
                  className="bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-bold gap-2 text-xs shadow-md"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> جاري تحليل الصورة بالذكاء الاصطناعي...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" /> تحليل الصورة واستخراج الشرح تلقائياً
                    </>
                  )}
                </Button>
              </div>
            ) : (
              <p className="text-xs text-slate-400">ستظهر معاينة الصورة وزر التحليل الذكي هنا بعد الرفع</p>
            )}
          </div>
        </div>

        {/* Meta Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">الأولوية:</label>
            <select
              value={priority}
              onChange={(e: any) => setPriority(e.target.value)}
              className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-slate-50"
            >
              <option value="high">🚨 أولوية قصوى (خطأ متكرر جداً)</option>
              <option value="medium">⚠️ أولوية متوسطة</option>
              <option value="low">ℹ️ أولوية عادية</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">نوع الخطأ:</label>
            <select
              value={category}
              onChange={(e: any) => setCategory(e.target.value)}
              className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-slate-50"
            >
              <option value="missing_constant">نسيان ثابت التكامل (+ C)</option>
              <option value="sign_error">خطأ في الإشارات (السالب والموجب)</option>
              <option value="simplification_trap">فخ التبسيط والكسور</option>
              <option value="domain_error">خطأ في مجال الدالة أو الشروط</option>
              <option value="formula_confusion">خلط بين القوانين المتشابهة</option>
              <option value="other">أخرى</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">حالة النشر:</label>
            <select
              value={status}
              onChange={(e: any) => setStatus(e.target.value)}
              className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-slate-50"
            >
              <option value="draft">مسودة (Draft)</option>
              <option value="review">تحت المراجعة (Review)</option>
              <option value="approved">معتمد (Approved)</option>
              <option value="published">منشور للطلاب (Published)</option>
            </select>
          </div>
        </div>

        {/* Structured Breakdown Fields */}
        <div className="border-t border-slate-100 pt-4 space-y-4">
          <h4 className="text-sm font-bold text-slate-800 font-cairo flex items-center gap-1.5">
            <Tag className="w-4 h-4 text-amber-600" />
            بيانات وتحليل البطاقة (قابلة للتعديل والاعتماد)
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">عنوان البطاقة:</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثلاً: خطأ شائع: نسيان ثابت التكامل"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">العنوان المبسط (المركز):</label>
              <Input
                value={simplifiedTitle}
                onChange={(e) => setSimplifiedTitle(e.target.value)}
                placeholder="مثلاً: ⚠️ لا تنسَ C !"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">الشرح المختصر:</label>
            <textarea
              value={shortExplanation}
              onChange={(e) => setShortExplanation(e.target.value)}
              rows={2}
              className="w-full text-xs sm:text-sm border border-slate-200 rounded-xl p-3 focus:ring-2 focus:ring-amber-500 focus:outline-none"
              placeholder="شرح في جملة واحدة حول ما هو الخطأ وما الصواب"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-red-700 mb-1">لماذا هذا خطأ؟</label>
              <textarea
                value={whyIsItWrong}
                onChange={(e) => setWhyIsItWrong(e.target.value)}
                rows={3}
                className="w-full text-xs sm:text-sm border border-red-200 bg-red-50/40 rounded-xl p-3 focus:ring-2 focus:ring-red-500 focus:outline-none"
                placeholder="بيان السبب الرياضي الدقيق لعدم صحة الحل"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-emerald-700 mb-1">كيف تتجنبه في الامتحان؟</label>
              <textarea
                value={howToAvoid}
                onChange={(e) => setHowToAvoid(e.target.value)}
                rows={3}
                className="w-full text-xs sm:text-sm border border-emerald-200 bg-emerald-50/40 rounded-xl p-3 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                placeholder="الخطوات الذهبية والاحتياطات لتفادي الفخ"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-amber-800 mb-1">
              ماذا تتذكر في الامتحان؟ (القاعدة الذهبية المركزية):
            </label>
            <Input
              value={whatToRemember}
              onChange={(e) => setWhatToRemember(e.target.value)}
              placeholder="مثلاً: كل تكامل غير محدد = الناتج + C فوراً بدون تأجيل"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">القانون أو المعادلة المرتبطة (LaTeX):</label>
            <Input
              value={relatedFormula}
              onChange={(e) => setRelatedFormula(e.target.value)}
              placeholder="\int f(x)dx = F(x) + C"
              dir="ltr"
            />
          </div>
        </div>

        {/* Submit */}
        <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
          <Button
            type="submit"
            disabled={isSaving || !imagePreview || !title}
            className="bg-slate-900 hover:bg-slate-800 text-white font-bold gap-2 text-sm px-6"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            حفظ واعتماد البطاقة
          </Button>
        </div>
      </form>

      {/* Cards Management List */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold font-cairo text-slate-900 flex items-center gap-2">
            <Zap className="w-5 h-5 text-amber-600" />
            البطاقات المعتمدة والمنشورة ({cards.length})
          </h3>
          <Button size="sm" variant="outline" onClick={loadInitialData} className="gap-1 text-xs">
            <RefreshCw className="w-3.5 h-3.5" /> تحديث القائمة
          </Button>
        </div>

        {isLoadingList ? (
          <div className="p-12 text-center text-slate-500">
            <Loader2 className="w-8 h-8 animate-spin mx-auto text-amber-500 mb-2" />
            جاري تحميل البطاقات...
          </div>
        ) : cards.length === 0 ? (
          <Card className="text-center py-12 text-slate-500 text-sm">
            لا توجد بطاقات مرفوعة بعد. استخدم النموذج بالأعلى لرفع أول بطاقة مصورة!
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {cards.map((card) => (
              <Card key={card.id} className="overflow-hidden border border-slate-200 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="relative h-40 bg-slate-100 flex items-center justify-center overflow-hidden border-b border-slate-100">
                    <img src={card.originalImageUrl} alt={card.title} className="h-full w-full object-contain p-2" />
                    <span className={cn(
                      "absolute top-2 left-2 text-[10px] font-bold px-2 py-0.5 rounded-full shadow-xs",
                      card.status === 'published' ? "bg-emerald-600 text-white" :
                      card.status === 'approved' ? "bg-blue-600 text-white" :
                      card.status === 'review' ? "bg-amber-600 text-white" : "bg-slate-600 text-white"
                    )}>
                      {card.status}
                    </span>
                  </div>
                  <CardContent className="p-4 space-y-2">
                    <div className="text-xs font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded inline-block">
                      {card.topic}
                    </div>
                    <h4 className="font-bold text-sm text-slate-900 font-cairo">
                      {card.aiExplanation?.simplifiedTitle || card.title}
                    </h4>
                    {card.aiExplanation?.whatToRemember && (
                      <p className="text-xs text-slate-600 font-medium">
                        💡 {card.aiExplanation.whatToRemember}
                      </p>
                    )}
                  </CardContent>
                </div>

                <div className="p-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1">
                    {card.status !== 'published' ? (
                      <button
                        onClick={() => handleUpdateStatus(card.id, 'published')}
                        className="text-emerald-700 hover:text-emerald-800 font-bold"
                      >
                        نشر للطلاب
                      </button>
                    ) : (
                      <button
                        onClick={() => handleUpdateStatus(card.id, 'draft')}
                        className="text-slate-600 hover:text-slate-800"
                      >
                        إرجاع لمسودة
                      </button>
                    )}
                  </div>
                  {confirmDeleteId === card.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDelete(card.id)}
                        className="px-2 py-1 text-[11px] font-bold bg-red-600 text-white rounded hover:bg-red-700"
                      >
                        تأكيد الحذف
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 text-[11px] font-bold bg-slate-200 text-slate-700 rounded hover:bg-slate-300"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(card.id)}
                      className="text-red-500 hover:text-red-700 p-1"
                      title="حذف البطاقة"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
