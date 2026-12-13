import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { supervisorService } from '../../services/supervisorService';
import { parentService } from '../../services/parentService';
import { ShieldCheck, Users, Loader2, Check, UserX, UserCheck } from 'lucide-react';

export function AdminSupervisors() {
  const [tab, setTab] = useState<'supervisors' | 'parents'>('supervisors');
  const [supervisors, setSupervisors] = useState<any[]>([]);
  const [options, setOptions] = useState<any>({ schools: [], grades: [], groups: [], subjects: [], teachers: [] });
  const [links, setLinks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Manual parent-student link form
  const [manualParentId, setManualParentId] = useState('');
  const [manualStudentId, setManualStudentId] = useState('');
  const [manualRel, setManualRel] = useState('father');

  // Local editable scopes map
  const [draftScopes, setDraftScopes] = useState<Record<string, any>>({});

  const loadData = async () => {
    setLoading(true);
    setErr('');
    try {
      const [supRes, linkRes] = await Promise.all([
        supervisorService.adminGetSupervisors(),
        parentService.adminGetAllLinks(),
      ]);
      const sups = supRes.supervisors || [];
      setSupervisors(sups);
      setOptions(supRes.options || { schools: [], grades: [], groups: [], subjects: [], teachers: [] });
      setLinks(linkRes.links || []);

      const nextDrafts: Record<string, any> = {};
      sups.forEach((s: any) => {
        nextDrafts[s.uid] = {
          scopeMode: s.scope?.scopeMode || 'scoped',
          allowedSchoolsText: (s.scope?.allowedSchools || []).join('، '),
          allowedGroupIds: s.scope?.allowedGroupIds || [],
          allowedGradeIds: s.scope?.allowedGradeIds || [],
          allowedSubjectIds: s.scope?.allowedSubjectIds || [],
          allowedTeacherIds: s.scope?.allowedTeacherIds || [],
        };
      });
      setDraftScopes(nextDrafts);
    } catch (e: any) {
      setErr(e.message || 'تعذر تحميل بيانات الحوكمة.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const toggleArrayValue = (uid: string, field: string, value: string) => {
    setDraftScopes((prev) => {
      const cur = prev[uid] || {};
      const arr: string[] = Array.isArray(cur[field]) ? cur[field] : [];
      const next = arr.includes(value) ? arr.filter((x) => x !== value) : [...arr, value];
      return { ...prev, [uid]: { ...cur, [field]: next } };
    });
  };

  const handleSaveScope = async (uid: string) => {
    setSavingUid(uid);
    setMsg('');
    setErr('');
    try {
      const d = draftScopes[uid] || {};
      const schools = String(d.allowedSchoolsText || '')
        .split(/[،,]/)
        .map((s) => s.trim())
        .filter(Boolean);

      await supervisorService.adminUpdateSupervisorScope(uid, {
        scopeMode: d.scopeMode || 'scoped',
        allowedSchools: schools,
        allowedGroupIds: d.allowedGroupIds || [],
        allowedGradeIds: d.allowedGradeIds || [],
        allowedSubjectIds: d.allowedSubjectIds || [],
        allowedTeacherIds: d.allowedTeacherIds || [],
      });
      setMsg('تم حفظ وتحديث النطاق الإشرافي بنجاح.');
      await loadData();
    } catch (e: any) {
      setErr(e.message || 'تعذر حفظ النطاق.');
    } finally {
      setSavingUid(null);
    }
  };

  const handleLinkAction = async (linkId: string, action: 'approve' | 'revoke') => {
    try {
      await parentService.updateLinkConsent(linkId, action);
      setMsg(action === 'approve' ? 'تم تفعيل ربط ولي الأمر.' : 'تم إلغاء ربط ولي الأمر.');
      await loadData();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const handleManualLink = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await parentService.adminUpsertLink({
        parentId: manualParentId.trim(),
        studentId: manualStudentId.trim(),
        relationship: manualRel,
        status: 'active',
      });
      setMsg('تم إنشاء ربط موثق بين ولي الأمر والطالب بنجاح.');
      setManualParentId('');
      setManualStudentId('');
      await loadData();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  if (loading) {
    return (
      <div className="py-20 flex justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-cairo text-slate-900">إدارة الإشراف التربوي وأولياء الأمور</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            تحديد النطاق الصارم للمشرفين التربويين واعتماد روابط أولياء الأمور والطلاب
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant={tab === 'supervisors' ? 'primary' : 'outline'} onClick={() => setTab('supervisors')} className="gap-1.5 min-h-[44px] flex-1 sm:flex-none">
            <ShieldCheck className="w-4 h-4" />
            نطاقات المشرفين ({supervisors.length})
          </Button>
          <Button variant={tab === 'parents' ? 'primary' : 'outline'} onClick={() => setTab('parents')} className="gap-1.5 min-h-[44px] flex-1 sm:flex-none">
            <Users className="w-4 h-4" />
            روابط أولياء الأمور ({links.length})
          </Button>
        </div>
      </div>

      {err && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{err}</div>}
      {msg && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{msg}</div>}

      {tab === 'supervisors' && (
        <div className="space-y-4">
          {supervisors.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-sm text-slate-500">
                لا يوجد مستخدمون بدور مشرف تربوي (supervisor) مسجلون حالياً. يتم اعتماد صلاحية المشرف للحسابات المسجلة عبر سجل الصلاحيات الإداري (userRoles).
              </CardContent>
            </Card>
          ) : (
            supervisors.map((sup) => {
              const d = draftScopes[sup.uid] || {};
              return (
                <Card key={sup.uid} className="border-slate-200">
                  <CardHeader className="pb-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-base font-cairo">{sup.name}</CardTitle>
                        <CardDescription dir="ltr" className="text-right">{sup.email}</CardDescription>
                      </div>
                      <select
                        value={d.scopeMode || 'scoped'}
                        onChange={(e) =>
                          setDraftScopes((prev) => ({
                            ...prev,
                            [sup.uid]: { ...prev[sup.uid], scopeMode: e.target.value },
                          }))
                        }
                        className="min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 text-base sm:text-sm bg-white font-bold"
                      >
                        <option value="scoped">نطاق مقيد ومحدد</option>
                        <option value="all">إشراف عام (جميع المدارس والمجموعات)</option>
                      </select>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {d.scopeMode !== 'all' && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div>
                          <Input
                            label="المدارس المسموحة (مفصولة بفاصلة)"
                            placeholder="ثانوية الكرخ، إعدادية بغداد..."
                            value={d.allowedSchoolsText || ''}
                            onChange={(e) =>
                              setDraftScopes((prev) => ({
                                ...prev,
                                [sup.uid]: { ...prev[sup.uid], allowedSchoolsText: e.target.value },
                              }))
                            }
                          />
                        </div>

                        <div>
                          <p className="font-bold text-slate-700 mb-1.5">المجموعات المسموحة</p>
                          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 border border-slate-200 rounded-lg">
                            {(options.groups || []).map((g: any) => (
                              <label key={g.id} className="flex items-center gap-1 px-2 py-1 rounded bg-slate-50 border border-slate-200 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={(d.allowedGroupIds || []).includes(g.id)}
                                  onChange={() => toggleArrayValue(sup.uid, 'allowedGroupIds', g.id)}
                                />
                                {g.name}
                              </label>
                            ))}
                          </div>
                        </div>

                        <div>
                          <p className="font-bold text-slate-700 mb-1.5">المواد الدراسية</p>
                          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 border border-slate-200 rounded-lg">
                            {(options.subjects || []).map((sb: any) => (
                              <label key={sb.id} className="flex items-center gap-1 px-2 py-1 rounded bg-slate-50 border border-slate-200 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={(d.allowedSubjectIds || []).includes(sb.id)}
                                  onChange={() => toggleArrayValue(sup.uid, 'allowedSubjectIds', sb.id)}
                                />
                                {sb.name}
                              </label>
                            ))}
                          </div>
                        </div>

                        <div>
                          <p className="font-bold text-slate-700 mb-1.5">الأساتذة ضمن النطاق</p>
                          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 border border-slate-200 rounded-lg">
                            {(options.teachers || []).map((tc: any) => (
                              <label key={tc.uid} className="flex items-center gap-1 px-2 py-1 rounded bg-slate-50 border border-slate-200 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={(d.allowedTeacherIds || []).includes(tc.uid)}
                                  onChange={() => toggleArrayValue(sup.uid, 'allowedTeacherIds', tc.uid)}
                                />
                                {tc.name}
                              </label>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end">
                      <Button size="sm" onClick={() => handleSaveScope(sup.uid)} disabled={savingUid === sup.uid} className="gap-1.5">
                        <Check className="w-4 h-4" />
                        {savingUid === sup.uid ? 'جاري الحفظ...' : 'اعتماد وحفظ النطاق'}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      )}

      {tab === 'parents' && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-cairo">إنشاء / توثيق ربط ولي أمر إدارياً</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleManualLink} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <Input
                  label="معرف ولي الأمر (UID)"
                  value={manualParentId}
                  onChange={(e) => setManualParentId(e.target.value)}
                  dir="ltr"
                  required
                />
                <Input
                  label="معرف الطالب (UID)"
                  value={manualStudentId}
                  onChange={(e) => setManualStudentId(e.target.value)}
                  dir="ltr"
                  required
                />
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">الصلة</label>
                  <select
                    value={manualRel}
                    onChange={(e) => setManualRel(e.target.value)}
                    className="w-full min-h-[44px] h-11 px-3 rounded-lg border border-slate-300 bg-white text-base sm:text-sm"
                  >
                    <option value="father">الأب</option>
                    <option value="mother">الأم</option>
                    <option value="guardian">ولي الأمر</option>
                  </select>
                </div>
                <Button type="submit" className="min-h-[44px] h-11">توثيق وربط</Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base font-cairo">سجل روابط أولياء الأمور ({links.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {links.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">لا توجد روابط مسجلة حالياً.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-right">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="p-3 font-bold">ولي الأمر</th>
                        <th className="p-3 font-bold">الطالب</th>
                        <th className="p-3 font-bold">الصلة</th>
                        <th className="p-3 font-bold">الحالة</th>
                        <th className="p-3 font-bold">إجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {links.map((l) => (
                        <tr key={l.id}>
                          <td className="p-3">
                            <p className="font-bold">{l.parentName}</p>
                            <p className="text-xs text-slate-500" dir="ltr">{l.parentEmail}</p>
                          </td>
                          <td className="p-3 font-bold">{l.studentName}</td>
                          <td className="p-3 text-xs">{l.relationship}</td>
                          <td className="p-3 text-xs font-bold">{l.status}</td>
                          <td className="p-3 flex gap-2">
                            {l.status !== 'active' && (
                              <Button size="sm" variant="outline" onClick={() => handleLinkAction(l.id, 'approve')} className="gap-1 text-emerald-700">
                                <UserCheck className="w-3.5 h-3.5" />
                                تفعيل
                              </Button>
                            )}
                            {l.status === 'active' && (
                              <Button size="sm" variant="outline" onClick={() => handleLinkAction(l.id, 'revoke')} className="gap-1 text-red-600">
                                <UserX className="w-3.5 h-3.5" />
                                إلغاء
                              </Button>
                            )}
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
      )}
    </div>
  );
}
