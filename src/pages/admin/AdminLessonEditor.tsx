import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { curriculumService } from '../../services/curriculumService';
import { Lesson } from '../../types';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { ArrowRight, Save, Loader2, FileText, CheckCircle } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';

export function AdminLessonEditor() {
  const { action, id, unitId, chapterId } = useParams<{ action: string, id?: string, unitId?: string, chapterId?: string }>();
  const navigate = useNavigate();
  const isEdit = action === 'edit';

  const [isLoading, setIsLoading] = useState(isEdit);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  
  const [formData, setFormData] = useState<Partial<Lesson>>({
    title: '',
    slug: '',
    description: '',
    content: '',
    videoUrl: '',
    duration: 15,
    order: 1,
    status: 'draft',
    learningObjectives: [],
  });

  useEffect(() => {
    if (isEdit && id) {
      curriculumService.getLesson(id).then(lesson => {
        if (lesson) setFormData(lesson);
        setIsLoading(false);
      });
    }
  }, [isEdit, id]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleObjectivesChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setFormData(prev => ({ ...prev, learningObjectives: val.split('\n').filter(s => s.trim()) }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      if (isEdit && id) {
        await curriculumService.updateLesson(id, formData);
      } else if (unitId && chapterId) {
        await curriculumService.addLesson({
          unitId,
          chapterId,
          title: formData.title || 'درس جديد',
          slug: formData.slug || `lesson-${Date.now()}`,
          description: formData.description || '',
          content: formData.content || '',
          videoUrl: formData.videoUrl || '',
          duration: Number(formData.duration) || 15,
          order: Number(formData.order) || 1,
          status: formData.status as any || 'draft',
          learningObjectives: formData.learningObjectives || [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      }
      navigate('/admin/curriculum');
    } catch (error) {
      console.error(error);
      setErrorMsg('حدث خطأ أثناء حفظ الدرس. يرجى المحاولة مرة أخرى.');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-20">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button onClick={() => navigate('/admin/curriculum')} className="p-2 bg-white rounded-full hover:bg-slate-100 transition-colors">
            <ArrowRight className="w-5 h-5 text-slate-600" />
          </button>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">
            {isEdit ? 'تعديل الدرس' : 'إضافة درس جديد'}
          </h1>
        </div>
        <Button onClick={handleSave} disabled={isSaving} className="gap-2">
          {isSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
          حفظ الدرس
        </Button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline">إغلاق</button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Editor Side */}
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>المعلومات الأساسية</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Input label="عنوان الدرس" name="title" value={formData.title} onChange={handleChange} required />
              <div className="grid grid-cols-2 gap-4">
                <Input label="الترتيب" type="number" name="order" value={formData.order?.toString()} onChange={handleChange} />
                <Input label="المدة (بالدقائق)" type="number" name="duration" value={formData.duration?.toString()} onChange={handleChange} />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">الحالة</label>
                <select 
                  name="status" 
                  value={formData.status} 
                  onChange={handleChange}
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none"
                >
                  <option value="draft">مسودة</option>
                  <option value="published">منشور</option>
                  <option value="archived">مؤرشف</option>
                </select>
              </div>
              <Input label="رابط الفيديو (اختياري)" name="videoUrl" value={formData.videoUrl} onChange={handleChange} dir="ltr" />
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">وصف قصير</label>
                <textarea 
                  name="description" 
                  value={formData.description} 
                  onChange={handleChange}
                  className="w-full p-3 rounded-xl border border-slate-200 focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none resize-none h-20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">أهداف الدرس (كل هدف في سطر)</label>
                <textarea 
                  value={formData.learningObjectives?.join('\n')} 
                  onChange={handleObjectivesChange}
                  className="w-full p-3 rounded-xl border border-slate-200 focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none resize-none h-24"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>محتوى الدرس (Markdown & Math)</CardTitle></CardHeader>
            <CardContent>
              <textarea 
                name="content" 
                value={formData.content} 
                onChange={handleChange}
                placeholder={'اكتب محتوى الدرس هنا باستخدام Markdown. للمعادلات الرياضية استخدم \u2066$$\u2069 أو \u2066$\u2069 مثل: \u2066$x^2$\u2069'}
                className="w-full p-4 rounded-xl border border-slate-200 focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none resize-y min-h-[400px] font-mono text-left rtl:text-right"
                dir="auto"
              />
            </CardContent>
          </Card>
        </div>

        {/* Preview Side */}
        <div className="space-y-6">
          <Card className="sticky top-6">
            <CardHeader className="bg-slate-50 border-b border-slate-100">
              <CardTitle className="text-slate-700 flex items-center gap-2">
                <FileText className="w-5 h-5" />
                معاينة المحتوى
              </CardTitle>
            </CardHeader>
            <CardContent className="p-6 max-h-[800px] overflow-y-auto">
              <div className="prose prose-slate prose-lg max-w-none rtl prose-headings:font-cairo">
                {formData.content ? (
                  <ReactMarkdown 
                    remarkPlugins={[remarkMath, remarkGfm]}
                    rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}
                  >
                    {formData.content}
                  </ReactMarkdown>
                ) : (
                  <p className="text-slate-400 text-center italic mt-10">المعاينة ستظهر هنا...</p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
