import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { 
  BookOpen, 
  Search, 
  Bookmark, 
  Clock, 
  CheckCircle, 
  ArrowLeft, 
  Sparkles, 
  FileText, 
  TrendingUp, 
  BookMarked,
  Layers,
  GraduationCap,
  Loader2
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { textbookService } from '../../services/textbookService';
import { Textbook, StudentTextbookProgress } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { useTranslation } from '../../i18n';

export function StudentTextbooks() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const [textbooks, setTextbooks] = useState<Textbook[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, StudentTextbookProgress>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadTextbooksAndProgress();
  }, [user?.uid]);

  async function loadTextbooksAndProgress() {
    setIsLoading(true);
    try {
      const tbList = await textbookService.getTextbooks();
      setTextbooks(tbList);

      // Fetch student progress if student is logged in
      if (user?.uid) {
        const progressList = await textbookService.getAllStudentProgress(user.uid);
        const map: Record<string, StudentTextbookProgress> = {};
        progressList.forEach(p => {
          map[p.textbookId] = p;
        });
        setProgressMap(map);
      }
    } catch (err) {
      console.error('Error loading student textbooks:', err);
    } finally {
      setIsLoading(false);
    }
  }

  // Calculate high-level metrics
  const totalBooks = textbooks.length;
  const progressItems = Object.values(progressMap);
  const totalPagesRead = progressItems.reduce((acc, p) => acc + (p.highestReadPage || 0), 0);
  const avgProgress = progressItems.length > 0 
    ? Math.round(progressItems.reduce((acc, p) => acc + (p.progressPercent || 0), 0) / progressItems.length)
    : 0;
  const totalTimeMinutes = Math.round(progressItems.reduce((acc, p) => acc + (p.totalTimeSpentSeconds || 0), 0) / 60);

  // Filtering
  const filteredTextbooks = textbooks.filter(tb => {
    const matchesSearch = tb.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (tb.edition && tb.edition.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (tb.grade && tb.grade.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesSubject = selectedSubject === 'all' || tb.subject === selectedSubject;
    return matchesSearch && matchesSubject;
  });

  return (
    <div className="space-y-6 sm:space-y-8 animate-fade-in pb-12 font-cairo min-w-0">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-3xl rtl:bg-gradient-to-l ltr:bg-gradient-to-r from-indigo-900 via-blue-900 to-slate-900 text-white p-5 sm:p-8 shadow-xl">
        <div className="absolute top-0 end-0 -me-16 -mt-16 w-64 h-64 rounded-full bg-blue-500/10 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 start-0 -ms-16 -mb-16 w-64 h-64 rounded-full bg-indigo-500/10 blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-3xl space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30 text-xs font-semibold backdrop-blur-md">
            <Sparkles className="w-3.5 h-3.5 text-blue-300" />
            <span>{isEn ? 'Interactive Digital Library • v2.0' : 'المكتبة الرقمية التفاعلية • الإصدار 2.0'}</span>
          </div>
          <h1 className="text-xl sm:text-3xl lg:text-4xl font-black text-white tracking-tight">
            {isEn ? 'Interactive Digital Textbooks' : 'الكتب المدرسية الرقمية التفاعلية'}
          </h1>
          <p className="text-slate-300 text-xs sm:text-sm leading-relaxed">
            {isEn
              ? 'Browse official Iraqi curriculum textbooks in crisp digital format with smart highlighting, note-taking, and an AI tutor linked to every page.'
              : 'تصفح كتب المنهج العراقي الرسمي المعتمدة بصيغة رقمية فائقة الوضوح، مع أدوات التظليل الذكية، وتدوين الملاحظات، والمساعد التعليمي الذكي المرتبط بكل صفحة.'}
          </p>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 min-w-0">
        <Card className="border-slate-200 shadow-sm hover:shadow-md transition-shadow min-w-0">
          <CardContent className="p-3.5 sm:p-4 flex items-center gap-3 sm:gap-4">
            <div className="p-2.5 sm:p-3 bg-blue-50 text-blue-600 rounded-2xl shrink-0">
              <BookOpen className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs text-slate-500 font-bold truncate">{isEn ? 'Registered Books' : 'الكتب المسجلة'}</p>
              <h3 className="text-lg sm:text-xl font-black text-slate-800 tabular-nums">{totalBooks}</h3>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm hover:shadow-md transition-shadow min-w-0">
          <CardContent className="p-3.5 sm:p-4 flex items-center gap-3 sm:gap-4">
            <div className="p-2.5 sm:p-3 bg-emerald-50 text-emerald-600 rounded-2xl shrink-0">
              <FileText className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs text-slate-500 font-bold truncate">{isEn ? 'Highest Page Read' : 'أعلى صفحة مقروءة'}</p>
              <h3 className="text-lg sm:text-xl font-black text-slate-800 tabular-nums">
                {totalPagesRead} <span className="text-xs font-normal text-slate-400">{isEn ? 'pages' : 'صفحة'}</span>
              </h3>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm hover:shadow-md transition-shadow min-w-0">
          <CardContent className="p-3.5 sm:p-4 flex items-center gap-3 sm:gap-4">
            <div className="p-2.5 sm:p-3 bg-indigo-50 text-indigo-600 rounded-2xl shrink-0">
              <TrendingUp className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs text-slate-500 font-bold truncate">{isEn ? 'Average Progress' : 'متوسط الإنجاز'}</p>
              <h3 className="text-lg sm:text-xl font-black text-slate-800 tabular-nums">{avgProgress}%</h3>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm hover:shadow-md transition-shadow min-w-0">
          <CardContent className="p-3.5 sm:p-4 flex items-center gap-3 sm:gap-4">
            <div className="p-2.5 sm:p-3 bg-amber-50 text-amber-600 rounded-2xl shrink-0">
              <Clock className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs text-slate-500 font-bold truncate">{isEn ? 'Reading Time' : 'وقت القراءة'}</p>
              <h3 className="text-lg sm:text-xl font-black text-slate-800 tabular-nums">
                {totalTimeMinutes} <span className="text-xs font-normal text-slate-400">{isEn ? 'min' : 'دقيقة'}</span>
              </h3>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="relative w-full sm:w-80">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input 
            placeholder={isEn ? 'Search textbooks...' : 'بحث في الكتب المدرسية...'} 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="ps-10 text-base sm:text-xs min-h-[44px] bg-slate-50 border-slate-200 focus:bg-white"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto no-scrollbar pb-1 sm:pb-0">
          <button
            onClick={() => setSelectedSubject('all')}
            className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
              selectedSubject === 'all' 
                ? 'bg-blue-600 text-white shadow-sm' 
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {isEn ? 'All Subjects' : 'جميع المواد'}
          </button>
          <button
            onClick={() => setSelectedSubject('الرياضيات')}
            className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
              selectedSubject === 'الرياضيات' 
                ? 'bg-blue-600 text-white shadow-sm' 
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {isEn ? 'Mathematics' : 'الرياضيات'}
          </button>
        </div>
      </div>

      {/* Textbooks Grid */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center p-16 space-y-4">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
          <p className="text-sm font-bold text-slate-600">
            {isEn ? 'Loading approved textbooks...' : 'جاري تحميل الكتب المدرسية المعتمدة...'}
          </p>
        </div>
      ) : filteredTextbooks.length === 0 ? (
        <div className="text-center p-12 bg-white rounded-2xl border border-dashed border-slate-300">
          <BookOpen className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-700">{isEn ? 'No matching textbooks found' : 'لم يتم العثور على كتب مطابقة'}</h3>
          <p className="text-xs text-slate-500 mt-1">{isEn ? 'Try adjusting your search or filters' : 'جرّب تغيير كلمات البحث أو المرشحات'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredTextbooks.map((tb) => {
            const prog = progressMap[tb.id];
            const hasStarted = prog && prog.lastReadPage > 0;
            const percent = prog?.progressPercent || 0;
            const lastPage = prog?.lastReadPage || 1;
            const printedPage = prog?.lastReadPrintedPage || lastPage;

            return (
              <div 
                key={tb.id}
                className="group bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col justify-between"
              >
                {/* Book Card Top / Cover Header */}
                <div>
                  <div className="h-36 bg-gradient-to-br from-blue-700 via-indigo-800 to-slate-900 p-5 relative overflow-hidden flex flex-col justify-between text-white">
                    <div className="absolute top-0 start-0 w-full h-full opacity-10 bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:16px_16px]" />
                    
                    <div className="flex items-center justify-between relative z-10">
                      <span className="px-2.5 py-1 bg-white/20 backdrop-blur-md rounded-lg text-[11px] font-bold text-white border border-white/20">
                        {tb.grade || (isEn ? 'Preparatory Stage' : 'المرحلة الإعدادية')}
                      </span>
                      <span className="px-2.5 py-1 bg-amber-400/20 text-amber-200 border border-amber-300/30 rounded-lg text-[10px] font-bold">
                        {tb.edition || (isEn ? 'Approved Edition' : 'طبعة معتمدة')}
                      </span>
                    </div>

                    <div className="relative z-10 flex items-center gap-3">
                      <div className="p-2.5 bg-white/10 backdrop-blur-md rounded-2xl border border-white/20">
                        <BookMarked className="w-6 h-6 text-blue-200" />
                      </div>
                      <div>
                        <h3 className="font-black text-lg text-white line-clamp-1">{tb.title}</h3>
                        <p className="text-xs text-blue-200">{tb.subject || (isEn ? 'Mathematics' : 'الرياضيات')}</p>
                      </div>
                    </div>
                  </div>

                  {/* Book Card Body */}
                  <div className="p-5 space-y-4">
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {tb.description ||
                        (isEn
                          ? 'Official curriculum textbook approved by the Iraqi Ministry of Education with the latest revisions.'
                          : 'الكتاب المنهجي الرسمي المعتمد من قبل وزارة التربية العراقية مع أحدث التنقيحات والمواضيع المقررة.')}
                    </p>

                    <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-500 bg-slate-50 p-3 rounded-2xl border border-slate-100">
                      <div>
                        <span className="text-slate-400 block">{isEn ? 'Total Pages:' : 'إجمالي الصفحات:'}</span>
                        <span className="font-bold text-slate-700">
                          {tb.totalPages || 120} {isEn ? 'pages' : 'صفحة'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">{isEn ? 'Chapters:' : 'الفصول المقررة:'}</span>
                        <span className="font-bold text-slate-700">
                          {tb.chapterSources?.length || tb.chapters?.length || tb.expectedChaptersCount || 6} {isEn ? 'chapters' : 'فصول'}
                        </span>
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-500 font-bold">{isEn ? 'Progress' : 'مستوى الإنجاز'}</span>
                        <span className="font-black text-blue-600">{percent}%</span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div 
                          className="h-full bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full transition-all duration-500"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      {hasStarted && (
                        <p className="text-[11px] text-slate-500">
                          {isEn ? 'Last read: page ' : 'آخر قراءة: صفحة '}
                          <span className="font-bold text-slate-800">{lastPage}</span>
                          {printedPage !== lastPage &&
                            (isEn ? ` (printed: p. ${printedPage})` : ` (مطبوعة: صـ ${printedPage})`)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Card Actions Footer */}
                <div className="p-4 sm:p-5 pt-0">
                  <Button 
                    onClick={() => navigate(`/student/textbooks/${tb.id}`)}
                    className="w-full min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white rounded-2xl py-3 font-bold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 group-hover:scale-[1.01]"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>
                      {hasStarted
                        ? isEn ? `Resume from p. ${lastPage}` : `متابعة القراءة من صـ ${lastPage}`
                        : isEn ? 'Open Textbook' : 'فتح الكتاب المنهجي'}
                    </span>
                    <ArrowLeft className="w-4 h-4 ms-auto ltr:rotate-180 rtl:group-hover:-translate-x-1 ltr:group-hover:translate-x-1 transition-transform" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
