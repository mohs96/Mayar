import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { aiTutorService } from '../../services/aiTutorService';
import { useAuthStore } from '../../store/authStore';
import {
  Bot,
  CheckCircle2,
  Database,
  Loader2,
  Save,
  Settings,
  ShieldCheck,
  AlertTriangle,
  Activity,
  BookOpen,
} from 'lucide-react';

export function AdminSettings() {
  const { user } = useAuthStore();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [dailyLimit, setDailyLimit] = useState<number>(40);
  const [aiEnabled, setAiEnabled] = useState<boolean>(true);
  const [totalRequests, setTotalRequests] = useState<number>(0);
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setIsLoading(true);
      try {
        const [analyticsRes, healthRes] = await Promise.all([
          aiTutorService.getAdminAnalytics().catch(() => null),
          fetch('/api/health').then((r) => r.ok).catch(() => false),
        ]);
        if (!active) return;
        setApiHealthy(Boolean(healthRes));
        if (analyticsRes?.settings) {
          setDailyLimit(Number(analyticsRes.settings.dailyLimit || 40));
          setAiEnabled(analyticsRes.settings.enabled !== false);
        }
        if (analyticsRes?.summary) {
          setTotalRequests(Number(analyticsRes.summary.totalRequests || 0));
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveAiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      const safeLimit = Math.max(1, Math.min(500, Number(dailyLimit) || 40));
      await aiTutorService.updateAdminSettings(safeLimit, aiEnabled);
      setDailyLimit(safeLimit);
      setFeedback({ type: 'success', text: 'تم حفظ إعدادات المعلم الذكي بنجاح.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'تعذر حفظ الإعدادات. يرجى التحقق من الصلاحيات.' });
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-3xl font-bold font-cairo text-slate-900">إعدادات المنصة</h1>
        <p className="text-slate-600 mt-1">إدارة إعدادات التشغيل الفعلية ومراقبة جاهزية الخدمات.</p>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* AI Tutor Operational Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-primary-600" />
            إعدادات خدمة المعلم الذكي (AI Tutor)
          </CardTitle>
          <CardDescription>
            التحكم بالحصص اليومية للطلاب وحالة تفعيل المعلم الذكي في بيئة الإنتاج.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveAiSettings} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="الحد اليومي للاستفسارات لكل طالب"
                type="number"
                min={1}
                max={500}
                value={String(dailyLimit)}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
              />
              <div className="flex flex-col justify-end">
                <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <div>
                    <span className="font-bold text-sm text-slate-800 block">تفعيل المعلم الذكي للطلاب</span>
                    <span className="text-xs text-slate-500">إجمالي الطلبات المسجلة: {totalRequests}</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={aiEnabled}
                    onChange={(e) => setAiEnabled(e.target.checked)}
                    className="w-5 h-5 rounded text-primary-600 focus:ring-primary-500"
                  />
                </label>
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={isSaving} className="gap-2">
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                حفظ إعدادات المعلم الذكي
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Platform Launch & Infrastructure Summary */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-slate-700" />
            حالة بيئة التشغيل والصلاحيات
          </CardTitle>
          <CardDescription>
            ملخص حالة الخدمات الأساسية دون تعديل إعدادات الربط أو قواعد البيانات المعتمدة.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2 font-bold text-slate-800 mb-1">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                حساب الإدارة النشط
              </div>
              <p className="text-xs text-slate-600 truncate" dir="ltr">{user?.email || '—'}</p>
              <p className="text-[11px] text-emerald-700 font-bold mt-1">الدور: {user?.role}</p>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2 font-bold text-slate-800 mb-1">
                <Database className="w-4 h-4 text-primary-600" />
                خادم الواجهات البرمجية
              </div>
              <p className={`text-xs font-bold mt-2 ${apiHealthy ? 'text-emerald-700' : 'text-rose-600'}`}>
                {apiHealthy ? 'متصل ويعمل بشكل سليم (/api/health)' : 'تعذر التحقق من الخادم'}
              </p>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2 font-bold text-slate-800 mb-1">
                <BookOpen className="w-4 h-4 text-indigo-600" />
                أدوات الإدارة السريعة
              </div>
              <div className="flex flex-wrap gap-2 mt-2">
                <Link to="/admin/system" className="text-xs font-bold text-primary-700 hover:underline flex items-center gap-1">
                  <Activity className="w-3.5 h-3.5" /> فحص صحة النظام
                </Link>
                <span className="text-slate-300">•</span>
                <Link to="/admin/curriculum-completion" className="text-xs font-bold text-indigo-700 hover:underline">
                  اكتمال المناهج
                </Link>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
