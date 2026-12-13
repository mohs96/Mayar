export type NotificationType = 'assignment' | 'exam' | 'lesson' | 'announcement' | 'result' | 'system' | 'reminder';
export type NotificationPriority = 'low' | 'normal' | 'high';

export interface AppNotification {
  id: string;
  recipientType: 'student' | 'group' | 'academicYear' | 'all';
  recipientId: string;
  groupId?: string; // Optional for filtering context
  type: NotificationType;
  title: string;
  message: string;
  actionUrl?: string;
  createdBy: string;
  priority: NotificationPriority;
  isRead?: boolean; // Ephemeral field, typically tracked elsewhere or stored in a subcollection/separate tracking doc
  createdAt: any;
  expiresAt?: any;
}

export interface UserNotificationState {
  id: string; // Typically same as notification ID
  userId: string;
  notificationId: string;
  isRead: boolean;
  readAt?: any;
}
