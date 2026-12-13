import React, { useEffect, useState } from 'react';
import { aiTutorService } from '../../services/aiTutorService';
import { Button } from '../../components/ui/Button';
import {
  Bot,
  MessageSquare,
  Users,
  Activity,
  Loader2,
  AlertTriangle,
  Clock,
  Sliders,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

export function AdminAiMonitoring() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Settings controls
  const [dailyLimit, setDailyLimit] = useState<number>(40);
  const [enabled, setEnabled] = useState<boolean>(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    loadAnalytics();
  }, []);

  async function loadAnalytics() {
    setLoading(true);
    setError(null);
    try {
      const res = await aiTutorService.getAdminAnalytics();
      setData(res);
      if (res.settings) {
        setDailyLimit(Number(res.settings.dailyLimit || 40));
        setEnabled(res.settings.enabled !== false);
      }
    } catch (err: any) {
      setError(err.message || 'تعذر تحميل بيانات مراقبة الذكاء الاصطناعي.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setSaveNotice(null);
    try {
      await aiTutorService.updateAdminSettings(dailyLimit, enabled);
      setSaveNotice('تم حفظ إعدادات الحصة اليومية بنجاح.');
      await loadAnalytics();
    } catch (err: any) {
      setError(err.message || 'تعذر تحديث الإعدادات.');
    } finally {
      setSavingSettings(false);
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center p-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  const summary = data?.summary || {};
  const chartData = data?.dailyChart || [];
  const recentErrors = data?.recentErrors || [];
  const recentConversations = data?.recentConversations || [];
  const subjectBreakdown = data?.subjectBreakdown || [];

  return (
    <div className="space-y-6 font-cairo">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">مراقبة مُعلّم مِعيار الذكي</h1>
          <p className="text-sm text-slate-500">
            سجلات الاستخدام الفعلية، أوقات الاستجابة، الأعطال، وإدارة الحصة اليومية للطلاب
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={loadAnalytics} className="gap-1.5 text-xs">
          <RefreshCw className="w-3.5 h-3.5" />
          تحديث السجلات
        </Button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Real KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-500 text-xs font-bold">إجمالي المحادثات</p>
              <h3 className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
                {summary.totalConversations ?? 0}
              </h3>
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                مستخدمون نشطون: {summary.uniqueActiveUsers ?? 0}
              </p>
            </div>
            <div className="p-2.5 bg-primary-50 text-primary-600 rounded-xl">
              <MessageSquare className="w-5 h-5" />
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-500 text-xs font-bold">طلبات الذكاء الاصطناعي</p>
              <h3 className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
                {summary.totalRequests ?? 0}
              </h3>
              <p className="text-[11px] text-emerald-700 mt-1 tabular-nums">
                ناجحة: {summary.successfulRequests ?? 0} • الرموز: {(summary.totalTokens ?? 0).toLocaleString()}
              </p>
            </div>
            <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl">
              <Bot className="w-5 h-5" />
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-500 text-xs font-bold">متوسط زمن الاستجابة</p>
              <h3 className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
                {summary.avgLatencyMs ?? 0} ms
              </h3>
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                نسبة الرضا:{' '}
                {summary.satisfactionRate !== null && summary.satisfactionRate !== undefined
                  ? `${summary.satisfactionRate}% (${summary.feedbackCount} تقييم)`
                  : 'لا توجد تقييمات بعد'}
              </p>
            </div>
            <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl">
              <Clock className="w-5 h-5" />
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-500 text-xs font-bold">الأخطاء المسجلة</p>
              <h3 className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
                {summary.errorCount ?? 0}
              </h3>
              <p className="text-[11px] text-slate-400 mt-1">
                الحالة: {enabled ? 'مفعّل' : 'متوقف مؤقتاً'}
              </p>
            </div>
            <div className="p-2.5 bg-rose-50 text-rose-600 rounded-xl">
              <Activity className="w-5 h-5" />
            </div>
          </div>
        </div>
      </div>

      {/* Quota Settings & Subject Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <form
          onSubmit={handleSaveSettings}
          className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Sliders className="w-4 h-4 text-primary-600" />
            <h2 className="text-sm font-bold text-slate-900">إعدادات الحصة اليومية والخدمة</h2>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              الحد اليومي لكل طالب (رسالة/يوم)
            </label>
            <input
              type="number"
              min={5}
              max={500}
              value={dailyLimit}
              onChange={(e) => setDailyLimit(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="rounded border-slate-300 text-primary-600"
            />
            تفعيل خدمة المعلم الذكي للطلاب
          </label>

          {saveNotice && (
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              {saveNotice}
            </div>
          )}

          <Button type="submit" variant="primary" size="sm" isLoading={savingSettings} className="w-full text-xs">
            حفظ الإعدادات
          </Button>
        </form>

        {/* Real 7-Day Usage Chart */}
        <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <h2 className="text-sm font-bold text-slate-900 mb-4">نشاط المعلم الذكي (آخر 7 أيام)</h2>
          <div className="h-64" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" stroke="#64748b" fontSize={12} />
                <YAxis stroke="#64748b" fontSize={12} allowDecimals={false} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="requests"
                  name="الطلبات"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="errors"
                  name="الأخطاء"
                  stroke="#dc2626"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Breakdown & Recent Errors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <h2 className="text-sm font-bold text-slate-900">توزيع الاستعلامات حسب المادة</h2>
          {subjectBreakdown.length === 0 ? (
            <p className="text-xs text-slate-400">لا توجد بيانات مسجلة بعد.</p>
          ) : (
            <div className="space-y-2">
              {subjectBreakdown.map((item: any) => (
                <div
                  key={item.subject}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-100 text-xs"
                >
                  <span className="font-semibold text-slate-800">{item.subject}</span>
                  <span className="font-mono font-bold text-primary-700 tabular-nums">{item.count} طلب</span>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-700 mb-2">أحدث الجلسات</h3>
            {recentConversations.length === 0 ? (
              <p className="text-xs text-slate-400">لا توجد محادثات مسجلة.</p>
            ) : (
              <div className="space-y-1.5">
                {recentConversations.slice(0, 6).map((c: any) => (
                  <div key={c.id} className="flex items-center justify-between text-xs text-slate-700">
                    <span className="truncate max-w-[70%]">{c.title || c.id}</span>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {c.lastMessageAtIso ? String(c.lastMessageAtIso).slice(0, 10) : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <h2 className="text-sm font-bold text-slate-900">سجل أخطاء وتنبيهات الخدمة</h2>
          {recentErrors.length === 0 ? (
            <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
              لا توجد أخطاء مسجلة حديثاً في خدمة المعلم الذكي.
            </p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {recentErrors.map((err: any) => (
                <div key={err.id} className="p-3 rounded-lg bg-rose-50/70 border border-rose-200 text-xs space-y-1">
                  <div className="flex items-center justify-between font-bold text-rose-900">
                    <span>{err.route || 'ask'} ({err.type || 'error'})</span>
                    <span className="text-[10px] font-mono text-rose-700">
                      {err.createdAt ? String(err.createdAt).slice(0, 16).replace('T', ' ') : ''}
                    </span>
                  </div>
                  <p className="text-rose-800 break-words">{err.error}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
