import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { studentService } from '../../services/studentService';
import { Student, StudentGroup } from '../../types';
import { IRAQ_GOVERNORATES } from '../../lib/iraqGovernorates';
import { Card, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import {
  Loader2,
  Search,
  Users,
  Eye,
  FileSpreadsheet,
  AlertCircle,
  MapPin,
} from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { formatSafeDate } from '../../lib/dateUtils';

export function AdminStudents() {
  const { user } = useAuthStore();
  const [students, setStudents] = useState<Student[]>([]);
  const [groups, setGroups] = useState<StudentGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [governorateFilter, setGovernorateFilter] = useState('');

  useEffect(() => {
    void loadData();
  }, [search, statusFilter, groupFilter, governorateFilter]);

  async function loadData() {
    setIsLoading(true);
    try {
      const [sData, gData] = await Promise.all([
        studentService.getStudents({
          search,
          status: statusFilter,
          groupId: groupFilter,
          governorate: governorateFilter,
        }),
        studentService.getGroups(),
      ]);
      setStudents(sData);
      setGroups(gData);
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  }

  const [pendingStatusChange, setPendingStatusChange] = useState<{
    studentId: string;
    status: Student['status'];
    fullName: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const confirmStatusChange = async () => {
    if (!pendingStatusChange || !user) return;
    setIsUpdatingStatus(true);
    setActionError(null);
    try {
      await studentService.updateStudentStatus(
        pendingStatusChange.studentId,
        pendingStatusChange.status,
        user.uid || user.id
      );
      setPendingStatusChange(null);
      await loadData();
    } catch (e: any) {
      setActionError(e?.message || 'حدث خطأ أثناء تحديث حالة الطالب');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'active':
        return (
          <span className="px-2.5 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold rounded-md">
            نشط
          </span>
        );
      case 'suspended':
        return (
          <span className="px-2.5 py-1 bg-rose-50 text-rose-800 border border-rose-200 text-xs font-bold rounded-md">
            موقوف
          </span>
        );
      case 'pending':
        return (
          <span className="px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold rounded-md">
            قيد التفعيل
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 bg-slate-100 text-slate-700 text-xs font-bold rounded-md">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-bold font-cairo text-slate-900">سجل الطلاب المسجلين</h1>
          <p className="text-slate-600 mt-1 text-xs sm:text-sm">
            عرض شامل لبيانات الطلاب (الاسم، الكود، المحافظة، المدرسة، الهاتف) وحالات التفعيل.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
          <Link to="/admin/students/import" className="w-full sm:w-auto">
            <Button
              variant="outline"
              className="w-full sm:w-auto min-h-[44px] h-11 gap-2 border-primary-200 text-primary-700 hover:bg-primary-50"
            >
              <FileSpreadsheet className="w-4 h-4" /> استيراد شيت Excel
            </Button>
          </Link>
          <Link to="/admin/students/codes" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full sm:w-auto min-h-[44px] h-11 gap-2">
              <KeyRoundIcon className="w-4 h-4" /> توليد الأكواد (10,000+)
            </Button>
          </Link>
          <Link to="/admin/groups" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full sm:w-auto min-h-[44px] h-11 gap-2">
              <Users className="w-4 h-4" /> المجموعات
            </Button>
          </Link>
        </div>
      </div>

      {actionError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {pendingStatusChange && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-bold text-amber-900">
            هل أنت متأكد من {pendingStatusChange.status === 'suspended' ? 'إيقاف' : 'تفعيل'} حساب الطالب ({pendingStatusChange.fullName})؟
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPendingStatusChange(null)}
              disabled={isUpdatingStatus}
              className="min-h-[40px]"
            >
              إلغاء
            </Button>
            <Button
              size="sm"
              onClick={confirmStatusChange}
              disabled={isUpdatingStatus}
              className="min-h-[40px] bg-amber-600 hover:bg-amber-700 text-white"
            >
              {isUpdatingStatus ? 'جاري التنفيذ...' : 'تأكيد'}
            </Button>
          </div>
        </div>
      )}

      <Card>
        <CardContent className="p-3.5 sm:p-4 md:p-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 mb-5 sm:mb-6">
            <div className="md:col-span-5 relative">
              <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-slate-400">
                <Search className="w-4 h-4" />
              </div>
              <Input
                placeholder="بحث بالاسم، الكود، المدرسة، الهاتف..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pr-10 h-11 text-base sm:text-sm"
              />
            </div>

            <div className="md:col-span-3">
              <select
                className="w-full h-11 px-3 rounded-lg border border-slate-300 focus:border-primary-500 outline-none bg-white text-base sm:text-sm"
                value={governorateFilter}
                onChange={(e) => setGovernorateFilter(e.target.value)}
              >
                <option value="">جميع المحافظات</option>
                {IRAQ_GOVERNORATES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                className="w-full h-11 px-3 rounded-lg border border-slate-300 focus:border-primary-500 outline-none bg-white text-base sm:text-sm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">جميع الحالات</option>
                <option value="active">نشط</option>
                <option value="suspended">موقوف</option>
                <option value="pending">قيد التفعيل</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                className="w-full h-11 px-3 rounded-lg border border-slate-300 focus:border-primary-500 outline-none bg-white text-base sm:text-sm"
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
              >
                <option value="">جميع المجموعات</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isLoading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
            </div>
          ) : (
            <>
              {/* Mobile Cards View */}
              <div className="md:hidden space-y-3">
                {students.length === 0 ? (
                  <div className="p-8 text-center text-slate-500 text-sm">
                    لا يوجد طلاب مطابقين للبحث أو الفلترة الحالية.
                  </div>
                ) : (
                  students.map((student) => (
                    <div
                      key={student.id}
                      className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{student.fullName}</div>
                          <div className="text-xs text-slate-500 truncate" dir="ltr">
                            {student.email}
                          </div>
                        </div>
                        <div className="shrink-0">{getStatusBadge(student.status)}</div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs bg-white p-3 rounded-xl border border-slate-100">
                        <div>
                          <span className="text-slate-400 block">الكود</span>
                          <span className="font-mono font-bold text-slate-900" dir="ltr">
                            {student.studentCode || '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">المحافظة</span>
                          <span className="font-semibold text-slate-800">
                            {student.governorate || '—'}
                          </span>
                        </div>
                        <div className="col-span-2">
                          <span className="text-slate-400 block">المدرسة والفرع</span>
                          <span className="font-semibold text-slate-800">
                            {student.school || '—'} • {student.grade || 'السادس الإعدادي'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <Link to={`/admin/students/${student.id}`} className="flex-1">
                          <Button variant="outline" className="w-full min-h-[44px] h-11 gap-1.5 text-xs font-bold">
                            <Eye className="w-4 h-4" /> عرض الملف
                          </Button>
                        </Link>
                        {student.status === 'active' ? (
                          <Button
                            variant="outline"
                            onClick={() =>
                              setPendingStatusChange({
                                studentId: student.id,
                                status: 'suspended',
                                fullName: student.fullName,
                              })
                            }
                            className="min-h-[44px] h-11 px-4 text-amber-700 hover:bg-amber-50 border-amber-200 text-xs font-bold"
                          >
                            إيقاف
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            onClick={() =>
                              setPendingStatusChange({
                                studentId: student.id,
                                status: 'active',
                                fullName: student.fullName,
                              })
                            }
                            className="min-h-[44px] h-11 px-4 text-emerald-700 hover:bg-emerald-50 border-emerald-200 text-xs font-bold"
                          >
                            تفعيل
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-right rtl text-sm min-w-[760px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs">
                    <tr>
                      <th className="p-4 font-bold text-slate-700">الطالب</th>
                      <th className="p-4 font-bold text-slate-700">الكود</th>
                      <th className="p-4 font-bold text-slate-700">المحافظة</th>
                      <th className="p-4 font-bold text-slate-700">المدرسة والفرع</th>
                      <th className="p-4 font-bold text-slate-700">الهاتف</th>
                      <th className="p-4 font-bold text-slate-700">الحالة</th>
                      <th className="p-4 font-bold text-slate-700">التسجيل</th>
                      <th className="p-4 font-bold text-slate-700">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-10 text-center text-slate-500">
                          لا يوجد طلاب مطابقين للبحث أو الفلترة الحالية.
                        </td>
                      </tr>
                    ) : (
                      students.map((student) => (
                        <tr key={student.id} className="hover:bg-slate-50/70">
                          <td className="p-4">
                            <div className="font-bold text-slate-900">{student.fullName}</div>
                            <div className="text-xs text-slate-500" dir="ltr">
                              {student.email}
                            </div>
                          </td>
                          <td className="p-4">
                            <span className="font-mono bg-slate-100 text-slate-800 px-2.5 py-1 rounded text-xs font-bold">
                              {student.studentCode || '—'}
                            </span>
                          </td>
                          <td className="p-4 text-slate-800">
                            {student.governorate ? (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                {student.governorate}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="p-4">
                            <div className="font-medium text-slate-800">{student.school || '—'}</div>
                            <div className="text-xs text-slate-500">
                              {student.grade || 'السادس الإعدادي'}
                            </div>
                          </td>
                          <td className="p-4 font-mono text-xs text-slate-700" dir="ltr">
                            {student.phone || '—'}
                          </td>
                          <td className="p-4">{getStatusBadge(student.status)}</td>
                          <td className="p-4 text-xs text-slate-600">
                            {formatSafeDate(student.createdAt, 'ar-IQ', '—')}
                          </td>
                          <td className="p-4">
                            <div className="flex items-center gap-2">
                              <Link to={`/admin/students/${student.id}`}>
                                <Button variant="outline" size="sm" className="h-8 px-2.5">
                                  <Eye className="w-4 h-4" />
                                </Button>
                              </Link>
                              {student.status === 'active' ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    setPendingStatusChange({
                                      studentId: student.id,
                                      status: 'suspended',
                                      fullName: student.fullName,
                                    })
                                  }
                                  className="h-8 px-2.5 text-amber-700 hover:bg-amber-50 border-amber-200 text-xs"
                                >
                                  إيقاف
                                </Button>
                              ) : (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    setPendingStatusChange({
                                      studentId: student.id,
                                      status: 'active',
                                      fullName: student.fullName,
                                    })
                                  }
                                  className="h-8 px-2.5 text-emerald-700 hover:bg-emerald-50 border-emerald-200 text-xs"
                                >
                                  تفعيل
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function KeyRoundIcon(props: any) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 18v3c0 .6.4 1 1 1h4v-3h3v-3h2l1.4-1.4a6.5 6.5 0 1 0-4-4Z" />
      <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
    </svg>
  );
}
