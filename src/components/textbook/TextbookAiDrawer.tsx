import React, { useState } from 'react';
import { 
  Bot, 
  Sparkles, 
  X, 
  Send, 
  Loader2, 
  HelpCircle, 
  BookOpen, 
  FileText, 
  CheckCircle2, 
  AlertCircle,
  Lightbulb,
  Copy,
  Check
} from 'lucide-react';
import { Button } from '../ui/Button';
import { textbookService } from '../../services/textbookService';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

interface TextbookAiDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  textbookId?: string;
  editionId?: string;
  textbookTitle: string;
  pageNumber: number;
  printedPageNumber?: number;
  pageText?: string;
  chapterTitle?: string;
  lessonTitle?: string;
  studentId?: string;
}

export function TextbookAiDrawer({
  isOpen,
  onClose,
  textbookId,
  editionId,
  textbookTitle,
  pageNumber,
  printedPageNumber,
  pageText,
  chapterTitle,
  lessonTitle,
  studentId
}: TextbookAiDrawerProps) {
  const [activeTab, setActiveTab] = useState<'ask' | 'quiz' | 'summary'>('ask');
  const [questionInput, setQuestionInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Copied state
  const [isCopied, setIsCopied] = useState(false);

  // Quiz state
  const [selectedQuizAnswers, setSelectedQuizAnswers] = useState<Record<number, string>>({});
  const [showQuizResults, setShowQuizResults] = useState(false);

  if (!isOpen) return null;

  const handleAsk = async (action: 'explain' | 'ask_question' | 'generate_quiz' | 'summarize', customQuestion?: string) => {
    setIsLoading(true);
    setErrorMsg(null);
    setShowQuizResults(false);
    setSelectedQuizAnswers({});

    try {
      const result = await textbookService.askAiAssistant({
        action,
        question: customQuestion || questionInput,
        textbookId,
        editionId,
        textbookTitle,
        pageNumber,
        printedPageNumber,
        pageText,
        chapterTitle,
        lessonTitle,
        studentId
      });
      setAiResponse(result);
      if (customQuestion) setQuestionInput('');
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message || 'حدث خطأ أثناء الاتصال بمساعد الكتاب.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  return (
    <div className="fixed inset-y-0 left-0 w-full sm:w-[480px] bg-slate-900 border-r border-slate-800 shadow-2xl z-50 flex flex-col text-white text-right rtl animate-in slide-in-from-left duration-200">
      {/* Header */}
      <div className="p-3.5 sm:p-4 pt-safe bg-slate-950 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-primary-500 to-indigo-600 flex items-center justify-center shadow-md shrink-0">
            <Sparkles className="w-4 h-4 text-amber-300" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold font-cairo text-sm text-white truncate">مساعد الكتاب المنهجي الذكي</h3>
            <span className="text-[10px] text-slate-400 block truncate">
              صفحة {printedPageNumber || pageNumber} · مستند إلى محتوى الوزارة الرسمي
            </span>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label="إغلاق مساعد الكتاب"
          className="w-11 h-11 flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Action Mode Tabs */}
      <div className="flex bg-slate-950/60 p-1.5 gap-1 border-b border-white/10 text-[11px] sm:text-xs">
        <button
          onClick={() => { setActiveTab('ask'); }}
          className={`flex-1 min-h-[40px] py-2 px-1 rounded-lg font-bold transition-all ${
            activeTab === 'ask' ? 'bg-primary-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
          }`}
        >
          سؤال وشرح
        </button>
        <button
          onClick={() => { 
            setActiveTab('quiz'); 
            handleAsk('generate_quiz');
          }}
          className={`flex-1 min-h-[40px] py-2 px-1 rounded-lg font-bold transition-all ${
            activeTab === 'quiz' ? 'bg-primary-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
          }`}
        >
          اختبر فهمك للصفحة
        </button>
        <button
          onClick={() => { 
            setActiveTab('summary'); 
            handleAsk('summarize');
          }}
          className={`flex-1 min-h-[40px] py-2 px-1 rounded-lg font-bold transition-all ${
            activeTab === 'summary' ? 'bg-primary-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
          }`}
        >
          ملخص القوانين
        </button>
      </div>

      {/* Main Content Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs leading-relaxed">
        {/* Quick Question Suggestions */}
        {activeTab === 'ask' && !aiResponse && !isLoading && (
          <div className="space-y-3 pt-2">
            <span className="text-[11px] font-bold text-slate-400 block">أسئلة مقترحة عن هذه الصفحة:</span>
            <div className="space-y-2">
              <button
                onClick={() => handleAsk('explain', 'اشرح لي الفكرة الرئيسية والقوانين في هذه الصفحة بالتفصيل مع مثال')}
                className="w-full text-right p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-white/10 text-slate-200 transition-all text-xs font-medium"
              >
                💡 اشرح الفكرة الأساسية وخطوات الحل في هذه الصفحة
              </button>
              <button
                onClick={() => handleAsk('ask_question', 'ما هي الشروط الرياضية الدقيقة لتطبيق القوانين الواردة هنا؟')}
                className="w-full text-right p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-white/10 text-slate-200 transition-all text-xs font-medium"
              >
                📐 ما هي الشروط الواجب توفرها لتطبيق هذا القانون؟
              </button>
              <button
                onClick={() => handleAsk('ask_question', 'ما هي أكثر الأخطاء الشائعة التي يقع فيها الطلاب في هذا الموضوع وزارياً؟')}
                className="w-full text-right p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-white/10 text-slate-200 transition-all text-xs font-medium"
              >
                ⚠️ ما هي الأفخاخ والأخطاء الوزارية الشائعة في هذه الصفحة؟
              </button>
            </div>
          </div>
        )}

        {/* Loading State */}
        {isLoading && (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 className="w-8 h-8 text-primary-400 animate-spin" />
            <span className="text-xs font-bold font-cairo">جاري تحليل الصفحة واستحضار الشرح المنهجي...</span>
          </div>
        )}

        {/* Error Message */}
        {errorMsg && (
          <div className="p-4 bg-red-950/60 border border-red-500/30 rounded-xl text-red-200 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Response Presentation */}
        {aiResponse && !isLoading && (
          <div className="space-y-4">
            {/* Page Reference Stamp */}
            <div className="p-2.5 rounded-lg bg-primary-950/50 border border-primary-500/30 flex items-center justify-between text-[11px] text-primary-300">
              <span className="font-bold flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5" /> {aiResponse.pageReference || `صفحة ${pageNumber}`}
              </span>
              <button 
                onClick={() => handleCopy(aiResponse.explanation || aiResponse.summary)}
                className="text-slate-400 hover:text-white flex items-center gap-1 text-[10px]"
              >
                {isCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {isCopied ? 'تم النسخ' : 'نسخ'}
              </button>
            </div>

            {/* Summary */}
            {aiResponse.summary && (
              <div className="p-3.5 bg-slate-800/90 rounded-xl border border-white/10 space-y-1">
                <span className="font-bold text-[11px] text-amber-300 block flex items-center gap-1">
                  <Lightbulb className="w-3.5 h-3.5" /> الفكرة الجوهرية:
                </span>
                <p className="text-slate-200 leading-relaxed text-xs">{aiResponse.summary}</p>
              </div>
            )}

            {/* Main Explanation */}
            {aiResponse.explanation && (
              <div className="p-3.5 bg-slate-800/60 rounded-xl border border-white/10 space-y-2">
                <span className="font-bold text-[11px] text-slate-300 block">الشرح والتوضيح:</span>
                <div className="prose prose-invert prose-xs max-w-none text-slate-200 leading-relaxed rtl">
                  <ReactMarkdown remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                    {aiResponse.explanation}
                  </ReactMarkdown>
                </div>
              </div>
            )}

            {/* Formula LaTeX if available */}
            {aiResponse.formulaLatex && (
              <div className="p-3 bg-slate-950 rounded-xl border border-primary-500/30 text-center overflow-x-auto text-primary-200 py-2">
                <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                  {`$$${aiResponse.formulaLatex}$$`}
                </ReactMarkdown>
              </div>
            )}

            {/* Common Mistake Trap Warning */}
            {aiResponse.commonMistakeTip && (
              <div className="p-3 bg-amber-950/40 border border-amber-500/40 rounded-xl space-y-1 text-amber-200">
                <span className="font-bold text-[11px] flex items-center gap-1 text-amber-400">
                  <AlertCircle className="w-3.5 h-3.5" /> احذر في الامتحان:
                </span>
                <p className="text-xs text-amber-100/90 leading-relaxed">{aiResponse.commonMistakeTip}</p>
              </div>
            )}

            {/* Quiz Questions Generated */}
            {aiResponse.quizQuestions && aiResponse.quizQuestions.length > 0 && (
              <div className="space-y-3 pt-2">
                <span className="font-bold text-xs text-slate-300 block">أسئلة تدريبية من هذه الصفحة:</span>
                {aiResponse.quizQuestions.map((q: any, idx: number) => (
                  <div key={idx} className="p-3.5 bg-slate-800 rounded-xl border border-white/10 space-y-2.5">
                    <span className="font-bold text-xs text-white block">
                      س {idx + 1}: {q.questionText}
                    </span>

                    {/* Options if MCQ */}
                    {q.options && q.options.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {q.options.map((opt: string, optIdx: number) => (
                          <button
                            key={optIdx}
                            onClick={() => setSelectedQuizAnswers(prev => ({ ...prev, [idx]: opt }))}
                            className={`w-full text-right p-2 rounded-lg text-xs font-medium border transition-all ${
                              selectedQuizAnswers[idx] === opt 
                                ? 'bg-primary-600 text-white border-primary-500 font-bold' 
                                : 'bg-slate-900/60 border-white/5 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    )}

                    {showQuizResults && (
                      <div className="p-2.5 bg-slate-950/80 rounded-lg border border-emerald-500/30 text-xs space-y-1">
                        <div className="text-emerald-400 font-bold">الإجابة الصحيحة: {q.correctAnswer}</div>
                        <div className="text-slate-300 text-[11px]">{q.explanation}</div>
                      </div>
                    )}
                  </div>
                ))}

                {!showQuizResults && (
                  <Button 
                    size="sm" 
                    onClick={() => setShowQuizResults(true)}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    عرض الحل والتقييم
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Input Box for Asking Custom Questions */}
      {activeTab === 'ask' && (
        <div className="p-3 pb-safe bg-slate-950 border-t border-white/10">
          <form 
            onSubmit={(e) => {
              e.preventDefault();
              if (questionInput.trim() && !isLoading) {
                handleAsk('ask_question', questionInput.trim());
              }
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              placeholder="اطرح سؤالك حول هذه الصفحة أو القوانين..."
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              disabled={isLoading}
              className="flex-1 min-h-[44px] bg-slate-800 border border-white/10 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-primary-500"
            />
            <Button
              type="submit"
              size="sm"
              disabled={!questionInput.trim() || isLoading}
              className="bg-primary-600 hover:bg-primary-700 text-white min-w-[44px] h-11 px-3 rounded-xl shrink-0"
            >
              <Send className="w-4 h-4 rotate-180" />
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}
