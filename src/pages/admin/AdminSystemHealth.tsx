import React, { useState, useEffect } from 'react';
import { Card, CardContent } from '../../components/ui/Card';
import { CheckCircle2, AlertTriangle, XCircle, RefreshCw, Server, Database, Globe, Lock } from 'lucide-react';
import { db } from '../../firebase/config';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { getAccessToken } from './AdminGoogleSheets';
import { verifyGoogleDriveAccess } from '../../services/googleWorkspaceService';
import { getAuthHeaders, parseJsonResponse } from '../../lib/api';

export function AdminSystemHealth() {
  const [status, setStatus] = useState<Record<string, 'ok' | 'warning' | 'error' | 'loading'>>({
    firestore: 'loading',
    auth: 'loading',
    sheets: 'loading',
    api: 'loading'
  });

  const [apiError, setApiError] = useState<string | null>(null);

  const checkHealth = async () => {
    setStatus({ firestore: 'loading', auth: 'loading', sheets: 'loading', api: 'loading' });
    setApiError(null);
    
    // 1. Firestore check
    try {
      await getDocs(query(collection(db, 'auditLogs'), limit(1)));
      setStatus(p => ({ ...p, firestore: 'ok' }));
    } catch (e) {
      console.error(e);
      setStatus(p => ({ ...p, firestore: 'error' }));
    }

    // 2. Backend Auth & Token Verification check (/api/auth/me)
    const headers = await getAuthHeaders();
    try {
      const authRes = await fetch('/api/auth/me', { headers });
      if (authRes.ok) {
        const authData = await parseJsonResponse(authRes).catch(() => null);
        setStatus(p => ({ ...p, auth: authData?.authenticated ? 'ok' : 'warning' }));
      } else {
        setStatus(p => ({ ...p, auth: authRes.status === 401 || authRes.status === 403 ? 'warning' : 'error' }));
      }
    } catch (e) {
      console.error(e);
      setStatus(p => ({ ...p, auth: 'error' }));
    }

    // 3. Google Drive & Sheets OAuth2 authorization & permission check
    try {
      const token = await getAccessToken();
      if (!token) {
        setStatus(p => ({ ...p, sheets: 'warning' }));
      } else {
        const verification = await verifyGoogleDriveAccess({ accessToken: token });
        setStatus(p => ({ ...p, sheets: verification.authorized ? 'ok' : 'warning' }));
      }
    } catch (e) {
      setStatus(p => ({ ...p, sheets: 'error' }));
    }
    
    // 4. Admin-only Backend API Diagnostics check
    try {
      const res = await fetch('/api/admin/health/diagnostics', { headers });
      const data = await parseJsonResponse(res).catch(() => null);
      if (res.ok && data?.status === 'ok') {
        setStatus(p => ({ ...p, api: 'ok' }));
      } else {
        setApiError(
          res.status === 401 || res.status === 403
            ? 'يتطلب هذا الفحص صلاحية مدير النظام لعرض التشخيصات المفصلة.'
            : data?.error || 'تعذر جلب تشخيصات الخادم.'
        );
        setStatus(p => ({ ...p, api: res.status === 401 || res.status === 403 ? 'warning' : 'error' }));
      }
    } catch {
      setApiError('تعذر الاتصال بنقطة التشخيص الإدارية (/api/admin/health/diagnostics).');
      setStatus(p => ({ ...p, api: 'error' }));
    }
  };

  useEffect(() => {
    checkHealth();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">حالة النظام (System Health)</h1>
          <p className="text-slate-600 mt-1">مراقبة توفر الخدمات واستقرار المنصة بشكل فعلي ومباشر.</p>
        </div>
        <button 
          onClick={checkHealth}
          className="px-4 py-2 bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 font-medium flex items-center gap-2"
        >
          <RefreshCw className="w-4 h-4" /> تحديث الحالة
        </button>
      </div>

      {apiError && (
        <div className="p-4 rounded-xl border border-danger-200 bg-danger-50 text-danger-700 text-sm font-medium">
          {apiError}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <HealthCard title="Firebase Firestore" status={status.firestore} icon={<Database className="w-6 h-6" />} desc="قاعدة البيانات المركزية" />
        <HealthCard title="نظام المصادقة والصلاحيات" status={status.auth} icon={<Lock className="w-6 h-6" />} desc="التحقق عبر Firebase Admin SDK" />
        <HealthCard title="تكامل Google Drive و Sheets" status={status.sheets} icon={<Globe className="w-6 h-6" />} desc="التحقق من تفويض OAuth2 وصلاحية قراءة PDF" />
        <HealthCard title="خادم الواجهات البرمجية" status={status.api} icon={<Server className="w-6 h-6" />} desc="نقطة التشخيص الإدارية (/api/admin/health/diagnostics)" />
      </div>
    </div>
  );
}

function HealthCard({ title, status, icon, desc }: { title: string, status: string, icon: React.ReactNode, desc: string }) {
  const getStatusDisplay = () => {
    switch (status) {
      case 'ok': return { color: 'text-success-600', bg: 'bg-success-50', border: 'border-success-200', icon: <CheckCircle2 className="w-6 h-6" />, text: 'يعمل بكفاءة' };
      case 'warning': return { color: 'text-warning-600', bg: 'bg-warning-50', border: 'border-warning-200', icon: <AlertTriangle className="w-6 h-6" />, text: 'غير متصل / تنبيه' };
      case 'error': return { color: 'text-danger-600', bg: 'bg-danger-50', border: 'border-danger-200', icon: <XCircle className="w-6 h-6" />, text: 'خطأ في الاتصال' };
      default: return { color: 'text-slate-500', bg: 'bg-slate-50', border: 'border-slate-200', icon: <RefreshCw className="w-6 h-6 animate-spin" />, text: 'جاري الفحص...' };
    }
  };

  const s = getStatusDisplay();

  return (
    <Card className={`border-2 ${s.border}`}>
      <CardContent className="p-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
           <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${s.bg} ${s.color}`}>
             {icon}
           </div>
           <div>
             <h3 className="font-bold text-slate-900 text-lg">{title}</h3>
             <p className="text-sm text-slate-500">{desc}</p>
           </div>
        </div>
        <div className={`flex flex-col items-center gap-1 ${s.color}`}>
          {s.icon}
          <span className="text-xs font-bold">{s.text}</span>
        </div>
      </CardContent>
    </Card>
  );
}
