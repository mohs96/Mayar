import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { studentService } from '../../services/studentService';
import { StudentGroup } from '../../types';
import { Card, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Loader2, Plus, Users, Eye, Edit, Trash2 } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { AdminGroupComparison } from './AdminGroupComparison';

export function AdminGroups() {
  const { user } = useAuthStore();
  const [groups, setGroups] = useState<StudentGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [newGroup, setNewGroup] = useState({ name: '', academicYear: '', branch: 'scientific' });
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    loadGroups();
  }, []);

  async function loadGroups() {
    setIsLoading(true);
    try {
      const data = await studentService.getGroups();
      setGroups(data);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroup.name || !newGroup.academicYear || !user) return;
    setIsCreating(true);
    setFormError(null);
    try {
      await studentService.createGroup({
        name: newGroup.name,
        academicYear: newGroup.academicYear,
        branch: newGroup.branch,
        status: 'active'
      }, user.uid || user.id);
      setNewGroup({ name: '', academicYear: '', branch: 'scientific' });
      await loadGroups();
    } catch (e) {
      console.error(e);
      setFormError('تعذر إنشاء المجموعة. يرجى المحاولة مرة أخرى.');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">المجموعات الدراسية</h1>
          <p className="text-slate-600 mt-1">إدارة وتقسيم الطلاب في مجموعات لتحسين المتابعة</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="md:col-span-1 bg-white border-slate-200 h-fit">
          <CardContent className="p-6">
            <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
              <Plus className="w-5 h-5 text-primary-600" /> إضافة مجموعة جديدة
            </h3>
            {formError && (
              <div className="mb-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold">
                {formError}
              </div>
            )}
            <form onSubmit={handleCreateGroup} className="space-y-4">
              <Input 
                label="اسم المجموعة" 
                placeholder="مثال: مجموعة A" 
                value={newGroup.name}
                onChange={e => setNewGroup(p => ({ ...p, name: e.target.value }))}
                required
              />
              <Input 
                label="السنة الدراسية" 
                placeholder="2027" 
                value={newGroup.academicYear}
                onChange={e => setNewGroup(p => ({ ...p, academicYear: e.target.value }))}
                required
              />
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">الفرع</label>
                <select 
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 focus:border-primary-500 outline-none"
                  value={newGroup.branch}
                  onChange={e => setNewGroup(p => ({ ...p, branch: e.target.value }))}
                >
                  <option value="scientific">علمي</option>
                  <option value="literary">أدبي</option>
                </select>
              </div>
              <Button type="submit" className="w-full gap-2" disabled={isCreating}>
                {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                حفظ المجموعة
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardContent className="p-0">
            {isLoading ? (
              <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right rtl">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="p-4 font-bold text-slate-700">اسم المجموعة</th>
                      <th className="p-4 font-bold text-slate-700">السنة</th>
                      <th className="p-4 font-bold text-slate-700">الفرع</th>
                      <th className="p-4 font-bold text-slate-700">الحالة</th>
                      <th className="p-4 font-bold text-slate-700">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {groups.length === 0 ? (
                      <tr><td colSpan={5} className="p-8 text-center text-slate-500">لا توجد مجموعات.</td></tr>
                    ) : groups.map(g => (
                      <tr key={g.id} className="hover:bg-slate-50">
                        <td className="p-4 font-bold text-slate-800">{g.name}</td>
                        <td className="p-4 text-slate-600">{g.academicYear}</td>
                        <td className="p-4 text-slate-600">{g.branch === 'scientific' ? 'علمي' : 'أدبي'}</td>
                        <td className="p-4">
                           <span className={`px-2 py-1 text-xs font-bold rounded-full ${g.status === 'active' ? 'bg-success-100 text-success-700' : 'bg-slate-100 text-slate-600'}`}>
                             {g.status === 'active' ? 'نشط' : 'مؤرشف'}
                           </span>
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            <Link to={`/admin/groups/${g.id}`}>
                              <Button variant="outline" size="sm" className="h-8 px-2 gap-1 text-primary-600 hover:bg-primary-50">
                                <Eye className="w-4 h-4" /> عرض والتفاصيل
                              </Button>
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      
      <div className="mt-8">
        <AdminGroupComparison />
      </div>
    </div>
  );
}
