import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Bell, Plus, Loader2, Send, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { notificationService } from '../../services/notificationService';
import { studentService } from '../../services/studentService';
import { AppNotification } from '../../types/notification';
import { Student, StudentGroup } from '../../types';
import { formatSafeDateTime } from '../../lib/dateUtils';
import { useAuthStore } from '../../store/authStore';

export function AdminNotifications() {
  const { user } = useAuthStore();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [groups, setGroups] = useState<StudentGroup[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [type, setType] = useState<AppNotification['type']>('announcement');
  const [recipientType, setRecipientType] = useState<'all' | 'group' | 'student'>('all');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    loadNotifications();
  }, []);

  async function loadNotifications() {
    try {
      const [data, gList, sList] = await Promise.all([
        notificationService.getAdminNotifications(),
        studentService.getGroups().catch(() => [] as StudentGroup[]),
        studentService.getStudents().catch(() => [] as Student[]),
      ]);
      setNotifications(data);
      setGroups(gList);
      setStudents(sList);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      setFeedback({ type: 'error', text: 'يرجى كتابة عنوان الإشعار ونصه.' });
      return;
    }
    if (recipientType === 'group' && !selectedGroupId) {
      setFeedback({ type: 'error', text: 'يرجى اختيار المجموعة المستهدفة.' });
      return;
    }
    if (recipientType === 'student' && !selectedStudentId) {
      setFeedback({ type: 'error', text: 'يرجى اختيار الطالب المستهدف.' });
      return;
    }

    setIsSending(true);
    setFeedback(null);
    try {
      const payload: Omit<AppNotification, 'id' | 'createdAt'> = {
        title: title.trim(),
        message: message.trim(),
        type,
        priority: 'normal',
        recipientType,
        recipientId:
          recipientType === 'student'
            ? selectedStudentId
            : recipientType === 'group'
              ? selectedGroupId
              : 'all',
        createdBy: user?.uid || user?.id || 'admin',
      };
      if (recipientType === 'group') payload.groupId = selectedGroupId;
      if (actionUrl.trim()) payload.actionUrl = actionUrl.trim();

      await notificationService.createNotification(payload);
      setShowModal(false);
      setTitle('');
      setMessage('');
      setActionUrl('');
      setSelectedGroupId('');
      setSelectedStudentId('');
      setFeedback({ type: 'success', text: 'تم إرسال الإشعار بنجاح.' });
      await loadNotifications();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'تعذر إرسال الإشعار.' });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">إدارة الإشعارات</h1>
          <p className="text-slate-500 mt-1">إرسال وتتبع الإعلانات والرسائل للطلاب</p>
        </div>
        <Button onClick={() => setShowModal(true)} className="gap-2">
          <Plus className="w-5 h-5" />
          إرسال إشعار جديد
        </Button>
      </div>

      {feedback && !showModal && (
        <div
          className={`p-3.5 rounded-xl border text-sm font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>سجل الإشعارات المرسلة ({notifications.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex justify-center py-10"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>
          ) : notifications.length === 0 ? (
            <div className="text-center py-10">
              <Bell className="w-10 h-10 text-slate-300 mx-auto mb-4" />
              <p className="text-slate-500">لم يتم إرسال أي إشعارات بعد</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map(n => (
                <div key={n.id} className="py-4 flex gap-4">
                  <div className="w-10 h-10 bg-primary-50 rounded-full flex items-center justify-center shrink-0">
                    <Send className="w-5 h-5 text-primary-600" />
                  </div>
                  <div className="flex-1">
                    <div className="flex justify-between gap-2">
                      <h4 className="font-bold text-slate-900">{n.title}</h4>
                      <span className="text-xs text-slate-500 whitespace-nowrap">{formatSafeDateTime(n.createdAt)}</span>
                    </div>
                    <p className="text-slate-600 text-sm mt-1">{n.message}</p>
                    <div className="mt-2 text-xs font-medium text-slate-500 flex gap-4">
                      <span>النوع: <span className="text-slate-700">{n.type}</span></span>
                      <span>المستهدف: <span className="text-slate-700">{n.recipientType}</span></span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold font-cairo text-slate-900">إرسال إشعار جديد</h3>
              <button type="button" onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            {feedback && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {feedback.text}
              </div>
            )}

            <form onSubmit={handleSendNotification} className="space-y-4">
              <Input
                label="عنوان الإشعار"
                placeholder="مثال: موعد الامتحان الشهري"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">نص الرسالة</label>
                <textarea
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-primary-500 outline-none"
                  placeholder="اكتب محتوى الإشعار للطلاب..."
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">نوع الإشعار</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as AppNotification['type'])}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm"
                  >
                    <option value="announcement">إعلان عام</option>
                    <option value="exam">تنبيه امتحان</option>
                    <option value="assignment">واجب دراسي</option>
                    <option value="lesson">درس جديد</option>
                    <option value="system">إشعار نظام</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">الفئة المستهدفة</label>
                  <select
                    value={recipientType}
                    onChange={(e) => setRecipientType(e.target.value as 'all' | 'group' | 'student')}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm"
                  >
                    <option value="all">جميع الطلاب</option>
                    <option value="group">مجموعة محددة</option>
                    <option value="student">طالب محدد</option>
                  </select>
                </div>
              </div>

              {recipientType === 'group' && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">اختر المجموعة</label>
                  <select
                    value={selectedGroupId}
                    onChange={(e) => setSelectedGroupId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm"
                    required
                  >
                    <option value="">-- اختر المجموعة --</option>
                    {groups.map(g => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {recipientType === 'student' && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">اختر الطالب</label>
                  <select
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm"
                    required
                  >
                    <option value="">-- اختر الطالب --</option>
                    {students.map(s => (
                      <option key={s.id} value={s.id}>{s.fullName} ({s.studentCode || s.email})</option>
                    ))}
                  </select>
                </div>
              )}

              <Input
                label="رابط انتقال اختياري (مثل /student/exams)"
                placeholder="/student/exams"
                dir="ltr"
                value={actionUrl}
                onChange={(e) => setActionUrl(e.target.value)}
              />

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowModal(false)}>إلغاء</Button>
                <Button type="submit" disabled={isSending} className="gap-2">
                  {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  إرسال الإشعار
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
