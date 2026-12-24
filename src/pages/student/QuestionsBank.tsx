import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { questionBankService } from '../../services/questionBankService';
import { Question } from '../../types';
import { Loader2, Search, Filter, BookOpen, Star, HelpCircle, ArrowRight } from 'lucide-react';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { useTranslation, getLocalizedField } from '../../i18n';

export function QuestionsBank() {
  const { t, language } = useTranslation();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // Filters
  const [difficulty, setDifficulty] = useState<string>('');
  const [type, setType] = useState<string>('');
  const [isMinisterial, setIsMinisterial] = useState<string>('');

  useEffect(() => {
    loadQuestions();
  }, [difficulty, type, isMinisterial]);

  async function loadQuestions() {
    setIsLoading(true);
    try {
      const filters: any = { status: 'published' };
      if (difficulty) filters.difficulty = difficulty;
      if (type) filters.questionType = type;
      if (isMinisterial === 'true') filters.isMinisterial = true;
      if (isMinisterial === 'false') filters.isMinisterial = false;
      
      const data = await questionBankService.getQuestions(filters);
      setQuestions(data);
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  }

  const getDifficultyColor = (diff: string) => {
    switch(diff) {
      case 'easy': return 'text-success-600 bg-success-50';
      case 'medium': return 'text-warning-600 bg-warning-50';
      case 'hard': return 'text-danger-600 bg-danger-50';
      case 'very_hard': return 'text-purple-600 bg-purple-50';
      default: return 'text-slate-600 bg-slate-50';
    }
  };

  const getDifficultyText = (diff: string) => {
    switch(diff) {
      case 'easy': return t('questions.difficultyEasy');
      case 'medium': return t('questions.difficultyMedium');
      case 'hard': return t('questions.difficultyHard');
      case 'very_hard': return t('questions.difficultyVeryHard');
      default: return diff;
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold font-cairo text-slate-900">
            {t('questions.bankTitle')}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-1">
            {t('questions.bankSubtitle')}
          </p>
        </div>
        <Link to="/student/ministerial" className="w-full sm:w-auto">
          <Button variant="outline" className="w-full sm:w-auto min-h-[44px] h-11 gap-2 font-bold">
            <Star className="w-5 h-5 text-warning-500" />
            {t('questions.allMinisterialFilterBtn')}
          </Button>
        </Link>
      </div>

      {/* Filters */}
      <Card className="border-slate-200">
        <CardContent className="p-3.5 sm:p-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            className="w-full h-12 px-3.5 rounded-xl border border-slate-200 focus:border-primary-500 focus:ring-1 outline-none text-base sm:text-sm text-slate-700 bg-white"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
          >
            <option value="">{t('questions.allDifficulties')}</option>
            <option value="easy">{t('questions.difficultyEasy')}</option>
            <option value="medium">{t('questions.difficultyMedium')}</option>
            <option value="hard">{t('questions.difficultyHard')}</option>
            <option value="very_hard">{t('questions.difficultyVeryHard')}</option>
          </select>
          <select
            className="w-full h-12 px-3.5 rounded-xl border border-slate-200 focus:border-primary-500 focus:ring-1 outline-none text-base sm:text-sm text-slate-700 bg-white"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">{t('questions.allTypes')}</option>
            <option value="multiple_choice">{t('questions.typeMcq')}</option>
            <option value="true_false">{t('questions.typeTrueFalse')}</option>
            <option value="numerical">{t('questions.numericalType')}</option>
            <option value="essay">{t('questions.typeEssay')}</option>
          </select>
          <select
            className="w-full h-12 px-3.5 rounded-xl border border-slate-200 focus:border-primary-500 focus:ring-1 outline-none text-base sm:text-sm text-slate-700 bg-white"
            value={isMinisterial}
            onChange={(e) => setIsMinisterial(e.target.value)}
          >
            <option value="">{t('questions.filterAllWithNote')}</option>
            <option value="true">{t('questions.filterMinisterialOnly')}</option>
            <option value="false">{t('questions.filterNonMinisterial')}</option>
          </select>
        </CardContent>
      </Card>

      {/* Questions List */}
      {isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
        </div>
      ) : questions.length === 0 ? (
        <div className="text-center py-20 bg-slate-50 rounded-xl border border-slate-100">
          <HelpCircle className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-slate-700">{t('questions.noQuestionsTitle')}</h3>
          <p className="text-slate-500 mt-2">{t('questions.noQuestionsMatch')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:gap-4">
          {questions.map((q) => (
            <Link key={q.id} to={`/student/question/${q.id}`} className="block group">
              <Card className="transition-all duration-200 hover:border-primary-300 hover:shadow-md">
                <CardContent className="p-4 sm:p-6">
                  <div className="flex flex-col md:flex-row justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-md ${getDifficultyColor(
                          q.difficulty
                        )}`}
                      >
                        {getDifficultyText(q.difficulty)}
                      </span>
                      {q.isMinisterial && (
                        <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-warning-100 text-warning-700 flex items-center gap-1">
                          <Star className="w-3 h-3" />{' '}
                          {q.sourceYear
                            ? t('questions.ministerialYearLabel', { year: q.sourceYear })
                            : t('questions.ministerialBadge')}
                        </span>
                      )}
                      <span className="text-xs font-medium px-2.5 py-1 rounded-md bg-slate-100 text-slate-600">
                        {getLocalizedField(q.topic, q.topicEn, language) || t('questions.generalTopic')}
                      </span>
                    </div>
                  </div>

                  <div className="text-slate-800 line-clamp-3">
                    <MathMarkdown
                      content={getLocalizedField(q.questionText, q.questionTextEn, language)}
                      className="prose-sm"
                    />
                  </div>

                  <div className="flex items-center justify-end mt-3.5 text-primary-600 font-bold text-xs sm:text-sm gap-1.5 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    {t('questions.viewAndSolve')} <ArrowRight className="w-4 h-4 ltr:rotate-180" />
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
