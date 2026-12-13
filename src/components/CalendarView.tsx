import React, { useState, useEffect } from 'react';
import { Card, CardContent } from './ui/Card';
import { BookOpen, CheckSquare, Megaphone, Loader2 } from 'lucide-react';
import { format, startOfWeek, addDays, isSameDay } from 'date-fns';
import { ar } from 'date-fns/locale';

interface CalendarEvent {
  id: string;
  title: string;
  date: Date;
  type: 'assignment' | 'exam' | 'announcement';
  url?: string;
}

interface CalendarViewProps {
  events: CalendarEvent[];
  isLoading: boolean;
  onEventClick?: (event: CalendarEvent) => void;
}

export function CalendarView({ events, isLoading, onEventClick }: CalendarViewProps) {
  const [currentWeekStart, setCurrentWeekStart] = useState(startOfWeek(new Date(), { weekStartsOn: 6 })); // Week starts on Saturday in many Arab countries

  const days = Array.from({ length: 7 }).map((_, i) => addDays(currentWeekStart, i));

  if (isLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;
  }

  const getEventIcon = (type: string) => {
    switch (type) {
      case 'assignment': return <BookOpen className="w-4 h-4 text-blue-600" />;
      case 'exam': return <CheckSquare className="w-4 h-4 text-purple-600" />;
      case 'announcement': return <Megaphone className="w-4 h-4 text-amber-600" />;
      default: return null;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold font-cairo">الأسبوع الحالي</h2>
        <div className="flex gap-2">
          <button onClick={() => setCurrentWeekStart(addDays(currentWeekStart, -7))} className="px-3 py-1 bg-white border border-slate-200 rounded shadow-sm text-sm">السابق</button>
          <button onClick={() => setCurrentWeekStart(addDays(currentWeekStart, 7))} className="px-3 py-1 bg-white border border-slate-200 rounded shadow-sm text-sm">التالي</button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-7 gap-4">
        {days.map(day => {
          const dayEvents = events.filter(e => isSameDay(e.date, day));
          const isToday = isSameDay(day, new Date());
          
          return (
            <Card key={day.toISOString()} className={isToday ? 'border-primary-500 ring-1 ring-primary-500' : ''}>
              <div className={`p-3 text-center border-b border-slate-100 ${isToday ? 'bg-primary-50 text-primary-700' : 'bg-slate-50 text-slate-700'}`}>
                <div className="text-xs font-bold">{format(day, 'EEEE', { locale: ar })}</div>
                <div className="text-lg font-black">{format(day, 'd')}</div>
              </div>
              <CardContent className="p-2 h-32 overflow-y-auto space-y-2">
                {dayEvents.length === 0 ? (
                  <p className="text-xs text-center text-slate-400 mt-4">لا توجد أحداث</p>
                ) : (
                  dayEvents.map(e => (
                    <div 
                      key={e.id} 
                      onClick={() => onEventClick && onEventClick(e)}
                      className="text-xs p-2 rounded bg-slate-50 border border-slate-100 cursor-pointer hover:border-primary-300 transition-colors flex flex-col gap-1"
                    >
                      <div className="flex items-center gap-1.5">
                        {getEventIcon(e.type)}
                        <span className="font-bold truncate">{e.title}</span>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
