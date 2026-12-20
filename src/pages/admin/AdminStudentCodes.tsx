import React, { useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  StudentCodeBatchSummary,
  normalizeArabicDigits,
  studentService,
} from '../../services/studentService';
import { StudentCode, StudentGroup } from '../../types';
import { IRAQ_GOVERNORATES } from '../../lib/iraqGovernorates';
import { Card, CardContent } from '../../components/ui/Card';
import { Button, cn } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { formatSafeDate } from '../../lib/dateUtils';
import { Link } from 'react-router-dom';

const COUNT_PRESETS = [500, 1000, 5000, 10000, 15000, 25000];

export function AdminStudentCodes() {
  const { user } = useAuthStore();
  const [codes, setCodes] = useState<StudentCode[]>([]);
  const [groups, setGroups] = useState<StudentGroup[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [stats, setStats] = useState<{
    total: number;
    unused: number;
    used: number;
    revoked: number;
    batches: StudentCodeBatchSummary[];
  }>({ total: 0, unused: 0, used: 0, revoked: 0, batches: [] });

  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [togglingCodeId, setTogglingCodeId] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [governorateFilter, setGovernorateFilter] = useState('');

  // High-scale generator parameters
  const [genParams, setGenParams] = useState({
    count: 10000,
    prefix: 'MYR',
    academicYear: '27',
    batchLabel: '',
    groupId: '',
    defaultGovernorate: '',
    expiresAt: '',
  });

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmGenerate, setConfirmGenerate] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [generatedBanner, setGeneratedBanner] = useState<{
    batchId: string;
    count: number;
    codes: string[];
  } | null>(null);

  useEffect(() => {
    void loadStats();
    studentService.getGroups().then(setGroups).catch(() => {});
  }, []);

  useEffect(() => {
    void loadCodes(true);
  }, [statusFilter, batchFilter, governorateFilter]);

  async function loadStats() {
    setStatsError(null);
    try {
      const s = await studentService.getCodeStats();
      setStats(s);
    } catch (e: any) {
      setStatsError(e?.message || 'تعذر تحميل إحصائيات الأكواد حالياً.');
    }
  }

  async function loadCodes(reset = true) {
    if (reset) {
      setIsLoading(true);
    } else {
      setIsLoadingMore(true);
    }
    try {
      const res = await studentService.getStudentCodesPaginated({
        limit: 50,
        status: statusFilter || undefined,
        batchId: batchFilter || undefined,
        governorate: governorateFilter || undefined,
        search: search.trim() || undefined,
        cursor: !reset && nextCursor ? nextCursor : undefined,
      });
      if (reset) {
        setCodes(res.codes);
      } else {
        setCodes((prev) => [...prev, ...res.codes]);
      }
      setNextCursor(res.nextCursor);
    } catch (e: any) {
      setErrorMsg(e?.message || 'تعذر تحميل قائمة الأكواد.');
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadCodes(true);
  };

  const handleGenerate = async () => {
    if (!user) return;
    if (genParams.count < 1 || genParams.count > 50000) {
      setErrorMsg('يجب أن يكون عدد الأكواد بين 1 و 50,000 كود في الدفعة الواحدة.');
      return;
    }

    setIsGenerating(true);
    setErrorMsg(null);
    setGeneratedBanner(null);

    try {
      const res = await studentService.generateBulkCodesServer({
        count: genParams.count,
        prefix: genParams.prefix,
        academicYear: genParams.academicYear,
        batchLabel: genParams.batchLabel.trim() || undefined,
        groupId: genParams.groupId || undefined,
        defaultGovernorate: genParams.defaultGovernorate || undefined,
        expiresAt: genParams.expiresAt || undefined,
      });
      setConfirmGenerate(false);
      setGeneratedBanner({
        batchId: res.batchId,
        count: res.count,
        codes: res.codes,
      });
      setBatchFilter(res.batchId);
      await Promise.all([loadStats(), loadCodes(true)]);
    } catch (e: any) {
      console.error(e);
      setErrorMsg(e?.message || 'حدث خطأ أثناء توليد الأكواد.');
    } finally {
      setIsGenerating(false);
    }
  };

  const buildRowMatrix = (rows: Array<Record<string, any>>): string[][] => {
    const header = [
      '#',
      'الكود',
      'الحالة',
      'اسم الطالب',
      'المحافظة',
      'المدرسة',
      'الهاتف',
      'السنة',
      'معرف الدفعة',
      'انتهاء الصلاحية',
      'تاريخ الإنشاء',
    ];
    const body = rows.map((r, idx) => [
      String(idx + 1),
      String(r.code || ''),
      r.status === 'unused'
        ? 'متاح'
        : r.status === 'used'
        ? 'مستخدم'
        : r.status === 'revoked'
        ? 'موقوف'
        : String(r.status || ''),
      String(r.assignedStudentName || r.activatedByName || ''),
      String(r.governorate || ''),
      String(r.school || ''),
      String(r.phone || ''),
      String(r.academicYear || ''),
      String(r.batchId || ''),
      r.expiresAt ? formatSafeDate(r.expiresAt, 'en-CA', '') : '',
      r.createdAt ? formatSafeDate(r.createdAt, 'en-CA', '') : '',
    ]);
    return [header, ...body];
  };

  const downloadExcelRows = (rows: Array<Record<string, any>>, filename: string) => {
    const aoa = buildRowMatrix(rows);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'StudentCodes');
    XLSX.writeFile(wb, filename);
  };

  const downloadCsvRows = (rows: Array<Record<string, any>>, filename: string) => {
    const aoa = buildRowMatrix(rows);
    const escapeCell = (val: string) => {
      if (val.includes(',') || val.includes('"') || val.includes('\n')) {
        return `"${val.replace(/"/g, '""')}"`;
      }
      return val;
    };
    const csvContent = '\uFEFF' + aoa.map((row) => row.map(escapeCell).join(',')).join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildFreshBatchRows = () => {
    if (!generatedBanner) return [];
    const now = new Date().toISOString();
    return generatedBanner.codes.map((code) => ({
      code,
      status: 'unused',
      governorate: genParams.defaultGovernorate || '',
      academicYear: genParams.academicYear,
      batchId: generatedBanner.batchId,
      expiresAt: genParams.expiresAt || '',
      createdAt: now,
    }));
  };

  const handleExportFreshBatch = (format: 'xlsx' | 'csv') => {
    if (!generatedBanner) return;
    const rows = buildFreshBatchRows();
    if (format === 'csv') {
      downloadCsvRows(rows, `meyar-codes-${generatedBanner.batchId}.csv`);
    } else {
      downloadExcelRows(rows, `meyar-codes-${generatedBanner.batchId}.xlsx`);
    }
  };

  const handleExportFiltered = async (format: 'xlsx' | 'csv') => {
    setIsExporting(true);
    setErrorMsg(null);
    try {
      const rows = await studentService.exportStudentCodes({
        batchId: batchFilter || undefined,
        status: statusFilter || undefined,
      });
      if (rows.length === 0) {
        setErrorMsg('لا توجد أكواد مطابقة للتصدير.');
        return;
      }
      const baseName = `meyar-codes-${batchFilter || statusFilter || 'all'}-${new Date()
        .toISOString()
        .slice(0, 10)}`;
      if (format === 'csv') {
        downloadCsvRows(rows, `${baseName}.csv`);
      } else {
        downloadExcelRows(rows, `${baseName}.xlsx`);
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'تعذر تصدير ملف الأكواد.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleToggleCodeStatus = async (item: StudentCode) => {
    if (item.status === 'used' || item.status === 'active') return;
    const nextStatus = item.status === 'revoked' ? 'unused' : 'revoked';
    setTogglingCodeId(item.id);
    setErrorMsg(null);
    try {
      await studentService.updateCodeStatus(item.code, nextStatus);
      setCodes((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, status: nextStatus } : row))
      );
      await loadStats();
    } catch (e: any) {
      setErrorMsg(e?.message || 'تعذر تحديث حالة الكود.');
    } finally {
      setTogglingCodeId(null);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const codeSegmentPreview = genParams.count > 25000 ? '8K4P9-9W2M3' : '8K4P-9W2M';

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-bold font-cairo text-slate-900">مركز توليد وإدارة أكواد الطلاب</h1>
          <p className="text-slate-600 mt-1 text-xs sm:text-sm">
            توليد دفعات عشوائية فريدة حتى 50,000 طالب في الدفعة الواحدة، مع التوزيع الجغرافي وتصدير Excel وCSV.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2 shrink-0">
          <Link to="/admin/students/import" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full sm:w-auto min-h-[44px] h-11 gap-2 border-slate-300 whitespace-nowrap shrink-0">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              استيراد شيت Excel بالأسماء والأكواد
            </Button>
          </Link>
          <Button
            variant="outline"
            onClick={() => handleExportFiltered('csv')}
            disabled={isExporting}
            className="w-full sm:w-auto min-h-[44px] h-11 gap-2 border-slate-300 whitespace-nowrap shrink-0"
          >
            {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            تصدير سريع (.csv)
          </Button>
          <Button
            variant="outline"
            onClick={() => handleExportFiltered('xlsx')}
            disabled={isExporting}
            className="w-full sm:w-auto min-h-[44px] h-11 gap-2 border-slate-300 whitespace-nowrap shrink-0"
          >
            {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            تصدير Excel (.xlsx)
          </Button>
        </div>
      </div>

      {statsError && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{statsError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadStats()}
            className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100 gap-1.5 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            إعادة المحاولة
          </Button>
        </div>
      )}

      {/* Summary Statistics (Single-Elevation Cards + Tabular Figures) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card className="border-slate-200 shadow-none">
          <CardContent className="p-4">
            <div className="text-xs font-bold text-slate-500">إجمالي الأكواد · {stats.batches.length} دفعة</div>
            <div className="text-2xl font-black font-mono tabular-nums text-slate-950 mt-1">
              {stats.total.toLocaleString('en-US')}
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-none">
          <CardContent className="p-4">
            <div className="text-xs font-bold text-emerald-700">أكواد جاهزة للتفعيل</div>
            <div className="text-2xl font-black font-mono tabular-nums text-emerald-700 mt-1">
              {stats.unused.toLocaleString('en-US')}
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-none">
          <CardContent className="p-4">
            <div className="text-xs font-bold text-indigo-700">أكواد مفعّلة ومربوطة بطلاب</div>
            <div className="text-2xl font-black font-mono tabular-nums text-indigo-700 mt-1">
              {stats.used.toLocaleString('en-US')}
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-none">
          <CardContent className="p-4">
            <div className="text-xs font-bold text-amber-700">أكواد موقوفة إدارياً</div>
            <div className="text-2xl font-black font-mono tabular-nums text-amber-700 mt-1">
              {stats.revoked.toLocaleString('en-US')}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* High-Scale Code Generator */}
      <Card className="bg-slate-950 text-white border-slate-800 shadow-none">
        <CardContent className="p-4 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-black font-cairo text-base sm:text-lg flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-amber-400 shrink-0" />
                توليد دفعات عالية السعة (أكواد فريدة غير متسلسلة حتى 50,000 طالب)
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                توليد تشفيري عالي الإنتروبي خالٍ من الأحرف المتشابهة (0/O/1/I) مع فحص تصادم لحظي ضد قاعدة البيانات.
              </p>
            </div>
            <div className="font-mono tabular-nums text-xs text-slate-200 bg-white/5 px-3 py-1.5 rounded-lg border border-white/15 break-all">
              {genParams.prefix || 'MYR'}-{genParams.academicYear || '27'}-{codeSegmentPreview}
            </div>
          </div>

          {/* Preset Quantities */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-300 ml-1">اختيار سريع للعدد:</span>
            {COUNT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setGenParams((p) => ({ ...p, count: preset }))}
                className={cn(
                  'min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-mono tabular-nums font-bold transition-colors border whitespace-nowrap shrink-0',
                  genParams.count === preset
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-white/5 text-slate-200 border-white/15 hover:bg-white/10'
                )}
              >
                {preset.toLocaleString('en-US')}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                العدد المطلوب (1 – 50,000)
              </label>
              <Input
                type="number"
                min={1}
                max={50000}
                value={String(genParams.count)}
                onChange={(e) =>
                  setGenParams((p) => ({
                    ...p,
                    count: Number(normalizeArabicDigits(e.target.value)) || 0,
                  }))
                }
                className="bg-white text-slate-950 font-mono tabular-nums font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">البادئة (Prefix)</label>
              <Input
                value={genParams.prefix}
                onChange={(e) =>
                  setGenParams((p) => ({
                    ...p,
                    prefix: normalizeArabicDigits(e.target.value).toUpperCase(),
                  }))
                }
                className="bg-white text-slate-950 font-mono font-bold uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">رمز الدفعة / السنة</label>
              <Input
                value={genParams.academicYear}
                onChange={(e) =>
                  setGenParams((p) => ({
                    ...p,
                    academicYear: normalizeArabicDigits(e.target.value).toUpperCase(),
                  }))
                }
                className="bg-white text-slate-950 font-mono font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                اسم وصفي للدفعة (اختياري)
              </label>
              <Input
                placeholder="مثال: دفعة معاهد الرصافة الأولى"
                value={genParams.batchLabel}
                onChange={(e) => setGenParams((p) => ({ ...p, batchLabel: e.target.value }))}
                className="bg-white text-slate-950"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                ربط تلقائي بمجموعة (اختياري)
              </label>
              <select
                value={genParams.groupId}
                onChange={(e) => setGenParams((p) => ({ ...p, groupId: e.target.value }))}
                className="w-full h-11 px-3 rounded-lg bg-white text-slate-950 text-sm font-medium"
              >
                <option value="">بدون مجموعة مخصصة</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                محافظة التوزيع (اختياري)
              </label>
              <select
                value={genParams.defaultGovernorate}
                onChange={(e) =>
                  setGenParams((p) => ({ ...p, defaultGovernorate: e.target.value }))
                }
                className="w-full h-11 px-3 rounded-lg bg-white text-slate-950 text-sm font-medium"
              >
                <option value="">عام (يحددها الطالب)</option>
                {IRAQ_GOVERNORATES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                تاريخ انتهاء الصلاحية (اختياري)
              </label>
              <Input
                type="date"
                value={genParams.expiresAt}
                onChange={(e) => setGenParams((p) => ({ ...p, expiresAt: e.target.value }))}
                className="bg-white text-slate-950 font-mono"
              />
            </div>

            <Button
              onClick={() => setConfirmGenerate(true)}
              disabled={isGenerating}
              className="gap-2 w-full h-11 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black whitespace-nowrap shrink-0"
            >
              {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              توليد الدفعة الآن
            </Button>
          </div>

          {confirmGenerate && (
            <div className="p-4 rounded-xl bg-white/10 border border-amber-300/40 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-bold text-white">
                تأكيد توليد {genParams.count.toLocaleString('en-US')} كود فريد عشوائي غير مكرر؟
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmGenerate(false)}
                  disabled={isGenerating}
                  className="border-white/30 text-white hover:bg-white/10 whitespace-nowrap shrink-0"
                >
                  إلغاء
                </Button>
                <Button
                  size="sm"
                  onClick={handleGenerate}
                  disabled={isGenerating}
                  className="bg-emerald-500 hover:bg-emerald-600 text-white font-bold whitespace-nowrap shrink-0"
                >
                  {isGenerating ? 'جاري التوليد والحفظ على الخادم...' : 'تأكيد التنفيذ الآن'}
                </Button>
              </div>
            </div>
          )}

          {generatedBanner && (
            <div className="p-4 rounded-xl bg-emerald-950/90 border border-emerald-500/50 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm font-bold text-emerald-100">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span>
                  تم بنجاح توليد وحفظ{' '}
                  <span className="font-mono tabular-nums">
                    {generatedBanner.count.toLocaleString('en-US')}
                  </span>{' '}
                  كود فريد تماماً ({generatedBanner.batchId}).
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleExportFreshBatch('csv')}
                  className="bg-white/15 text-white hover:bg-white/25 font-bold gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4" />
                  تحميل CSV فوري
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleExportFreshBatch('xlsx')}
                  className="bg-white text-slate-950 hover:bg-slate-100 font-bold gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4" />
                  تحميل Excel (.xlsx)
                </Button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-950 border border-rose-500/40 text-rose-100 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Filters & Search */}
      <Card className="border-slate-200 shadow-none">
        <CardContent className="p-4">
          <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-4 relative">
              <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-slate-400">
                <Search className="w-4 h-4" />
              </div>
              <Input
                placeholder="بحث برقم الكود الدقيق، اسم الطالب، المدرسة، الهاتف..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pr-10"
              />
            </div>

            <div className="md:col-span-2">
              <select
                className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">كل الحالات</option>
                <option value="unused">غير مستخدم (متاح)</option>
                <option value="used">مفعّل (مستخدم)</option>
                <option value="revoked">موقوف إدارياً</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                value={batchFilter}
                onChange={(e) => setBatchFilter(e.target.value)}
              >
                <option value="">كل الدفعات ({stats.batches.length})</option>
                {stats.batches.map((b) => (
                  <option key={b.batchId} value={b.batchId}>
                    {b.label} ({b.count})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                value={governorateFilter}
                onChange={(e) => setGovernorateFilter(e.target.value)}
              >
                <option value="">كل المحافظات</option>
                {IRAQ_GOVERNORATES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-1">
              <Button type="submit" className="w-full h-11 whitespace-nowrap shrink-0">
                بحث
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Codes Table */}
      <Card className="border-slate-200 shadow-none">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right rtl">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs">
                  <tr>
                    <th className="p-4 font-bold text-slate-700">الكود</th>
                    <th className="p-4 font-bold text-slate-700">الحالة</th>
                    <th className="p-4 font-bold text-slate-700">الطالب المخصص / المفعّل</th>
                    <th className="p-4 font-bold text-slate-700">المحافظة</th>
                    <th className="p-4 font-bold text-slate-700">المدرسة</th>
                    <th className="p-4 font-bold text-slate-700">الدفعة / التاريخ</th>
                    <th className="p-4 font-bold text-slate-700">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {codes.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-10 text-center text-slate-500">
                        لا توجد أكواد مطابقة للبحث أو الفلترة الحالية.
                      </td>
                    </tr>
                  ) : (
                    codes.map((c) => {
                      const studentName = c.activatedByName || c.assignedStudentName || '';
                      const isLocked = c.status === 'used' || c.status === 'active';
                      const isRevoked = c.status === 'revoked';
                      return (
                        <tr key={c.id} className="hover:bg-slate-50/70">
                          <td className="p-4 font-mono tabular-nums font-bold text-slate-900 tracking-wider whitespace-nowrap">
                            {c.code}
                          </td>
                          <td className="p-4 whitespace-nowrap">
                            <span
                              className={cn(
                                'text-xs font-bold inline-flex items-center gap-1.5',
                                c.status === 'unused'
                                  ? 'text-emerald-700'
                                  : isLocked
                                  ? 'text-indigo-700'
                                  : 'text-amber-700'
                              )}
                            >
                              {isLocked && <ShieldCheck className="w-3.5 h-3.5" />}
                              {isRevoked && <Ban className="w-3.5 h-3.5" />}
                              {c.status === 'unused'
                                ? 'غير مستخدم'
                                : isLocked
                                ? 'مفعّل'
                                : isRevoked
                                ? 'موقوف'
                                : c.status}
                            </span>
                          </td>
                          <td className="p-4 text-slate-800 font-medium">
                            {studentName ? (
                              <div>
                                <div>{studentName}</div>
                                {c.assignedStudentName && c.status === 'unused' && (
                                  <div className="text-[11px] text-slate-400">مخصص مسبقاً من الشيت</div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400 text-xs">غير معين بعد</span>
                            )}
                          </td>
                          <td className="p-4 text-slate-700">{c.governorate || '—'}</td>
                          <td className="p-4 text-slate-700">{c.school || '—'}</td>
                          <td className="p-4 text-xs text-slate-500 font-mono tabular-nums">
                            <div className="text-[11px] text-slate-600">{c.batchId || '—'}</div>
                            <div>{formatSafeDate(c.createdAt, 'ar-IQ', '—')}</div>
                          </td>
                          <td className="p-4">
                            <div className="flex items-center gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => copyToClipboard(c.code, c.id)}
                                className="gap-1.5 h-8 px-2.5 text-xs whitespace-nowrap shrink-0"
                              >
                                {copiedId === c.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                نسخ
                              </Button>
                              {!isLocked && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={togglingCodeId === c.id}
                                  onClick={() => handleToggleCodeStatus(c)}
                                  className={cn(
                                    'gap-1 h-8 px-2.5 text-xs whitespace-nowrap shrink-0',
                                    isRevoked
                                      ? 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                                      : 'text-amber-700 border-amber-200 hover:bg-amber-50'
                                  )}
                                >
                                  {togglingCodeId === c.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : isRevoked ? (
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  ) : (
                                    <Ban className="w-3.5 h-3.5" />
                                  )}
                                  {isRevoked ? 'تفعيل' : 'إيقاف'}
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {nextCursor && !isLoading && (
            <div className="p-4 border-t border-slate-100 flex justify-center">
              <Button
                variant="outline"
                onClick={() => loadCodes(false)}
                disabled={isLoadingMore}
                className="gap-2 text-sm whitespace-nowrap shrink-0"
              >
                {isLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                تحميل المزيد من الأكواد
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
