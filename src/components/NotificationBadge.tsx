import React, { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { notificationService } from '../services/notificationService';

export function NotificationBadge({ className }: { className?: string }) {
  const { user } = useAuthStore();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user) return;

    let mounted = true;
    const fetchNotifications = async () => {
      try {
        const notifications = await notificationService.getStudentNotifications(user.id, (user as any).groupId);
        if (mounted) {
          setUnreadCount(notifications.filter(n => !n.isRead).length);
        }
      } catch (e) {
        console.error(e);
      }
    };
    
    fetchNotifications();
    
    // In a real app we might use a Firestore listener on reads + notifications.
    // Given the constraints to avoid aggressive polling, we just fetch on mount.
    const interval = setInterval(fetchNotifications, 60000); // Check every minute
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [user]);

  if (unreadCount === 0) return null;

  return (
    <span className={`absolute top-0 right-0 flex items-center justify-center min-w-[1.25rem] h-5 px-1 bg-danger-500 text-white text-[10px] font-bold rounded-full ${className}`}>
      {unreadCount > 99 ? '99+' : unreadCount}
    </span>
  );
}
