import React, { useState } from 'react';
import { Exam, ExamQuestion, Question } from '../../types';
import { Button } from '../ui/Button';
import { Printer, KeyRound, X } from 'lucide-react';
import { MathMarkdown } from '../ui/MathMarkdown';

interface PrintablePaperExamProps {
  exam: Partial<Exam>;
  items: Array<{ examQuestion?: Partial<ExamQuestion>; question: Question; marks: number }>;
  selectedVariantCode?: string;
  onClose: () => void;
}

export function PrintablePaperExam({ exam, items, selectedVariantCode = 'A', onClose }: PrintablePaperExamProps) {
  const [showAnswerKey, setShowAnswerKey] = useState(false);

  // Order items according to selected variant if available
  const orderedItems = React.useMemo(() => {
    const variant = exam.variants?.find(v => v.modelCode === selectedVariantCode);
    if (!variant) return items;
    const map = new Map(items.map(it => [it.question.id, it]));
    const ordered = variant.questionOrder.map(qid => map.get(qid)).filter(Boolean) as typeof items;
    const extras = items.filter(it => !variant.questionOrder.includes(it.question.id));
    return [...ordered, ...extras];
  }, [exam.variants, items, selectedVariantCode]);

  const totalMarks = orderedItems.reduce((sum, it) => sum + Number(it.marks || 0), 0);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 overflow-y-auto p-4 md:p-8 print:static print:bg-white print:p-0" dir="rtl">
      <div className="max-w-4xl mx-auto bg-white rounded-2xl shadow-2xl overflow-hidden print:shadow-none print:rounded-none">
        {/* Toolbar (hidden on print) */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-100 border-b border-slate-200 print:hidden">
          <div className="flex items-center gap-3">
            <h3 className="font-bold text-slate-900">معاينة الورقة الامتحانية للطباعة (نموذج {selectedVariantCode})</h3>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant={showAnswerKey ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setShowAnswerKey(v => !v)}
              className="gap-1.5"
            >
              <KeyRound className="w-4 h-4" />
              {showAnswerKey ? 'إخفاء نموذج الإجابة' : 'تضمين نموذج الإجابة للمدرس'}
            </Button>
            <Button size="sm" onClick={() => window.print()} className="gap-1.5">
              <Printer className="w-4 h-4" /> طباعة / PDF
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              <X className="w-4 h-4" /> إغلاق
            </Button>
          </div>
        </div>

        {/* Printable Exam Sheet */}
        <div className="p-8 md:p-10 space-y-6 text-slate-900 font-cairo">
          {/* Official Header */}
          <div className="border-2 border-slate-800 rounded-xl p-5">
            <div className="grid grid-cols-3 gap-4 items-center text-sm">
              <div className="space-y-1">
                <p className="font-bold">{exam.paperExamConfig?.ministryHeader || 'جمهورية العراق - وزارة التربية'}</p>
                <p className="text-slate-700">{exam.paperExamConfig?.schoolName || 'منصة مِعيار التعليمية'}</p>
                <p className="text-slate-600">العام الدراسي: {exam.paperExamConfig?.academicYear || '2025 - 2026'}</p>
              </div>
              <div className="text-center space-y-1">
                <span className="inline-block px-3 py-1 border border-slate-800 rounded-lg font-extrabold text-base">
                  النموذج ({selectedVariantCode})
                </span>
                <h1 className="font-extrabold text-lg">{exam.title || 'أسئلة الامتحان'}</h1>
              </div>
              <div className="text-left space-y-1">
                <p className="font-bold">الدرجة الكلية: {totalMarks} درجة</p>
                <p className="text-slate-700">الوقت: {exam.durationMinutes || 60} دقيقة</p>
                <p className="text-slate-600">التاريخ: ____ / ____ / 202</p>
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-300 grid grid-cols-2 gap-4 text-sm">
              <div>اسم الطالب الثلاثي: ............................................................</div>
              <div>الصف والشعبة / الكود: ..................................................</div>
            </div>
            {(exam.instructions || exam.paperExamConfig?.notes) && (
              <p className="mt-3 text-xs text-slate-700 bg-slate-50 p-2 rounded border border-slate-200">
                <strong>ملاحظة:</strong> {exam.paperExamConfig?.notes || exam.instructions}
              </p>
            )}
          </div>

          {/* Questions List */}
          <div className="space-y-6">
            {orderedItems.map((item, idx) => {
              const q = item.question;
              return (
                <div key={q.id} className="pb-4 border-b border-slate-200 break-inside-avoid">
                  <div className="flex items-start justify-between gap-4 mb-2">
                    <div className="flex items-start gap-2 font-bold text-base">
                      <span className="shrink-0">س{idx + 1}:</span>
                      <div className="prose prose-slate max-w-none">
                        <MathMarkdown content={q.questionText} />
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-bold px-2.5 py-1 border border-slate-400 rounded-md">
                      ({item.marks} درجة)
                    </span>
                  </div>

                  {q.questionType === 'multiple_choice' && q.options && (
                    <div className="grid grid-cols-2 gap-2 mr-8 mt-2 text-sm">
                      {q.options.map((opt, oIdx) => (
                        <div key={oIdx} className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full border border-slate-500 inline-flex items-center justify-center text-xs">
                            {String.fromCharCode(1571 + oIdx)}
                          </span>
                          <span>{opt}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {q.questionType === 'true_false' && (
                    <div className="flex gap-8 mr-8 mt-2 text-sm font-medium">
                      <span>( &nbsp; ) صح</span>
                      <span>( &nbsp; ) خطأ</span>
                    </div>
                  )}

                  {q.questionType === 'matching' && q.matchingPairs && (
                    <div className="mr-8 mt-3 border border-slate-300 rounded-lg overflow-hidden text-sm">
                      <div className="grid grid-cols-2 bg-slate-100 font-bold p-2 border-b border-slate-300">
                        <div>القائمة (أ)</div>
                        <div>القائمة (ب)</div>
                      </div>
                      {q.matchingPairs.map((p, pIdx) => (
                        <div key={pIdx} className="grid grid-cols-2 p-2 border-b last:border-b-0 border-slate-200">
                          <div>{pIdx + 1}. {p.left}</div>
                          <div>[ &nbsp; ] {p.right}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {!['multiple_choice', 'true_false', 'matching'].includes(q.questionType) && (
                    <div className="mr-8 mt-3 h-20 border border-dashed border-slate-300 rounded-lg" />
                  )}

                  {showAnswerKey && (
                    <div className="mr-8 mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 space-y-1">
                      <p className="font-bold">الإجابة المعتمدة: {Array.isArray(q.correctAnswer) ? q.correctAnswer.join(' | ') : q.correctAnswer}</p>
                      {q.solution && (
                        <div className="text-slate-700">
                          <strong>خطوات الحل:</strong> <MathMarkdown content={q.solution} />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
