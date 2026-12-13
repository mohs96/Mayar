import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarView } from '../../components/CalendarView';
import { assignmentService } from '../../services/assignmentService';
import { parseSafeDate } from '../../lib/dateUtils';

export function AdminCalendar() {
  const navigate = useNavigate();
  const [events, setEvents] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      const assignments = await assignmentService.getAdminAssignments();
      
      const calendarEvents: any[] = [];
      
      assignments.forEach(a => {
        const dueDate = parseSafeDate(a.dueAt);
        if (dueDate) {
          calendarEvents.push({
            id: a.id,
            title: a.title,
            date: dueDate,
            type: 'assignment',
            url: `/admin/assignments/edit/${a.id}`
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
        <h1 className="text-3xl font-bold font-cairo text-slate-900">التقويم الإداري</h1>
        <p className="text-slate-500 mt-1">متابعة المواعيد النهائية للواجبات والامتحانات</p>
      </div>
      
      <CalendarView 
        events={events} 
        isLoading={isLoading} 
        onEventClick={(e) => { if(e.url) navigate(e.url); }}
      />
    </div>
  );
}
