import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { questionBankService } from '../../services/questionBankService';
import { ministerialService, OfficialArchiveAnalytics } from '../../services/ministerialService';
import { MinisterialQuestion, MinisterialExamPaper, Question } from '../../types';
import {
  Loader2,
  BookOpen,
  Star,
  ArrowRight,
  TrendingUp,
  FileText,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { MinisterialBadgeBar } from '../../components/math/MinisterialBadgeBar';
import { useTranslation, getLocalizedField } from '../../i18n';

export function MinisterialQuestions() {
  const { t, language } = useTranslation();

  const formatRound = (roundKey?: string) => {
    switch (roundKey) {
      case 'first': return t('ministerial.roundFirst');
      case 'second': return t('ministerial.roundSecond');
      case 'third': return t('ministerial.roundThird');
      case 'preliminary': return t('ministerial.roundPreliminary');
      case 'supplementary': return t('ministerial.roundSupplementary');
      default: return roundKey || '';
    }
  };
  const [questions, setQuestions] = useState<Question[]>([]);
  const [papers, setPapers] = useState<MinisterialExamPaper[]>([]);
  const [ministerialMetadata, setMinisterialMetadata] = useState<Record<string, MinisterialQuestion>>({});
  const [analytics, setAnalytics] = useState<OfficialArchiveAnalytics | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [gradeId, setGradeId] = useState<string>('');
  const [year, setYear] = useState<string>('');
  const [round, setRound] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'questions' | 'papers'>('questions');

  useEffect(() => {
    loadAll();
  }, [gradeId, year, round]);

  async function loadAll() {
    setIsLoading(true);
    try {
      const [qData, mData, pData, archStats] = await Promise.all([
        questionBankService.getQuestions({ isMinisterial: true, status: 'published' }),
        questionBankService.getMinisterialQuestions({
          year: year ? Number(year) : undefined,
          round: round || undefined,
        }),
        ministerialService.getExamPapers({
          status: 'published',
          gradeId: gradeId || undefined,
          year: year ? Number(year) : undefined,
          round: round || undefined,
        }),
        ministerialService.getOfficialArchiveAnalytics(false),
      ]);

      const metaMap: Record<string, MinisterialQuestion> = {};
      mData.forEach(m => {
        metaMap[m.questionBankId] = m;
      });

      if (!year && !round) {
        const allMeta = await questionBankService.getMinisterialQuestions();
        allMeta.forEach(m => {
          metaMap[m.questionBankId] = m;
        });
      }

      const filteredQ = qData.filter(q => {
        if (gradeId && q.gradeId && q.gradeId !== gradeId) return false;
        if (year && Number(q.sourceYear || metaMap[q.id]?.year) !== Number(year)) return false;
        if (round && (q.sourceRound || metaMap[q.id]?.round) !== round) return false;
        return true;
      });

      setQuestions(filteredQ);
      setPapers(pData);
      setMinisterialMetadata(metaMap);
      setAnalytics(archStats);
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  }

  const yearsOptions = analytics?.yearsCovered || [];

  return (
    <div className="space-y-5 sm:space-y-6 max-w-6xl mx-auto pb-20 min-w-0 overflow-x-hidden">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-black font-cairo text-slate-900 dark:text-slate-100 flex items-center gap-3 leading-snug">
            <span className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Star className="w-5 h-5 fill-current" />
            </span>
            <span>{t('ministerial.title')}</span>
          </h1>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-2 leading-relaxed">
            {t('ministerial.subtitle')}
          </p>
        </div>
        <Link to="/student/questions" className="w-full sm:w-auto shrink-0">
          <Button variant="outline" className="w-full sm:w-auto min-h-[44px] gap-2 font-bold">
            {t('ministerial.fullBankBtn')} <ArrowRight className="w-4 h-4 ltr:rotate-180" />
          </Button>
        </Link>
      </div>

      {/* 100% Real Computed Analytics Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
        <Card className="border-border-hairline bg-surface-card">
          <CardContent className="p-5 sm:p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-primary-50 dark:bg-primary-500/15 text-primary-600 dark:text-primary-400 rounded-xl flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" strokeWidth={1.85} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {t('ministerial.statsLabel')}
              </p>
              <p className="text-xl sm:text-2xl font-black font-cairo text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                {t('ministerial.summaryCount', { questions: questions.length, papers: papers.length })}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border-hairline bg-surface-card">
          <CardContent className="p-5 sm:p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 rounded-xl flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5" strokeWidth={1.85} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {t('ministerial.topTopicLabel')}
              </p>
              <p className="text-base sm:text-lg font-black font-cairo text-slate-900 dark:text-slate-100 truncate mt-0.5">
                {analytics?.topTopicName || t('ministerial.noDataYet')}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border-hairline bg-surface-card">
          <CardContent className="p-5 sm:p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 rounded-xl flex items-center justify-center shrink-0">
              <Star className="w-5 h-5" strokeWidth={1.85} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {t('ministerial.coverageYears')}
              </p>
              <p className="text-xl font-black font-cairo text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                {analytics?.yearRangeLabel || t('ministerial.notSpecified')}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Real Topic Recurrence Chips */}
      {analytics && analytics.topTopics.length > 0 && (
        <Card className="border-border-hairline">
          <CardHeader className="pb-2.5">
            <CardTitle className="text-sm sm:text-base">{t('ministerial.topicDistribution')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {analytics.topTopics.slice(0, 6).map(tp => (
              <span key={tp.topic} className="px-3 py-1.5 rounded-full bg-amber-50 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/30 text-xs font-bold text-amber-900 dark:text-amber-200 tabular-nums">
                {t('ministerial.topicRecurrenceChip', {
                  topic: tp.topic,
                  count: tp.count,
                  percentage: tp.percentage,
                })}
              </span>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <Card className="border-border-hairline">
        <CardContent className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
          <select
            className="w-full min-h-[44px] h-11 px-4 rounded-xl border border-border-hairline bg-surface-subtle/60 focus:bg-surface-card focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/15 text-base sm:text-sm text-slate-800 dark:text-slate-100 transition-colors"
            value={gradeId}
            onChange={e => setGradeId(e.target.value)}
          >
            <option value="">{t('ministerial.allGrades')}</option>
            <option value="grade-6-primary">{t('ministerial.grade6Primary')}</option>
            <option value="grade-3-intermediate">{t('ministerial.grade3Intermediate')}</option>
            <option value="grade-6-preparatory">{t('ministerial.grade6Preparatory')}</option>
          </select>

          <select
            className="w-full min-h-[44px] h-11 px-4 rounded-xl border border-border-hairline bg-surface-subtle/60 focus:bg-surface-card focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/15 text-base sm:text-sm text-slate-800 dark:text-slate-100 transition-colors"
            value={year}
            onChange={e => setYear(e.target.value)}
          >
            <option value="">{t('ministerial.allYears')}</option>
            {yearsOptions.map(y => (
              <option key={y} value={String(y)}>{y}</option>
            ))}
          </select>

          <select
            className="w-full min-h-[44px] h-11 px-4 rounded-xl border border-border-hairline bg-surface-subtle/60 focus:bg-surface-card focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/15 text-base sm:text-sm text-slate-800 dark:text-slate-100 transition-colors"
            value={round}
            onChange={e => setRound(e.target.value)}
          >
            <option value="">{t('ministerial.allRounds')}</option>
            <option value="first">{t('ministerial.roundFirst')}</option>
            <option value="second">{t('ministerial.roundSecond')}</option>
            <option value="third">{t('ministerial.roundThird')}</option>
            <option value="preliminary">{t('ministerial.roundPreliminary')}</option>
            <option value="supplementary">{t('ministerial.roundSupplementary')}</option>
          </select>
        </CardContent>
      </Card>

      {/* Tabs */}
      <div className="w-full max-w-full min-w-0 flex gap-2 p-1 rounded-2xl bg-surface-subtle/80 border border-border-hairline overflow-x-auto no-scrollbar">
        <button
          onClick={() => setActiveTab('questions')}
          className={`flex-1 sm:flex-none px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'questions'
              ? 'bg-surface-card text-primary-700 dark:text-primary-300 shadow-[0_1px_3px_rgba(15,23,42,0.08)] border border-border-hairline/70'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
          }`}
        >
          {t('ministerial.tabQuestions', { count: questions.length })}
        </button>
        <button
          onClick={() => setActiveTab('papers')}
          className={`flex-1 sm:flex-none px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'papers'
              ? 'bg-surface-card text-primary-700 dark:text-primary-300 shadow-[0_1px_3px_rgba(15,23,42,0.08)] border border-border-hairline/70'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
          }`}
        >
          {t('ministerial.tabPapers', { count: papers.length })}
        </button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
        </div>
      ) : activeTab === 'papers' ? (
        papers.length === 0 ? (
          <div className="text-center py-16 bg-slate-50 rounded-xl border border-slate-100">
            <FileText className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-slate-700">{t('ministerial.noMatchingPapers')}</h3>
            <p className="text-sm text-slate-500 mt-1">{t('ministerial.noPapersPublishedHint')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {papers.map(paper => (
              <Card key={paper.id} className="border-slate-200">
                <CardContent className="p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                      <CheckCircle2 className="w-3.5 h-3.5" /> {t('ministerial.officialPaperBadge', { year: paper.year })}
                    </span>
                    <span className="text-xs font-bold text-slate-500">
                      {formatRound(paper.round)}
                    </span>
                  </div>
                  <h3 className="font-bold text-lg text-slate-900">
                    {getLocalizedField(paper.title, paper.titleEn, language)}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {getLocalizedField(paper.gradeName, paper.gradeNameEn, language)} •{' '}
                    {getLocalizedField(paper.branchName, paper.branchNameEn, language)} •{' '}
                    {getLocalizedField(paper.subjectName, paper.subjectNameEn, language)}
                  </p>

                  {paper.markDistribution?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-2">
                      {paper.markDistribution.map((md, idx) => (
                        <span key={idx} className="text-xs px-2.5 py-1 bg-slate-100 rounded-lg text-slate-700">
                          {md.chapterTitle}: <strong>{t('ministerial.marksBadge', { count: md.marks })}</strong>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-3 pt-3 border-t border-slate-100">
                    {paper.officialQuestionsUrl && (
                      <a href={paper.officialQuestionsUrl} target="_blank" rel="noreferrer" className="text-xs font-bold text-primary-600 flex items-center gap-1 hover:underline">
                        <ExternalLink className="w-3.5 h-3.5" /> {t('ministerial.downloadOfficialQuestions')}
                      </a>
                    )}
                    {paper.officialAnswersUrl && (
                      <a href={paper.officialAnswersUrl} target="_blank" rel="noreferrer" className="text-xs font-bold text-emerald-700 flex items-center gap-1 hover:underline">
                        <ExternalLink className="w-3.5 h-3.5" /> {t('ministerial.downloadAnswers')}
                      </a>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : questions.length === 0 ? (
        <div className="text-center py-20 bg-slate-50 rounded-xl border border-slate-100">
          <h3 className="text-lg font-bold text-slate-700">{t('ministerial.noMatchingQuestions')}</h3>
          <p className="text-slate-500 mt-2">{t('ministerial.noMatchingDesc')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {questions.map(q => {
            const meta = ministerialMetadata[q.id];
            const yr = meta?.year || q.sourceYear;
            const rd = meta?.round || q.sourceRound;
            return (
              <Link key={q.id} to={`/student/question/${q.id}`} className="block group min-w-0">
                <Card className="border-border-hairline transition-all duration-200 hover:-translate-y-0.5 hover:border-primary-300 dark:hover:border-primary-500/40 hover:shadow-[0_10px_24px_-8px_rgba(15,23,42,0.08)] dark:hover:shadow-[0_10px_24px_-8px_rgba(0,0,0,0.45)] overflow-hidden">
                  <CardContent className="p-5 sm:p-6 min-w-0">
                    <MinisterialBadgeBar
                      isMinisterial={true}
                      sourceYear={yr}
                      sourceRound={rd}
                      topic={getLocalizedField(q.topic, q.topicEn, language)}
                      tags={q.tags}
                      defaultMarks={q.defaultMarks}
                      difficulty={q.difficulty}
                      className="mb-3.5"
                    />

                    <div className="text-slate-800 dark:text-slate-100 line-clamp-3 font-medium min-w-0 overflow-x-auto leading-relaxed">
                      <MathMarkdown
                        content={getLocalizedField(q.questionText, q.questionTextEn, language)}
                        className="prose-sm dark:prose-invert"
                      />
                    </div>

                    <div className="flex items-center justify-end mt-4 pt-3 border-t border-border-hairline/70 text-primary-600 dark:text-primary-400 font-bold text-xs sm:text-sm gap-2">
                      <span>{t('ministerial.solveAndReview')}</span>
                      <ArrowRight className="w-4 h-4 transition-transform duration-150 rtl:group-hover:-translate-x-0.5 ltr:group-hover:translate-x-0.5 ltr:rotate-180" />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
