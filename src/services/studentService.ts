import { collection, doc, getDocs, getDoc, getCountFromServer, addDoc, updateDoc, query, where, orderBy, limit, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../firebase/config';
import { fetchWithRetry, getAuthHeaders, isTransientConnectionError, parseJsonResponse, retryOnTransientError } from '../lib/api';
import { toSafeMillis } from '../lib/dateUtils';
import { Student, StudentCode, StudentGender, StudentGroup, StudentImportLog } from '../types';

const ARABIC_INDIC_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

export function normalizeArabicDigits(raw: unknown): string {
  return String(raw || '')
    .replace(/[\u200E\u200F\u202A-\u202E]/g, '')
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_DIGITS[ch] ?? ch);
}

export function normalizeStudentCodeInput(raw: unknown): string {
  return normalizeArabicDigits(raw)
    .trim()
    .toUpperCase()
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export interface ActivateStudentCodePayload {
  code: string;
  fullName: string;
  gender: StudentGender;
  governorate: string;
  school: string;
  phone?: string;
  parentPhone?: string;
  branch?: string;
  grade?: string;
  section?: string;
  studyGoal?: string;
  academicYear?: string;
  groupId?: string;
}

export interface CodeCheckResponse {
  valid: boolean;
  code?: string;
  status?: string;
  academicYear?: string;
  batchId?: string;
  expiresAt?: string;
  error?: string;
  preassigned?: {
    fullName?: string;
    gender?: StudentGender;
    governorate?: string;
    school?: string;
    phone?: string;
    maskedPhone?: string;
    branch?: string;
    groupId?: string;
    groupName?: string;
  };
}

export interface BulkGenerateCodesResponse {
  success: boolean;
  batchId: string;
  count: number;
  prefix: string;
  academicYear: string;
  groupId?: string;
  groupName?: string;
  expiresAt?: string;
  createdAt: string;
  codes: string[];
}

export interface StudentCodeBatchSummary {
  id: string;
  batchId: string;
  label: string;
  count: number;
  prefix?: string;
  academicYear?: string;
  groupId?: string;
  groupName?: string;
  governorate?: string;
  expiresAt?: string;
  importSource?: string;
  createdAt: string;
}

export interface RosterImportRowInput {
  fullName: string;
  code: string;
  gender?: StudentGender;
  governorate: string;
  school: string;
  phone?: string;
  branch?: string;
}

export interface RosterImportResponse {
  success: boolean;
  logId: string;
  batchId: string;
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  errors: Array<{ rowNumber: number; code?: string; reason: string }>;
}

export const studentService = {
  // --- Students ---
  async getStudents(filters?: {
    search?: string;
    status?: string;
    groupId?: string;
    governorate?: string;
    academicYear?: string;
  }): Promise<Student[]> {
    try {
      const headers = await getAuthHeaders();
      const sp = new URLSearchParams();
      if (filters?.search) sp.set('search', filters.search);
      if (filters?.status) sp.set('status', filters.status);
      if (filters?.groupId) sp.set('groupId', filters.groupId);
      if (filters?.governorate) sp.set('governorate', filters.governorate);
      const res = await fetch(`/api/students/list?${sp.toString()}`, { headers });
      if (res.ok) {
        const data = await parseJsonResponse(res);
        if (Array.isArray(data?.students)) {
          let list = data.students as Student[];
          if (filters?.academicYear) {
            list = list.filter((st) => st.academicYear === filters.academicYear);
          }
          return list;
        }
      }
    } catch {
      // Fallback to direct Firestore query
    }

    let q = query(collection(db, 'students'));
    if (filters?.groupId) {
      q = query(collection(db, 'students'), where('groupId', '==', filters.groupId));
    } else if (filters?.status) {
      q = query(collection(db, 'students'), where('status', '==', filters.status));
    }

    const snapshot = await getDocs(q);
    let filtered = snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as Student));

    if (filters?.governorate) {
      filtered = filtered.filter((st) => st.governorate === filters.governorate);
    }
    if (filters?.search) {
      const s = filters.search.toLowerCase();
      filtered = filtered.filter(
        (st) =>
          st.fullName?.toLowerCase().includes(s) ||
          st.studentCode?.toLowerCase().includes(s) ||
          st.school?.toLowerCase().includes(s) ||
          st.governorate?.toLowerCase().includes(s)
      );
    }
    if (filters?.academicYear) {
      filtered = filtered.filter((st) => st.academicYear === filters.academicYear);
    }

    return filtered.sort((a, b) => toSafeMillis(b.createdAt) - toSafeMillis(a.createdAt));
  },

  async getStudent(id: string): Promise<Student | null> {
    const docRef = doc(db, 'students', id);
    const snapshot = await getDoc(docRef);
    if (!snapshot.exists()) return null;
    return { id: snapshot.id, ...(snapshot.data() as any) } as Student;
  },

  async updateStudent(id: string, updates: Partial<Student>, actorUid?: string): Promise<void> {
    const docRef = doc(db, 'students', id);
    await updateDoc(docRef, { ...updates, updatedAt: serverTimestamp() });
    if (actorUid) {
      await this.logAudit(actorUid, 'admin', 'update_student', 'student', id, updates);
    }
  },

  async updateStudentStatus(id: string, status: Student['status'], actorUid: string): Promise<void> {
    const docRef = doc(db, 'students', id);
    const isActive = status === 'active';
    await updateDoc(docRef, { status, isActive, updatedAt: serverTimestamp() });
    await this.logAudit(actorUid, 'admin', `update_status_${status}`, 'student', id);
  },

  // --- Student Codes (High-Scale Server API + Legacy Helpers) ---
  async checkActivationCode(code: string): Promise<CodeCheckResponse> {
    const cleanCode = normalizeStudentCodeInput(code);
    const res = await fetch('/api/students/check-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: cleanCode }),
    });
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      return {
        valid: false,
        status: data?.status,
        error: data?.error || 'كود التفعيل غير صالح أو مستخدم مسبقاً.',
      };
    }
    return data as CodeCheckResponse;
  },

  async getCodeStats(): Promise<{
    total: number;
    unused: number;
    used: number;
    revoked: number;
    batches: StudentCodeBatchSummary[];
  }> {
    let shouldFallback = false;
    try {
      const res = await fetchWithRetry(
        '/api/students/codes/stats',
        { headers: await getAuthHeaders() },
        2,
        450
      );
      if (res.ok) {
        const data = await parseJsonResponse(res).catch(() => ({}));
        return {
          total: Number(data?.total || 0),
          unused: Number(data?.unused || 0),
          used: Number(data?.used || 0),
          revoked: Number(data?.revoked || 0),
          batches: Array.isArray(data?.batches) ? data.batches : [],
        };
      }
      if (res.status === 401 || res.status === 403) {
        const data = await parseJsonResponse(res).catch(() => ({}));
        throw new Error(data?.error || 'ليس لديك صلاحية لعرض إحصائيات الأكواد.');
      }
      if (res.status >= 500) {
        shouldFallback = true;
      } else {
        const data = await parseJsonResponse(res).catch(() => ({}));
        throw new Error(data?.error || 'تعذر تحميل إحصائيات الأكواد.');
      }
    } catch (err) {
      if (isTransientConnectionError(err)) {
        shouldFallback = true;
      } else {
        throw err;
      }
    }

    if (shouldFallback) {
      try {
        const codesCol = collection(db, 'studentCodes');
        const [totalRes, unusedRes, usedRes, revokedRes, batchesRes] = await Promise.allSettled([
          retryOnTransientError(() => getCountFromServer(codesCol), 2, 450),
          retryOnTransientError(() => getCountFromServer(query(codesCol, where('status', '==', 'unused'))), 2, 450),
          retryOnTransientError(() => getCountFromServer(query(codesCol, where('status', '==', 'used'))), 2, 450),
          retryOnTransientError(() => getCountFromServer(query(codesCol, where('status', '==', 'revoked'))), 2, 450),
          retryOnTransientError(
            () => getDocs(query(collection(db, 'studentCodeBatches'), orderBy('createdAt', 'desc'), limit(30))),
            2,
            450
          ),
        ]);

        const anySucceeded = [totalRes, unusedRes, usedRes, revokedRes, batchesRes].some(
          (r) => r.status === 'fulfilled'
        );
        if (!anySucceeded) {
          throw new Error('تعذر الاتصال بالخادم أو قاعدة البيانات لتحميل إحصائيات الأكواد. يرجى إعادة المحاولة.');
        }

        return {
          total: totalRes.status === 'fulfilled' ? totalRes.value.data().count : 0,
          unused: unusedRes.status === 'fulfilled' ? unusedRes.value.data().count : 0,
          used: usedRes.status === 'fulfilled' ? usedRes.value.data().count : 0,
          revoked: revokedRes.status === 'fulfilled' ? revokedRes.value.data().count : 0,
          batches:
            batchesRes.status === 'fulfilled'
              ? batchesRes.value.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))
              : [],
        };
      } catch {
        throw new Error('تعذر الاتصال بالخادم أو قاعدة البيانات لتحميل إحصائيات الأكواد. يرجى إعادة المحاولة.');
      }
    }

    throw new Error('تعذر تحميل إحصائيات الأكواد.');
  },

  async getStudentCodesPaginated(params?: {
    limit?: number;
    status?: string;
    batchId?: string;
    governorate?: string;
    search?: string;
    cursor?: string;
  }): Promise<{ codes: StudentCode[]; nextCursor: string | null }> {
    const sp = new URLSearchParams();
    if (params?.limit) sp.set('limit', String(params.limit));
    if (params?.status) sp.set('status', params.status);
    if (params?.batchId) sp.set('batchId', params.batchId);
    if (params?.governorate) sp.set('governorate', params.governorate);
    if (params?.search) sp.set('search', normalizeArabicDigits(params.search));
    if (params?.cursor) sp.set('cursor', params.cursor);

    const res = await fetchWithRetry(
      `/api/students/codes?${sp.toString()}`,
      { headers: await getAuthHeaders() },
      2,
      450
    );
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر جلب قائمة الأكواد.');
    }
    return {
      codes: Array.isArray(data?.codes) ? data.codes : [],
      nextCursor: data?.nextCursor || null,
    };
  },

  async exportStudentCodes(params?: {
    batchId?: string;
    status?: string;
  }): Promise<Array<Record<string, any>>> {
    const sp = new URLSearchParams();
    if (params?.batchId) sp.set('batchId', params.batchId);
    if (params?.status) sp.set('status', params.status);

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new DOMException('Export request timed out', 'AbortError')),
      120_000
    );
    try {
      const res = await fetch(`/api/students/codes/export?${sp.toString()}`, {
        headers: await getAuthHeaders(),
        signal: controller.signal,
      });
      const data = await parseJsonResponse(res).catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'تعذر تصدير الأكواد.');
      }
      return Array.isArray(data?.rows) ? data.rows : [];
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        throw new Error('انتهت مهلة تصدير الأكواد من الخادم. يرجى تحديد دفعة أصغر أو المحاولة مجدداً.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  async generateBulkCodesServer(params: {
    count: number;
    prefix: string;
    academicYear: string;
    batchLabel?: string;
    groupId?: string;
    defaultGovernorate?: string;
    defaultBranch?: string;
    expiresAt?: string;
    notes?: string;
  }): Promise<BulkGenerateCodesResponse> {
    const CHUNK_SIZE = 2000;
    const totalRequested = Math.max(1, Math.floor(Number(params.count || 0)));

    const sendChunk = async (
      chunkCount: number,
      batchId?: string,
      appendToBatch = false
    ): Promise<BulkGenerateCodesResponse> => {
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(new DOMException('Bulk generation chunk timed out', 'AbortError')),
        120_000
      );
      try {
        const res = await fetch('/api/students/codes/bulk-generate', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            ...params,
            count: chunkCount,
            totalExpectedCount: totalRequested,
            ...(batchId ? { batchId, appendToBatch } : {}),
          }),
          signal: controller.signal,
        });
        const data = await parseJsonResponse(res).catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || 'تعذر توليد دفعة الأكواد على الخادم.');
        }
        return data as BulkGenerateCodesResponse;
      } catch (err: any) {
        if (err?.name === 'AbortError' || controller.signal.aborted) {
          throw new Error(
            'انتهت مهلة الاتصال بالخادم أثناء توليد دفعة الأكواد. يرجى تقليل العدد أو المحاولة مجدداً.'
          );
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    };

    if (totalRequested <= CHUNK_SIZE) {
      return sendChunk(totalRequested);
    }

    const firstSize = Math.min(CHUNK_SIZE, totalRequested);
    const firstRes = await sendChunk(firstSize);
    const allCodes = [...(firstRes.codes || [])];
    let remaining = totalRequested - firstSize;

    while (remaining > 0) {
      const nextSize = Math.min(CHUNK_SIZE, remaining);
      const chunkRes = await sendChunk(nextSize, firstRes.batchId, true);
      if (Array.isArray(chunkRes.codes)) {
        allCodes.push(...chunkRes.codes);
      }
      remaining -= nextSize;
    }

    return {
      ...firstRes,
      count: allCodes.length,
      codes: allCodes,
    };
  },

  async updateCodeStatus(code: string, status: 'unused' | 'revoked'): Promise<void> {
    const cleanCode = normalizeStudentCodeInput(code);
    const res = await fetch(`/api/students/codes/${encodeURIComponent(cleanCode)}/status`, {
      method: 'PATCH',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ status }),
    });
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر تحديث حالة الكود.');
    }
  },

  async importStudentRoster(params: {
    source: 'excel' | 'csv' | 'google_sheets';
    fileName?: string;
    sheetId?: string;
    academicYear?: string;
    rows: RosterImportRowInput[];
  }): Promise<RosterImportResponse> {
    const res = await fetch('/api/students/import-roster', {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(params),
    });
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر تنفيذ استيراد جدول الطلاب.');
    }
    return data as RosterImportResponse;
  },

  async getStudentCodes(): Promise<StudentCode[]> {
    const res = await this.getStudentCodesPaginated({ limit: 100 });
    return res.codes;
  },

  async generateBulkCodes(params: {
    count: number;
    prefix: string;
    academicYear: string;
    startingNumber?: number;
    createdBy?: string;
  }): Promise<BulkGenerateCodesResponse> {
    return this.generateBulkCodesServer({
      count: params.count,
      prefix: params.prefix,
      academicYear: params.academicYear,
    });
  },

  async activateCode(
    payloadOrCode: ActivateStudentCodePayload | string,
    _uid?: string,
    _email?: string,
    fullNameLegacy?: string
  ): Promise<void> {
    const body: ActivateStudentCodePayload =
      typeof payloadOrCode === 'string'
        ? {
            code: normalizeStudentCodeInput(payloadOrCode),
            fullName: fullNameLegacy || 'طالب',
            gender: 'male',
            governorate: 'بغداد',
            school: 'غير محدد',
          }
        : {
            ...payloadOrCode,
            code: normalizeStudentCodeInput(payloadOrCode.code),
            phone: payloadOrCode.phone ? normalizeArabicDigits(payloadOrCode.phone) : undefined,
            parentPhone: payloadOrCode.parentPhone
              ? normalizeArabicDigits(payloadOrCode.parentPhone)
              : undefined,
          };

    if (!body.code) throw new Error('يرجى إدخال كود التفعيل');

    const headers = await getAuthHeaders();
    const res = await fetch('/api/auth/activate-code', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'هذا الكود مستخدم أو غير صالح');
    }
  },

  // --- Student Groups ---
  async getGroups(): Promise<StudentGroup[]> {
    const snapshot = await getDocs(collection(db, 'studentGroups'));
    return snapshot.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as StudentGroup))
      .sort((a, b) => toSafeMillis(b.createdAt) - toSafeMillis(a.createdAt));
  },

  async createGroup(
    group: Omit<StudentGroup, 'id' | 'createdAt' | 'updatedAt'>,
    actorUid: string
  ): Promise<string> {
    const docRef = await addDoc(collection(db, 'studentGroups'), {
      ...group,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await this.logAudit(actorUid, 'admin', 'create_group', 'studentGroup', docRef.id);
    return docRef.id;
  },

  // --- Audit & Logs ---
  async logAudit(
    actorUid: string,
    actorRole: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata?: any
  ): Promise<void> {
    try {
      await addDoc(collection(db, 'auditLogs'), {
        actorUid,
        actorRole,
        action,
        targetType,
        targetId,
        metadata: metadata || null,
        createdAt: serverTimestamp(),
      });
    } catch (e) {
      console.error('Failed to write audit log', e);
    }
  },

  async getImportLogs(): Promise<StudentImportLog[]> {
    const q = query(collection(db, 'studentImportLogs'), orderBy('startedAt', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as StudentImportLog));
  },
};
