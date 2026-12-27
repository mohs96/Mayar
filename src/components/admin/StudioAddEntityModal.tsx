import React, { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { DomainProfile } from '../../../shared/curriculumTypes';
import {
  createAcademicGrade,
  createAcademicStage,
  createAcademicSubject,
  createAcademicTextbook,
} from '../../services/curriculumStudioService';

export type AddEntityKind = 'stage' | 'grade' | 'subject' | 'textbook';

interface StudioAddEntityModalProps {
  kind: AddEntityKind;
  stageId?: string;
  gradeId?: string;
  gradeName?: string;
  subjectId?: string;
  onClose: () => void;
  onCreated: (kind: AddEntityKind, created: any) => void;
}

function slugifyAscii(val: string, prefix: string): string {
  const cleaned = val
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned.length >= 2 ? cleaned : `${prefix}-${Date.now().toString(36)}`;
}

const MODAL_TITLES: Record<AddEntityKind, string> = {
  stage: 'إضافة مرحلة دراسية جديدة',
  grade: 'إضافة صف دراسي جديد',
  subject: 'إضافة مادة دراسية جديدة',
  textbook: 'إضافة كتاب منهجي جديد',
};

export function StudioAddEntityModal({
  kind,
  stageId,
  gradeId,
  gradeName,
  subjectId,
  onClose,
  onCreated,
}: StudioAddEntityModalProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [branch, setBranch] = useState('علمي');
  const [domainProfile, setDomainProfile] = useState<DomainProfile>('stem_math');
  const [editionYear, setEditionYear] = useState('2025');
  const [editionLabel, setEditionLabel] = useState('');
  const [pageCount, setPageCount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('يرجى إدخال الاسم.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let created: any;
      if (kind === 'stage') {
        created = await createAcademicStage({
          name: name.trim(),
          slug: slug.trim() || slugifyAscii(name, 'stage'),
        });
      } else if (kind === 'grade') {
        if (!stageId) throw new Error('يرجى اختيار المرحلة أولاً.');
        created = await createAcademicGrade({
          stage_id: stageId,
          name: name.trim(),
          slug: slug.trim() || slugifyAscii(name, 'grade'),
          branch: branch.trim() || undefined,
        });
      } else if (kind === 'subject') {
        created = await createAcademicSubject({
          stage_id: stageId || null,
          grade_id: gradeId || null,
          title: name.trim(),
          slug: slug.trim() || slugifyAscii(name, 'subject'),
          grade_level: gradeName || 'عام',
          branch: branch.trim() || 'علمي',
          domain_profile: domainProfile,
        });
      } else {
        if (!subjectId) throw new Error('يرجى اختيار المادة أولاً.');
        created = await createAcademicTextbook({
          subject_id: subjectId,
          grade_id: gradeId || null,
          title: name.trim(),
          edition_year: editionYear ? Number(editionYear) : undefined,
          edition_label: editionLabel.trim() || undefined,
          page_count: pageCount ? Number(pageCount) : undefined,
        });
      }
      onCreated(kind, created);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'تعذر حفظ السجل الجديد.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B30]/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="font-cairo text-lg font-bold text-[#231B42]">{MODAL_TITLES[kind]}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E3F0] text-[#5E5875] hover:bg-[#F8F7FC]"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#4A4561]">
              {kind === 'textbook' ? 'عنوان الكتاب' : kind === 'subject' ? 'اسم المادة' : 'الاسم'}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                kind === 'stage'
                  ? 'مثال: الإعدادية'
                  : kind === 'grade'
                    ? 'مثال: السادس العلمي'
                    : kind === 'subject'
                      ? 'مثال: الرياضيات'
                      : 'مثال: رياضيات السادس العلمي'
              }
              className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3.5 py-2.5 text-sm text-[#1F1B30] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
              autoFocus
            />
          </div>

          {kind !== 'textbook' ? (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4A4561]">
                المعرّف المختصر (اختياري، أحرف إنكليزية)
              </label>
              <input
                type="text"
                dir="ltr"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="e.g. iraqi-6th-math"
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3.5 py-2 text-sm text-[#1F1B30] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>
          ) : null}

          {kind === 'grade' || kind === 'subject' ? (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4A4561]">الفرع</label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3.5 py-2 text-sm text-[#1F1B30] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>
          ) : null}

          {kind === 'subject' ? (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4A4561]">
                نمط التحقق العلمي للمادة
              </label>
              <select
                value={domainProfile}
                onChange={(e) => setDomainProfile(e.target.value as DomainProfile)}
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3.5 py-2.5 text-sm text-[#1F1B30] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
              >
                <option value="stem_math">رياضيات (تحقق رمزي CAS إلزامي)</option>
                <option value="stem_physics_chem">فيزياء وكيمياء (CAS للمعادلات)</option>
                <option value="life_sciences">أحياء وعلوم حياة (مراجعة نصية)</option>
                <option value="languages_humanities">لغات وإنسانيات (مراجعة نصية)</option>
              </select>
            </div>
          ) : null}

          {kind === 'textbook' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#4A4561]">سنة الطبعة</label>
                <input
                  type="number"
                  value={editionYear}
                  onChange={(e) => setEditionYear(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3.5 py-2 text-sm tabular-nums focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#4A4561]">عدد الصفحات</label>
                <input
                  type="number"
                  value={pageCount}
                  onChange={(e) => setPageCount(e.target.value)}
                  placeholder="مثال: 240"
                  className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3.5 py-2 text-sm tabular-nums focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-[#4A4561]">
                  وصف الطبعة (اختياري)
                </label>
                <input
                  type="text"
                  value={editionLabel}
                  onChange={(e) => setEditionLabel(e.target.value)}
                  placeholder="مثال: الطبعة المنقحة - الجزء الأول"
                  className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3.5 py-2 text-sm focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="rounded-xl border border-[#E8C5BF] bg-[#FDF2F0] px-3 py-2 text-xs font-medium text-[#9A3C2E]">
              {error}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#E5E3F0] px-4 py-2 text-xs font-semibold text-[#5E5875] hover:bg-[#F8F7FC]"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#4D3C82] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3E306B] disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>حفظ وإضافة</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
