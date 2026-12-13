import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Loader2, Activity, Clock, Filter, User, Search } from 'lucide-react';
import { analyticsService } from '../../services/analyticsService';
import { Input } from '../../components/ui/Input';
import { formatSafeDateTime } from '../../lib/dateUtils';

export function AdminActivity() {
  const [logs, setLogs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    async function load() {
      try {
        const res = await analyticsService.getActivities(100);
        setLogs(res);
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  const filteredLogs = logs.filter(log => 
    formatAction(log.action).toLowerCase().includes(search.toLowerCase()) || 
    (log.actorUid || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold font-cairo text-slate-900">سجل النشاطات</h1>
        <p className="text-slate-600 mt-1">مراقبة كافة الحركات الإدارية والعمليات الحساسة في النظام.</p>
      </div>

      <Card>
        <CardContent className="p-4">
           <div className="flex flex-col md:flex-row gap-4">
             <div className="flex-1">
               <div className="relative">
                 <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-slate-400">
                   <Search className="w-4 h-4" />
                 </div>
                 <Input 
                   placeholder="بحث بالعملية أو رقم المستخدم..." 
                   value={search}
                   onChange={e => setSearch(e.target.value)}
                   className="pr-10"
                 />
               </div>
             </div>
           </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-right rtl">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-4 font-bold text-slate-700 w-48">التاريخ والوقت</th>
                  <th className="p-4 font-bold text-slate-700">العملية</th>
                  <th className="p-4 font-bold text-slate-700">المستخدم (Actor)</th>
                  <th className="p-4 font-bold text-slate-700">الهدف (Target)</th>
                  <th className="p-4 font-bold text-slate-700">تفاصيل إضافية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.length === 0 ? (
                  <tr><td colSpan={5} className="p-8 text-center text-slate-500">لا توجد نشاطات مسجلة.</td></tr>
                ) : filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="p-4 text-sm text-slate-600 whitespace-nowrap">
                       <div className="flex items-center gap-2">
                         <Clock className="w-3 h-3" />
                         {formatSafeDateTime(log.createdAt, 'ar-IQ', 'N/A')}
                       </div>
                    </td>
                    <td className="p-4 font-bold text-slate-800">
                       <span className="px-2 py-1 bg-primary-50 text-primary-700 rounded-md text-sm">{formatAction(log.action)}</span>
                    </td>
                    <td className="p-4 text-sm text-slate-600 font-mono">
                       {log.actorUid} <span className="bg-slate-100 text-slate-500 px-1 rounded text-xs ml-1">{log.actorRole}</span>
                    </td>
                    <td className="p-4 text-sm text-slate-600">
                       <span className="font-semibold">{log.targetType}</span>: <span className="font-mono">{log.targetId}</span>
                    </td>
                    <td className="p-4 text-xs text-slate-500 max-w-xs truncate" title={log.metadata ? JSON.stringify(log.metadata) : ''}>
                       {log.metadata ? JSON.stringify(log.metadata) : '-'}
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

function formatAction(action: string) {
  const map: Record<string, string> = {
    'create_student': 'إضافة طالب',
    'update_student': 'تحديث بيانات طالب',
    'update_status_active': 'تفعيل طالب',
    'update_status_suspended': 'إيقاف طالب',
    'generate_codes_bulk': 'توليد أكواد',
    'create_group': 'إنشاء مجموعة',
    'create_question': 'إنشاء سؤال',
    'publish_question': 'نشر سؤال',
    'create_exam': 'إنشاء امتحان',
    'delete_question': 'حذف سؤال',
  };
  return map[action] || action;
}
