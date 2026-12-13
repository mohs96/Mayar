import React, { useEffect, useState } from 'react';
import {
  Country,
  EducationSystem,
  EducationalStage,
  GradeLevel,
  AcademicBranch,
  Subject,
} from '../../types';
import { hierarchyService } from '../../services/hierarchyService';
import { EducationalContextPayload } from '../../services/aiTutorService';
import { BookOpen, Layers, Globe, GraduationCap } from 'lucide-react';

interface CurriculumContextSelectorProps {
  value: EducationalContextPayload;
  onChange: (ctx: EducationalContextPayload) => void;
  catalog?: {
    textbooks: any[];
    chapters: any[];
    lessons: any[];
  };
  compact?: boolean;
}

export function CurriculumContextSelector({
  value,
  onChange,
  catalog,
  compact = false,
}: CurriculumContextSelectorProps) {
  const [countries, setCountries] = useState<Country[]>([]);
  const [systems, setSystems] = useState<EducationSystem[]>([]);
  const [stages, setStages] = useState<EducationalStage[]>([]);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [branches, setBranches] = useState<AcademicBranch[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  // Load Countries & Branches once
  useEffect(() => {
    let active = true;
    (async () => {
      const [cList, bList] = await Promise.all([
        hierarchyService.getCountries(),
        hierarchyService.getBranches(value.countryId || 'iq'),
      ]);
      if (!active) return;
      setCountries(cList);
      setBranches(bList);

      // Default Iraq selection if empty
      if (!value.countryId && cList.length > 0) {
        const defCountry = cList.find((c) => c.id === 'iq') || cList[0];
        onChange({
          ...value,
          countryId: defCountry.id,
          countryName: defCountry.nameAr,
        });
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Load Systems when countryId changes
  useEffect(() => {
    const cid = value.countryId || 'iq';
    let active = true;
    (async () => {
      const sList = await hierarchyService.getEducationSystems(cid);
      if (!active) return;
      setSystems(sList);
      if (!value.systemId && sList.length > 0) {
        const defSys = sList.find((s) => s.isDefault) || sList[0];
        onChange({
          ...value,
          systemId: defSys.id,
          systemName: defSys.nameAr,
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [value.countryId]);

  // Load Stages when systemId changes
  useEffect(() => {
    const cid = value.countryId || 'iq';
    const sid = value.systemId || 'iq-public';
    let active = true;
    (async () => {
      const stList = await hierarchyService.getStages(cid, sid);
      if (!active) return;
      setStages(stList);
      if (!value.stageId && stList.length > 0) {
        const defSt = stList.find((s) => s.code === 'preparatory') || stList[0];
        onChange({
          ...value,
          stageId: defSt.id,
          stageName: defSt.nameAr,
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [value.countryId, value.systemId]);

  // Load Grades when stageId changes
  useEffect(() => {
    const cid = value.countryId || 'iq';
    const stId = value.stageId;
    let active = true;
    (async () => {
      const gList = await hierarchyService.getGrades(stId, cid);
      if (!active) return;
      setGrades(gList);
      if (gList.length > 0 && (!value.gradeId || !gList.some((g) => g.id === value.gradeId))) {
        const defGr = gList.find((g) => g.levelNumber === 12) || gList[gList.length - 1];
        onChange({
          ...value,
          gradeId: defGr.id,
          gradeName: defGr.nameAr,
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [value.countryId, value.stageId]);

  // Load Subjects when gradeId or branchId changes
  useEffect(() => {
    const cid = value.countryId || 'iq';
    let active = true;
    (async () => {
      const subList = await hierarchyService.getSubjects({
        countryId: cid,
        gradeId: value.gradeId,
        branchId: value.branchId,
      });
      if (!active) return;
      // Add standard Iraqi literary/general subjects dynamically if missing in fallback so literary & middle school work seamlessly
      const enriched: Subject[] = [...subList];
      const ensureSubject = (id: string, nameAr: string, code: string) => {
        if (!enriched.some((s) => s.id === id)) {
          enriched.push({
            id,
            gradeId: value.gradeId || 'iq-grade-12',
            stageId: value.stageId || 'iq-stage-preparatory',
            countryId: cid,
            nameAr,
            nameEn: code,
            code,
            colorHex: '#334155',
            iconName: 'BookOpen',
            description: `${nameAr} - المنهج العراقي`,
            isMinisterialSubject: true,
            maxScore: 100,
            passingScore: 50,
            order: enriched.length + 1,
            isActive: true,
            createdAt: '',
            updatedAt: '',
          });
        }
      };

      if (value.branchId === 'iq-branch-literary') {
        ensureSubject('iq-lit-arabic', 'اللغة العربية والأدب', 'ARAB');
        ensureSubject('iq-lit-history', 'التاريخ الحديث والمعاصر', 'HIST');
        ensureSubject('iq-lit-geography', 'الجغرافية البشرية', 'GEOG');
        ensureSubject('iq-lit-economics', 'الاقتصاد', 'ECON');
        ensureSubject('iq-lit-math', 'الرياضيات الأدبية', 'MATH');
      } else {
        ensureSubject('iq-sci-bio', 'الأحياء', 'BIO');
        ensureSubject('iq-sci-arabic', 'اللغة العربية والقواعد', 'ARAB');
        ensureSubject('iq-sci-english', 'اللغة الإنجليزية', 'ENG');
      }

      setSubjects(enriched);
      if (enriched.length > 0 && (!value.subjectId || !enriched.some((s) => s.id === value.subjectId))) {
        onChange({
          ...value,
          subjectId: enriched[0].id,
          subjectName: enriched[0].nameAr,
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [value.countryId, value.gradeId, value.branchId]);

  const chapters = catalog?.chapters || [];
  const lessons = (catalog?.lessons || []).filter(
    (l: any) => !value.chapterId || l.chapterId === value.chapterId
  );
  const textbooks = catalog?.textbooks || [];

  const selectClass =
    'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500';

  return (
    <div className="space-y-2.5 text-right">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5 font-cairo">
          <GraduationCap className="w-4 h-4 text-primary-600" />
          السياق التعليمي المنهجي
        </span>
        <span className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
          <Globe className="w-3 h-3" />
          {value.countryName || 'العراق'}
        </span>
      </div>

      <div className={compact ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-2 gap-2'}>
        {/* Country */}
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">الدولة</label>
          <select
            aria-label="الدولة"
            className={selectClass}
            value={value.countryId || 'iq'}
            onChange={(e) => {
              const found = countries.find((c) => c.id === e.target.value);
              onChange({
                ...value,
                countryId: e.target.value,
                countryName: found?.nameAr || e.target.value,
                systemId: undefined,
                stageId: undefined,
                gradeId: undefined,
              });
            }}
          >
            {countries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.flagEmoji} {c.nameAr}
              </option>
            ))}
          </select>
        </div>

        {/* Education System */}
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">النظام التعليمي</label>
          <select
            aria-label="النظام التعليمي"
            className={selectClass}
            value={value.systemId || ''}
            onChange={(e) => {
              const found = systems.find((s) => s.id === e.target.value);
              onChange({
                ...value,
                systemId: e.target.value,
                systemName: found?.nameAr || '',
                stageId: undefined,
              });
            }}
          >
            {systems.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nameAr}
              </option>
            ))}
          </select>
        </div>

        {/* Stage */}
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">المرحلة</label>
          <select
            aria-label="المرحلة"
            className={selectClass}
            value={value.stageId || ''}
            onChange={(e) => {
              const found = stages.find((s) => s.id === e.target.value);
              onChange({
                ...value,
                stageId: e.target.value,
                stageName: found?.nameAr || '',
                gradeId: undefined,
              });
            }}
          >
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nameAr}
              </option>
            ))}
          </select>
        </div>

        {/* Grade */}
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">الصف</label>
          <select
            aria-label="الصف"
            className={selectClass}
            value={value.gradeId || ''}
            onChange={(e) => {
              const found = grades.find((g) => g.id === e.target.value);
              onChange({
                ...value,
                gradeId: e.target.value,
                gradeName: found?.nameAr || '',
              });
            }}
          >
            {grades.map((g) => (
              <option key={g.id} value={g.id}>
                {g.nameAr}
              </option>
            ))}
          </select>
        </div>

        {/* Branch (for Preparatory or whenever branches apply) */}
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">الفرع</label>
          <select
            aria-label="الفرع"
            className={selectClass}
            value={value.branchId || 'iq-branch-scientific'}
            onChange={(e) => {
              const found = branches.find((b) => b.id === e.target.value);
              onChange({
                ...value,
                branchId: e.target.value,
                branchName: found?.nameAr || '',
                subjectId: undefined,
              });
            }}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nameAr}
              </option>
            ))}
          </select>
        </div>

        {/* Subject */}
        <div>
          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">المادة</label>
          <select
            aria-label="المادة"
            className={selectClass}
            value={value.subjectId || ''}
            onChange={(e) => {
              const found = subjects.find((s) => s.id === e.target.value);
              onChange({
                ...value,
                subjectId: e.target.value,
                subjectName: found?.nameAr || '',
              });
            }}
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nameAr}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Chapter / Lesson / Textbook Linking */}
      <div className="pt-1.5 border-t border-slate-100 space-y-2">
        {chapters.length > 0 && (
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-0.5 flex items-center gap-1">
              <Layers className="w-3 h-3" /> الفصل والدرس المرتبط
            </label>
            <div className="grid grid-cols-1 gap-1.5">
              <select
                aria-label="الفصل"
                className={selectClass}
                value={value.chapterId || ''}
                onChange={(e) => {
                  const found = chapters.find((c: any) => c.id === e.target.value);
                  onChange({
                    ...value,
                    chapterId: e.target.value || undefined,
                    chapterTitle: found?.title || undefined,
                    lessonId: undefined,
                    lessonTitle: undefined,
                  });
                }}
              >
                <option value="">كل الفصول (استعلام عام للمادة)</option>
                {chapters.map((ch: any) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </select>

              {lessons.length > 0 && (
                <select
                  aria-label="الدرس"
                  className={selectClass}
                  value={value.lessonId || ''}
                  onChange={(e) => {
                    const found = lessons.find((l: any) => l.id === e.target.value);
                    onChange({
                      ...value,
                      lessonId: e.target.value || undefined,
                      lessonTitle: found?.title || undefined,
                      pageNumber: found?.textbookPageStart || value.pageNumber,
                    });
                  }}
                >
                  <option value="">اختر الدرس (اختياري)</option>
                  {lessons.map((l: any) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        )}

        {textbooks.length > 0 && (
          <div className="grid grid-cols-3 gap-1.5 items-end">
            <div className="col-span-2">
              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5 flex items-center gap-1">
                <BookOpen className="w-3 h-3" /> الكتاب الرقمي
              </label>
              <select
                aria-label="الكتاب الرقمي"
                className={selectClass}
                value={value.textbookId || ''}
                onChange={(e) => {
                  const found = textbooks.find((t: any) => t.id === e.target.value);
                  onChange({
                    ...value,
                    textbookId: e.target.value || undefined,
                    textbookTitle: found?.title || undefined,
                  });
                }}
              >
                <option value="">تلقائي من المنهج</option>
                {textbooks.map((t: any) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">صفحة</label>
              <input
                type="number"
                min={1}
                placeholder="مثال: 12"
                className={`${selectClass} tabular-nums`}
                value={value.pageNumber || ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    pageNumber: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
