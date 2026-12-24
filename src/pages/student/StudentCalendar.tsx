import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarView } from '../../components/CalendarView';
import { assignmentService } from '../../services/assignmentService';
import { examService } from '../../services/examService';
import { useAuthStore } from '../../store/authStore';
import { parseSafeDate } from '../../lib/dateUtils';
import { useTranslation } from '../../i18n';

export function StudentCalendar() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const navigate = useNavigate();
  const [events, setEvents] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (user) loadData();
  }, [user]);

  async function loadData() {
    try {
      if (!user) return;
      const uid = user.uid || user.id;
      const assignments = await assignmentService.getStudentAssignments(uid, (user as any).groupId);
      
      const calendarEvents: any[] = [];
      
      assignments.forEach(a => {
        const dueDate = parseSafeDate(a.dueAt);
        if (dueDate) {
          calendarEvents.push({
            id: a.id,
            title: a.title,
            date: dueDate,
            type: 'assignment',
            url: `/student/assignment/${a.id}`
          });
        }
      });
      
      setEvents(calendarEvents);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold font-cairo text-slate-900">{isEn ? 'Calendar' : 'التقويم'}</h1>
        <p className="text-slate-500 mt-1">
          {isEn ? 'Track upcoming assignment and exam deadlines' : 'تتبع مواعيد الواجبات والامتحانات القادمة'}
        </p>
      </div>
      
      <CalendarView 
        events={events} 
        isLoading={isLoading} 
        onEventClick={(e) => { if(e.url) navigate(e.url); }}
      />
    </div>
  );
}
