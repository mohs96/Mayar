import { db, auth } from '../firebase/config';
import { collection, doc, getDocs, addDoc, query, where, orderBy, limit, serverTimestamp, setDoc } from 'firebase/firestore';
import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { AppNotification } from '../types/notification';

export const notificationService = {
  async getStudentNotifications(studentId: string, _groupId?: string): Promise<(AppNotification & { isRead: boolean })[]> {
    try {
      if (auth.currentUser) {
        const res = await fetch('/api/auth/notifications', {
          headers: await getAuthHeaders(),
        });
        if (res.ok) {
          const data = await parseJsonResponse<{ notifications: (AppNotification & { isRead: boolean })[] }>(res);
          return data.notifications || [];
        }
      }
    } catch (err) {
      console.warn('Notifications API fallback triggered:', err);
    }

    // Fallback: query only direct/global collections allowed by clean list rules (no orderBy composite index dependency)
    const allQ = query(collection(db, 'notifications'), where('recipientType', '==', 'all'), limit(50));
    const studentQ = query(collection(db, 'notifications'), where('recipientId', '==', studentId), limit(50));

    const [allSnap, studentSnap] = await Promise.all([
      getDocs(allQ).catch(() => ({ docs: [] } as any)),
      getDocs(studentQ).catch(() => ({ docs: [] } as any)),
    ]);

    const notifsMap = new Map<string, AppNotification>();
    const addDocs = (docs: any[]) => docs.forEach(d => notifsMap.set(d.id, { id: d.id, ...d.data() } as AppNotification));

    addDocs(allSnap.docs);
    addDocs(studentSnap.docs);

    const toMillis = (ts: any): number => {
      if (!ts) return 0;
      if (typeof ts.toMillis === 'function') return ts.toMillis();
      if (typeof ts.seconds === 'number') return ts.seconds * 1000;
      const t = new Date(ts).getTime();
      return Number.isNaN(t) ? 0 : t;
    };

    const notifications = Array.from(notifsMap.values()).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

    const readsQ = query(collection(db, 'notificationReads'), where('userId', '==', studentId));
    const readsSnap = await getDocs(readsQ).catch(() => ({ docs: [] } as any));
    const readIds = new Set(readsSnap.docs.map((d: any) => d.data().notificationId));

    return notifications.map(n => ({
      ...n,
      isRead: readIds.has(n.id)
    }));
  },

  async markAsRead(notificationId: string, userId: string): Promise<void> {
    const readId = `${userId}_${notificationId}`;
    await setDoc(doc(db, 'notificationReads', readId), {
      userId,
      notificationId,
      readAt: serverTimestamp()
    });
  },

  async markAllAsRead(notificationIds: string[], userId: string): Promise<void> {
    // In a real app with many, use a batch. For simplicity here:
    await Promise.all(notificationIds.map(id => this.markAsRead(id, userId)));
  },

  async createNotification(notification: Omit<AppNotification, 'id' | 'createdAt'>): Promise<string> {
    const docRef = await addDoc(collection(db, 'notifications'), {
      ...notification,
      createdAt: serverTimestamp()
    });
    return docRef.id;
  },
  
  async getAdminNotifications(): Promise<AppNotification[]> {
    const q = query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as AppNotification));
  }
};
