import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { questionBankService } from '../../services/questionBankService';
import { hierarchyService } from '../../services/hierarchyService';
import { Question, Country, GradeLevel, Subject } from '../../types';
import { Loader2, Plus, Edit, Trash2, Search, Filter, Globe, BookOpen, Layers, CheckCircle2, Award } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';

export function AdminQuestions() {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Hierarchy Metadata for central filtering
  const [countries, setCountries] = useState<Country[]>([]);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  // Filter States
  const [selectedCountry, setSelectedCountry] = useState<string>('all');
  const [selectedGrade, setSelectedGrade] = useState<string>('all');
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('all');
  const [ministerialFilter, setMinisterialFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    async function init() {
      setIsLoading(true);
      try {
        const [qList, cntList, grdList, sbjList] = await Promise.all([
          questionBankService.getQuestions(),
          hierarchyService.getCountries(),
          hierarchyService.getGrades(),
          hierarchyService.getSubjects()
        ]);
        setQuestions(qList);
        setCountries(cntList);
        setGrades(grdList);
        setSubjects(sbjList);
      } catch (error) {
        console.error(error);
      } finally {
        setIsLoading(false);
      }
    }
    init();
  }, []);

  const handleDelete = async (id: string) => {
    setErrorMsg(null);
    try {
      await questionBankService.deleteQuestion(id);
      setQuestions(prev => prev.filter(q => q.id !== id));
      setConfirmDeleteId(null);
    } catch (error) {
      console.error(error);
      setErrorMsg('تعذر حذف السؤال. يرجى المحاولة مرة أخرى.');
    }
  };

  // Central Filtering
  const filteredQuestions = questions.filter(q => {
    if (selectedCountry !== 'all' && q.countryId && q.countryId !== selectedCountry) return false;
    if (selectedGrade !== 'all' && q.gradeId && q.gradeId !== selectedGrade) return false;
    if (selectedSubject !== 'all' && q.subjectId && q.subjectId !== selectedSubject) return false;
    if (selectedDifficulty !== 'all' && q.difficulty !== selectedDifficulty) return false;
    if (ministerialFilter === 'ministerial' && !q.isMinisterial) return false;
    if (ministerialFilter === 'regular' && q.isMinisterial) return false;
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      const matchText = q.questionText.toLowerCase().includes(query);
      const matchTopic = q.topic?.toLowerCase().includes(query);
      const matchSource = q.source?.toLowerCase().includes(query);
      if (!matchText && !matchTopic && !matchSource) return false;
    }
    return true;
  });

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-20">
      {/* Top Title Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black font-cairo text-slate-900 tracking-tight">بنك الأسئلة المركزي</h1>
          <p className="text-sm text-slate-500 mt-1">
            تصنيف وتقسيم بنك الأسئلة الموحد حسب الدولة والصف والمادة والفصل ومستوى الصعوبة ونوع السؤال الوزاري.
          </p>
        </div>
        <Link to="/admin/questions/new">
          <Button className="gap-2 bg-primary-600 hover:bg-primary-700 font-bold text-sm shadow-sm">
            <Plus className="w-5 h-5" /> إضافة سؤال جديد
          </Button>
        </Link>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline">إغلاق</button>
        </div>
      )}

      {/* Central Classification Toolbar */}
      <Card className="border-slate-200 shadow-2xs bg-slate-50/70">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <Filter className="w-4 h-4 text-primary-600" />
            <span>فلترة وتصنيف بنك الأسئلة المركزي:</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {/* Country */}
            <div>
              <label className="text-[11px] font-bold text-slate-500 block mb-1">الدولة:</label>
              <select
                value={selectedCountry}
                onChange={(e) => setSelectedCountry(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 font-medium"
              >
                <option value="all">جميع الدول</option>
                {countries.map(c => (
                  <option key={c.id} value={c.id}>{c.flagEmoji} {c.nameAr}</option>
                ))}
              </select>
            </div>

            {/* Grade */}
            <div>
              <label className="text-[11px] font-bold text-slate-500 block mb-1">الصف الدراسي:</label>
              <select
                value={selectedGrade}
                onChange={(e) => setSelectedGrade(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 font-medium"
              >
                <option value="all">جميع الصفوف</option>
                {grades.map(g => (
                  <option key={g.id} value={g.id}>{g.nameAr}</option>
                ))}
              </select>
            </div>

            {/* Subject */}
            <div>
              <label className="text-[11px] font-bold text-slate-500 block mb-1">المادة الدراسية:</label>
              <select
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 font-medium"
              >
                <option value="all">جميع المواد</option>
                {subjects.map(s => (
                  <option key={s.id} value={s.id}>{s.nameAr}</option>
                ))}
              </select>
            </div>

            {/* Difficulty */}
            <div>
              <label className="text-[11px] font-bold text-slate-500 block mb-1">مستوى الصعوبة:</label>
              <select
                value={selectedDifficulty}
                onChange={(e) => setSelectedDifficulty(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 font-medium"
              >
                <option value="all">جميع المستويات</option>
                <option value="easy">سهل</option>
                <option value="medium">متوسط</option>
                <option value="hard">صعب</option>
                <option value="very_hard">تحدي / وزاري متقدم</option>
              </select>
            </div>

            {/* Ministerial Filter */}
            <div>
              <label className="text-[11px] font-bold text-slate-500 block mb-1">النمط الوزاري:</label>
              <select
                value={ministerialFilter}
                onChange={(e) => setMinisterialFilter(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 font-medium"
              >
                <option value="all">الكل (وزاري وعام)</option>
                <option value="ministerial">وزاري معتمد فقط</option>
                <option value="regular">تمارين منهجية عادية</option>
              </select>
            </div>
          </div>

          {/* Search bar */}
          <div className="relative pt-1">
            <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="البحث في نص السؤال، الموضوع، السنة الوزارية..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-3 pr-9 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-primary-500"
            />
          </div>
        </CardContent>
      </Card>

      {/* Results Count and List */}
      <div className="flex items-center justify-between text-xs text-slate-500 px-1">
        <span>النتائج المطابقة: <strong className="text-slate-900 font-bold">{filteredQuestions.length}</strong> سؤال</span>
      </div>

      <Card className="border-slate-200 shadow-2xs overflow-hidden">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-right rtl">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs">
                <tr>
                  <th className="p-3.5 font-bold text-slate-700">السؤال والموضوع</th>
                  <th className="p-3.5 font-bold text-slate-700">نوع الإجابة</th>
                  <th className="p-3.5 font-bold text-slate-700">الصعوبة</th>
                  <th className="p-3.5 font-bold text-slate-700">الصف / المادة</th>
                  <th className="p-3.5 font-bold text-slate-700">وزاري</th>
                  <th className="p-3.5 font-bold text-slate-700">الحالة</th>
                  <th className="p-3.5 font-bold text-slate-700 text-left">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredQuestions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-10 text-center text-slate-500">
                      لا توجد أسئلة تطابق الفلاتر المحددة.
                    </td>
                  </tr>
                ) : filteredQuestions.map(q => (
                  <tr key={q.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="p-3.5">
                      <div className="line-clamp-2 max-w-md font-medium text-slate-800 leading-relaxed">
                        {q.questionText}
                      </div>
                      {q.topic && (
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          الموضوع: {q.topic}
                        </div>
                      )}
                    </td>
                    <td className="p-3.5 text-slate-600 font-mono text-[11px]">
                      {q.questionType}
                    </td>
                    <td className="p-3.5">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        q.difficulty === 'easy' ? 'bg-emerald-50 text-emerald-700' :
                        q.difficulty === 'medium' ? 'bg-blue-50 text-blue-700' :
                        q.difficulty === 'hard' ? 'bg-amber-50 text-amber-700' :
                        'bg-rose-50 text-rose-700'
                      }`}>
                        {q.difficulty}
                      </span>
                    </td>
                    <td className="p-3.5 text-slate-600 text-[11px]">
                      <div>{q.countryId === 'iq' || !q.countryId ? 'العراق 🇮🇶' : q.countryId}</div>
                      <div className="text-slate-400 text-[10px]">{q.subjectId || 'الرياضيات'}</div>
                    </td>
                    <td className="p-3.5">
                      {q.isMinisterial ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                          <Award className="w-3 h-3 text-amber-600" /> {q.sourceYear ? `${q.sourceYear}` : 'وزاري'}
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[11px]">منهجي</span>
                      )}
                    </td>
                    <td className="p-3.5">
                      <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${
                        q.status === 'published' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {q.status === 'published' ? 'منشور' : 'مسودة'}
                      </span>
                    </td>
                    <td className="p-3.5 text-left">
                      <div className="flex items-center gap-1.5 justify-end">
                        <Link to={`/admin/questions/edit/${q.id}`}>
                          <Button variant="outline" size="sm" className="h-7 w-7 p-0 text-slate-600 hover:text-primary-600">
                            <Edit className="w-3.5 h-3.5" />
                          </Button>
                        </Link>
                        {confirmDeleteId === q.id ? (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleDelete(q.id)}
                              className="h-7 px-2 text-[11px] bg-rose-600 text-white border-rose-600 hover:bg-rose-700"
                            >
                              تأكيد
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setConfirmDeleteId(null)}
                              className="h-7 px-2 text-[11px]"
                            >
                              إلغاء
                            </Button>
                          </div>
                        ) : (
                          <Button 
                            variant="outline" 
                            size="sm" 
                            onClick={() => setConfirmDeleteId(q.id)} 
                            className="h-7 w-7 p-0 text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
