import React, { useState, useEffect, useRef } from 'react';
import { useAuthStore } from '../../store/authStore';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Loader2, Search, BookOpen, FileText, ExternalLink, Zap, ShieldAlert } from 'lucide-react';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Lesson, Question, Flashcard } from '../../types';
import { questionBankService } from '../../services/questionBankService';
import { cortexTelemetry } from '../../services/cortexTelemetry';
import { useTranslation, getLocalizedField } from '../../i18n';

export function StudentSearch() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const urlQuery = searchParams.get('q') ?? '';
  const [searchQuery, setSearchQuery] = useState(urlQuery);
  const lastHandledNavRef = useRef({ key: location.key, q: urlQuery });

  useEffect(() => {
    const prev = lastHandledNavRef.current;
    if (prev.key !== location.key || prev.q !== urlQuery) {
      lastHandledNavRef.current = { key: location.key, q: urlQuery };
      setSearchQuery((current) => (current === urlQuery ? current : urlQuery));
    }
  }, [location.key, urlQuery]);

  const [isSearching, setIsSearching] = useState(false);
  const [results, setResults] = useState<{
    lessons: Lesson[];
    ministerial: Question[];
    flashcards: Flashcard[];
    questions: Question[];
  }>({ lessons: [], ministerial: [], flashcards: [], questions: [] });
  
  useEffect(() => {
    const delayDebounceFn = setTimeout(async () => {
      const qLower = searchQuery.trim().toLowerCase();
      if (qLower.length < 2) {
        setResults({ lessons: [], ministerial: [], flashcards: [], questions: [] });
        return;
      }
      
      setIsSearching(true);
      try {
        const [lSnap, allQuestions, fSnap] = await Promise.all([
          getDocs(query(collection(db, 'lessons'), where('status', '==', 'published'))),
          questionBankService.getQuestions({ status: 'published' }),
          getDocs(query(collection(db, 'flashcards'), where('status', '==', 'published')))
        ]);

        const allLessons = lSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Lesson);
        const filteredLessons = allLessons.filter(l => 
          l.title?.toLowerCase().includes(qLower) || 
          l.titleEn?.toLowerCase().includes(qLower) ||
          l.description?.toLowerCase().includes(qLower) ||
          l.descriptionEn?.toLowerCase().includes(qLower) ||
          l.textbookExcerpt?.toLowerCase().includes(qLower)
        ).slice(0, 8);

        const matchedQuestions = allQuestions.filter(q => 
          q.questionText?.toLowerCase().includes(qLower) || 
          q.questionTextEn?.toLowerCase().includes(qLower) ||
          q.topic?.toLowerCase().includes(qLower) ||
          q.topicEn?.toLowerCase().includes(qLower) ||
          q.sourceYear?.toString().includes(qLower)
        );

        const ministerial = matchedQuestions.filter(q => q.isMinisterial).slice(0, 8);
        const regularQuestions = matchedQuestions.filter(q => !q.isMinisterial).slice(0, 8);

        const allCards = fSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Flashcard);
        const filteredCards = allCards.filter(f => 
          f.title?.toLowerCase().includes(qLower) || 
          f.topic?.toLowerCase().includes(qLower) ||
          f.aiExplanation?.whyIsItWrong?.toLowerCase().includes(qLower) ||
          f.aiExplanation?.whatToRemember?.toLowerCase().includes(qLower)
        ).slice(0, 8);

        const nextResults = {
          lessons: filteredLessons,
          ministerial,
          flashcards: filteredCards,
          questions: regularQuestions
        };
        setResults(nextResults);

        const totalFound =
          nextResults.lessons.length +
          nextResults.ministerial.length +
          nextResults.flashcards.length +
          nextResults.questions.length;
        cortexTelemetry.track('search_query', {
          query: searchQuery.trim(),
          resultCount: totalFound,
          language,
        });
      } catch(err) {
        console.error(err);
      } finally {
        setIsSearching(false);
      }
    }, 400);

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery]);

  const totalResultsCount = results.lessons.length + results.ministerial.length + results.flashcards.length + results.questions.length;

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      <div className="flex flex-col items-center justify-center py-6 text-center space-y-3">
        <h1 className="text-2xl font-black font-cairo text-slate-900">
          {isEn ? 'Comprehensive Curriculum Search' : 'البحث المنهجي الشامل'}
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 max-w-lg">
          {isEn
            ? 'Search across all curriculum lessons, official ministerial questions, and 5-minute pre-exam flashcards'
            : 'ابحث في جميع الدروس المنهجية، والأسئلة الوزارية الحقيقية، وبطاقات "قبل الامتحان بـ5 دقائق"'}
        </p>
        <div className="w-full max-w-2xl relative pt-2">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
          <input 
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isEn
                ? 'Search a topic: De Moivre, integration, Rolle, approximation, 2024...'
                : 'ابحث عن موضوع: ديموافر، التكامل، رول، التقريب، 2024...'
            }
            className="w-full ps-12 pe-4 py-3.5 rounded-2xl border-2 border-slate-200 focus:border-primary-500 focus:ring-4 focus:ring-primary-500/20 text-sm sm:text-base transition-all bg-white"
          />
        </div>
      </div>
      
      {isSearching ? (
        <div className="flex flex-col items-center justify-center py-12 text-slate-400 gap-2">
          <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
          <span className="text-xs">{isEn ? 'Searching curriculum sources...' : 'جاري البحث في مصادر المنهج...'}</span>
        </div>
      ) : searchQuery.trim().length >= 2 ? (
        <div className="space-y-8">
          {totalResultsCount === 0 ? (
            <div className="text-center text-slate-500 py-12 bg-white rounded-2xl border border-slate-200 text-sm">
              {isEn
                ? `No matching results for "${searchQuery}". Try other keywords like a chapter name or math concept.`
                : `لا توجد نتائج مطابقة لبحثك عن "${searchQuery}". جرّب كلمات رئيسية أخرى مثل اسم الفصل أو الفكرة الرياضية.`}
            </div>
          ) : (
            <>
              {/* 1. Lessons */}
              {results.lessons.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-lg font-bold font-cairo flex items-center gap-2 text-slate-800">
                    <BookOpen className="w-5 h-5 text-primary-600"/> 
                    {isEn ? `Curriculum Lessons (${results.lessons.length})` : `الدروس المنهجية (${results.lessons.length})`}
                  </h3>
                  <div className="grid gap-3">
                    {results.lessons.map(l => (
                      <Link
                        key={l.id}
                        to={`/student/lesson/${l.id}`}
                        onClick={() =>
                          cortexTelemetry.track('search_query', {
                            query: searchQuery.trim(),
                            resultCount: totalResultsCount,
                            clickedResultId: l.id,
                            clickedResultType: 'lesson',
                            language,
                          })
                        }
                      >
                        <div className="p-4 bg-white border border-slate-200 rounded-xl hover:border-primary-400 hover:shadow-sm transition-all flex justify-between items-center group">
                          <div>
                            <h4 className="font-bold text-slate-900 group-hover:text-primary-600 transition-colors text-sm">
                              {getLocalizedField(l.title, l.titleEn, language)}
                            </h4>
                            <p className="text-xs text-slate-500 line-clamp-1 mt-1">
                              {getLocalizedField(l.description, l.descriptionEn, language)}
                            </p>
                          </div>
                          <ExternalLink className="w-4 h-4 text-slate-300 group-hover:text-primary-500 shrink-0 ms-2" />
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. Ministerial Questions */}
              {results.ministerial.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-lg font-bold font-cairo flex items-center gap-2 text-emerald-800">
                    <ShieldAlert className="w-5 h-5 text-emerald-700"/> 
                    {isEn ? `Official Ministerial Questions (${results.ministerial.length})` : `الأسئلة الوزارية الرسمية (${results.ministerial.length})`}
                  </h3>
                  <div className="grid gap-3">
                    {results.ministerial.map(q => (
                      <Link
                        key={q.id}
                        to={`/student/question/${q.id}`}
                        onClick={() =>
                          cortexTelemetry.track('search_query', {
                            query: searchQuery.trim(),
                            resultCount: totalResultsCount,
                            clickedResultId: q.id,
                            clickedResultType: 'ministerial',
                            language,
                          })
                        }
                      >
                        <div className="p-4 bg-emerald-50/40 border border-emerald-200 rounded-xl hover:border-emerald-400 hover:bg-emerald-50/70 transition-all flex flex-col gap-2">
                          <div className="flex justify-between items-center">
                            <span className="text-xs bg-emerald-700 text-white px-2.5 py-0.5 rounded-full font-bold">
                              🇮🇶 {isEn ? `Ministerial ${q.sourceYear || 'Iraq'}` : `وزاري ${q.sourceYear || 'العراق'}`}
                            </span>
                            <span className="text-xs text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200 font-medium">
                              {getLocalizedField(q.topic, q.topicEn, language) || (isEn ? 'General' : 'عام')}
                            </span>
                          </div>
                          <p className="font-medium text-slate-900 text-xs sm:text-sm line-clamp-2 leading-relaxed">
                            {getLocalizedField(q.questionText, q.questionTextEn, language)}
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Flashcards ("Before the Exam in 5 Minutes") */}
              {results.flashcards.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-lg font-bold font-cairo flex items-center gap-2 text-amber-800">
                    <Zap className="w-5 h-5 text-amber-600 fill-amber-600"/> 
                    {isEn ? `5-Min Pre-Exam Flashcards (${results.flashcards.length})` : `بطاقات قبل الامتحان بـ5 دقائق (${results.flashcards.length})`}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {results.flashcards.map(f => (
                      <Link
                        key={f.id}
                        to="/student/flashcards"
                        onClick={() =>
                          cortexTelemetry.track('search_query', {
                            query: searchQuery.trim(),
                            resultCount: totalResultsCount,
                            clickedResultId: f.id,
                            clickedResultType: 'flashcard',
                            language,
                          })
                        }
                      >
                        <div className="p-4 bg-amber-50/40 border border-amber-200 rounded-xl hover:border-amber-400 hover:bg-amber-50/70 transition-all flex gap-3 items-center">
                          <div className="w-16 h-16 rounded-lg overflow-hidden bg-slate-100 shrink-0 border border-slate-200 flex items-center justify-center">
                            <img src={f.originalImageUrl} alt={f.title} className="w-full h-full object-cover" />
                          </div>
                          <div className="space-y-1 min-w-0">
                            <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded">
                              {f.topic}
                            </span>
                            <h4 className="font-bold text-xs sm:text-sm text-slate-900 truncate">
                              {f.aiExplanation?.simplifiedTitle || f.title}
                            </h4>
                            {f.aiExplanation?.whatToRemember && (
                              <p className="text-[11px] text-slate-600 truncate">
                                💡 {f.aiExplanation.whatToRemember}
                              </p>
                            )}
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. Regular Bank Questions */}
              {results.questions.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-lg font-bold font-cairo flex items-center gap-2 text-slate-800">
                    <FileText className="w-5 h-5 text-indigo-600"/> 
                    {isEn ? `Question Bank Practice (${results.questions.length})` : `تمارين وأسئلة بنك الأسئلة (${results.questions.length})`}
                  </h3>
                  <div className="grid gap-3">
                    {results.questions.map(q => (
                      <Link
                        key={q.id}
                        to={`/student/question/${q.id}`}
                        onClick={() =>
                          cortexTelemetry.track('search_query', {
                            query: searchQuery.trim(),
                            resultCount: totalResultsCount,
                            clickedResultId: q.id,
                            clickedResultType: 'question',
                            language,
                          })
                        }
                      >
                        <div className="p-4 bg-white border border-slate-200 rounded-xl hover:border-indigo-300 transition-all flex flex-col gap-1.5">
                          <div className="flex justify-between items-start">
                            <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-medium">
                              {getLocalizedField(q.topic, q.topicEn, language) || (isEn ? 'General' : 'عام')}
                            </span>
                          </div>
                          <p className="font-medium text-slate-800 line-clamp-2 text-xs sm:text-sm">
                            {getLocalizedField(q.questionText, q.questionTextEn, language)}
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : searchQuery.length > 0 ? (
        <div className="text-center text-slate-400 py-8 text-xs">
          {isEn ? 'Enter at least 2 characters for instant search.' : 'أدخل حرفين على الأقل للبحث الفوري عبر النظام المنهجي.'}
        </div>
      ) : null}
    </div>
  );
}
