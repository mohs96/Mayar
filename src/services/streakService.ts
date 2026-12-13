import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '../firebase/config';

function parseSafeDate(value: unknown): Date | null {
  if (value == null) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        const d = obj.toDate();
        return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
      } catch {
        return null;
      }
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      const d = new Date(secs * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    return null;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  return null;
}

function toDateKey(value: unknown): string | null {
  const parsed = parseSafeDate(value);
  if (!parsed) return null;
  try {
    return parsed.toISOString().split('T')[0];
  } catch {
    return null;
  }
}

export const streakService = {
  async calculateStreak(studentId: string): Promise<{ currentStreak: number; longestStreak: number; lastStudyDate: string | null }> {
    const qAttempts = query(collection(db, 'questionAttempts'), where('studentId', '==', studentId));
    const qExams = query(collection(db, 'attempts'), where('studentId', '==', studentId), where('status', '==', 'submitted'));

    const [aSnap, eSnap] = await Promise.all([getDocs(qAttempts), getDocs(qExams)]);

    const dates = new Set<string>();

    aSnap.forEach((d) => {
      const data = d.data();
      const dateStr = toDateKey(data?.createdAt);
      if (dateStr) {
        dates.add(dateStr);
      }
    });

    eSnap.forEach((d) => {
      const data = d.data();
      const dateStr = toDateKey(data?.submittedAt ?? data?.startedAt ?? data?.createdAt);
      if (dateStr) {
        dates.add(dateStr);
      }
    });

    const sortedDates = Array.from(dates).sort((a, b) => new Date(b).getTime() - new Date(a).getTime());

    if (sortedDates.length === 0) {
      return { currentStreak: 0, longestStreak: 0, lastStudyDate: null };
    }

    const today = new Date().toISOString().split('T')[0];
    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
    const isActiveFromTodayOrYesterday = sortedDates[0] === today || sortedDates[0] === yesterday;

    let currentStreak = isActiveFromTodayOrYesterday ? 1 : 0;
    let currentStreakLocked = !isActiveFromTodayOrYesterday;
    let longestStreak = 1;
    let currentRun = 1;

    for (let i = 0; i < sortedDates.length - 1; i++) {
      const d1 = new Date(sortedDates[i]).getTime();
      const d2 = new Date(sortedDates[i + 1]).getTime();
      const diffDays = Math.round((d1 - d2) / 86400000);

      if (diffDays === 1) {
        currentRun++;
        if (!currentStreakLocked) {
          currentStreak = currentRun;
        }
        if (currentRun > longestStreak) {
          longestStreak = currentRun;
        }
      } else {
        currentStreakLocked = true;
        currentRun = 1;
      }
    }

    if (currentStreak > longestStreak) {
      longestStreak = currentStreak;
    }

    return {
      currentStreak,
      longestStreak,
      lastStudyDate: sortedDates[0],
    };
  },
};

