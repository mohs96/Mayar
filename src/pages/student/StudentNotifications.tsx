import React, { useEffect, useState } from 'react';
import { Card, CardContent } from '../../components/ui/Card';
import { Bell, Check, Loader2, BookOpen, CheckSquare, Megaphone, Info, Clock } from 'lucide-react';
import { notificationService } from '../../services/notificationService';
import { useAuthStore } from '../../store/authStore';
import { AppNotification } from '../../types/notification';
import { format } from 'date-fns';
import { ar, enUS } from 'date-fns/locale';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { parseSafeDate } from '../../lib/dateUtils';
import { useTranslation } from '../../i18n';

export function StudentNotifications() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<(AppNotification & { isRead: boolean })[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (user) {
      loadNotifications();
    }
  }, [user]);

  async function loadNotifications() {
    try {
      if (!user) return;
      const uid = user.uid || user.id;
      const data = await notificationService.getStudentNotifications(uid, (user as any).groupId);
      setNotifications(data);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }

  const handleMarkAsRead = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      if (!user) return;
      const uid = user.uid || user.id;
      await notificationService.markAsRead(id, uid);
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
    } catch (e) {
      console.error(e);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      if (!user) return;
      const uid = user.uid || user.id;
      const unreadIds = notifications.filter(n => !n.isRead).map(n => n.id);
      if (unreadIds.length > 0) {
        await notificationService.markAllAsRead(unreadIds, uid);
        setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleNotificationClick = (notification: AppNotification & { isRead: boolean }) => {
    if (!notification.isRead) {
      handleMarkAsRead(notification.id);
    }
    if (notification.actionUrl) {
      navigate(notification.actionUrl);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  const unreadCount = notifications.filter(n => !n.isRead).length;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 bg-primary-50 rounded-xl flex items-center justify-center">
            <Bell className="w-6 h-6 text-primary-600" />
          </div>
          <div>
            <h1 className="text-2xl font-bold font-cairo text-slate-900">{isEn ? 'Notifications' : 'الإشعارات'}</h1>
            <p className="text-slate-500">
              {unreadCount > 0
                ? isEn
                  ? `You have ${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}`
                  : `لديك ${unreadCount} إشعارات غير مقروءة`
                : isEn
                  ? 'No new notifications'
                  : 'لا توجد إشعارات جديدة'}
            </p>
          </div>
        </div>
        {unreadCount > 0 && (
          <Button variant="outline" size="sm" onClick={handleMarkAllAsRead} className="hidden md:flex gap-2">
            <Check className="w-4 h-4" />
            {isEn ? 'Mark all as read' : 'تحديد الكل كمقروء'}
          </Button>
        )}
      </div>

      <div className="space-y-4">
        {notifications.length === 0 ? (
          <div className="text-center py-20 bg-white rounded-2xl border border-slate-100">
            <Bell className="w-12 h-12 text-slate-300 mx-auto mb-4" />
            <p className="text-lg text-slate-500 font-medium">{isEn ? 'No notifications yet' : 'لا توجد إشعارات حالياً'}</p>
          </div>
        ) : (
          notifications.map(notification => (
            <Card 
              key={notification.id}
              className={`cursor-pointer transition-all hover:shadow-md ${!notification.isRead ? 'bg-primary-50/50 border-primary-200' : ''}`}
              onClick={() => handleNotificationClick(notification)}
            >
              <CardContent className="p-4 md:p-6 flex gap-4">
                <div className="shrink-0 pt-1">
                  <NotificationIcon type={notification.type} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-start mb-1">
                    <h3 className={`font-bold text-lg truncate pe-4 ${!notification.isRead ? 'text-primary-900' : 'text-slate-800'}`}>
                      {notification.title}
                    </h3>
                    {!notification.isRead && (
                      <span className="w-2.5 h-2.5 bg-primary-600 rounded-full shrink-0 mt-2"></span>
                    )}
                  </div>
                  <p className="text-slate-600 text-sm md:text-base leading-relaxed">
                    {notification.message}
                  </p>
                  <div className="flex items-center gap-2 mt-3 text-xs font-medium text-slate-400">
                    <Clock className="w-3.5 h-3.5" />
                    {(() => {
                      const createdDate = parseSafeDate(notification.createdAt);
                      return createdDate
                        ? format(createdDate, 'PPpp', { locale: isEn ? enUS : ar })
                        : isEn ? 'Just now' : 'الآن';
                    })()}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}

function NotificationIcon({ type }: { type: AppNotification['type'] }) {
  switch (type) {
    case 'assignment':
      return <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center"><BookOpen className="w-5 h-5" /></div>;
    case 'exam':
      return <div className="w-10 h-10 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center"><CheckSquare className="w-5 h-5" /></div>;
    case 'announcement':
      return <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center"><Megaphone className="w-5 h-5" /></div>;
    case 'result':
    case 'system':
    case 'lesson':
    default:
      return <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center"><Info className="w-5 h-5" /></div>;
  }
}
