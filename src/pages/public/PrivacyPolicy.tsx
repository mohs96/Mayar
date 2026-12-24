import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Database,
  EyeOff,
  FileCheck2,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { LanguageSwitcher } from '../../components/ui/LanguageSwitcher';
import { useTranslation } from '../../i18n';

interface PolicySection {
  id: string;
  number: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  paragraphs: string[];
  bullets?: string[];
}

const POLICY_SECTIONS_BY_LANG: Record<'ar' | 'en', PolicySection[]> = {
  ar: [
    {
      id: 'scope',
      number: 'أولاً',
      title: 'نطاق الوثيقة والتزام المنصة بالخصوصية',
      icon: ShieldCheck,
      paragraphs: [
        'تُنظّم وثيقة سياسة الخصوصية وحماية البيانات الرسمية آلية جمع وحفظ ومعالجة وتأمين المعلومات الشخصية والأكاديمية في منصة «مِعيار» التعليمية لطلبة السادس الإعدادي العلمي في العراق، بما يشمل حسابات الطلبة وأولياء الأمور والكادر التدريسي والإداري.',
        'تلتزم إدارة المنصة بأعلى المعايير التقنية والتنظيمية لصون سرية بيانات الطلبة وضمان استخدامها حصراً للأغراض التعليمية والأكاديمية المشروعة.',
      ],
    },
    {
      id: 'data-collected',
      number: 'ثانياً',
      title: 'البيانات التي يتم جمعها والغرض المحدد لكل منها',
      icon: Database,
      paragraphs: [
        'تقتصر المنصة على جمع البيانات الضرورية فقط لتقديم الخدمة التعليمية وإدارة أكواد التفعيل ومتابعة الأداء الأكاديمي:',
      ],
      bullets: [
        'بيانات التعريف والتفعيل: الاسم الكامل، كود الاشتراك الخاص بالطالب، المحافظة، اسم المدرسة، الصف والفرع الدراسي، والجنس لتخصيص واجهة المنصة وأسلوبها التفاعلي.',
        'بيانات الحساب والدخول: البريد الإلكتروني ومعرّف الحساب الفريد ومرات تسجيل الدخول لتأمين الجلسات واسترجاع الحساب.',
        'بيانات التواصل الاختيارية: رقم هاتف الطالب أو ولي الأمر عند إدخاله لغرض التوثيق والمتابعة الإدارية والأكاديمية، ويتم إخفاء جزء منه (Masking) في شاشات التحقق غير المسجلة.',
        'السجل التعليمي والتقويمي: إجابات الاختبارات والواجبات، أوراق الحل المرفوعة، سجل الأخطاء والملاحظات الشخصية، ومستوى إتقان المواضيع، ومحفوظات جلسات المعلم الذكي الخاصة بالطالب.',
      ],
    },
    {
      id: 'security-measures',
      number: 'ثالثاً',
      title: 'التدابير الأمنية والتقنية المعتمدة لحماية المنصة',
      icon: Lock,
      paragraphs: [
        'تُطبّق منصة «مِعيار» منظومة أمنية متعددة الطبقات لصد محاولات الاختراق والعبث والوصول غير المصرح به:',
      ],
      bullets: [
        'التشفير والنقل الآمن: تمرّ جميع الاتصالات والبيانات عبر بروتوكول HTTPS المشفّر مع ترويسات حماية متقدمة للمتصفح تمنع حقن الشيفرات واستغلال أنواع الملفات.',
        'المصادقة وصلاحيات الوصول (RBAC): تخضع جميع واجهات البرمجة وقواعد البيانات للتحقق الفوري من رموز الهوية الموثّقة (Firebase ID Tokens) وقواعد أمان صارمة تمنع أي مستخدم من الوصول إلى بيانات طالب آخر أو التعديل على الدرجات والحالات الإدارية.',
        'الحماية من الهجمات والاختراق الآلي: تفعيل محددات المعدل (Rate Limiting) على مسارات التحقق من الأكواد والتفعيل والذكاء الاصطناعي لمنع التخمين الآلي (Brute-Force)، وتطهير كافة المدخلات من محاولات تلويث الكائنات أو الحقن البرمجي.',
        'سجلات المراجعة والإنذار الأمني: توثيق المحاولات المحجوبة والعمليات الحساسة إدارياً مع منع أي تعديل أو حذف لسجلات التدقيق الأمني من الواجهة.',
      ],
    },
    {
      id: 'parent-consent',
      number: 'رابعاً',
      title: 'حماية خصوصية الطالب وضوابط ربط ولي الأمر',
      icon: Users,
      paragraphs: [
        'لا تتيح المنصة لأي حساب ولي أمر الاطلاع على درجات الطالب أو تقاريره الأكاديمية إلا بعد موافقة الطالب الصريحة:',
      ],
      bullets: [
        'يصدر الطالب رمز دعوة مؤقتاً صالحاً لمدة 48 ساعة فقط من صفحة حسابه، ثم يوافق يدوياً على طلب الربط المرتبط بحساب ولي الأمر.',
        'يحتفظ الطالب بالحق الكامل في رفض الطلب أو إلغاء الربط في أي لحظة، ويتوقف وصول ولي الأمر فوراً عند الإلغاء.',
      ],
    },
    {
      id: 'google-integration',
      number: 'خامساً',
      title: 'ضوابط استخدام حساب Google وخدمات Drive و Sheets',
      icon: KeyRound,
      paragraphs: [
        'عند استخدام تسجيل الدخول السريع عبر Google، تحصل المنصة فقط على الاسم والبريد الإلكتروني وصورة الملف الشخصي الموثّقة لتسهيل الدخول وتأمين الحساب.',
        'بالنسبة لربط Google Drive أو Google Sheets في لوحة الإدارة، يقتصر الاستخدام على الكادر الإداري المخوّل فقط وبنطاق الصلاحية المحدد لجلب الجداول الدراسية أو ملفات المناهج المرفوعة من قِبل الإدارة، ولا يتم مشاركة رموز الوصول أو تخزينها لأغراض خارجية.',
      ],
    },
    {
      id: 'no-sharing',
      number: 'سادساً',
      title: 'حظر البيع أو المشاركة التجارية للبيانات',
      icon: EyeOff,
      paragraphs: [
        'تتعهد إدارة منصة «مِعيار» تعهداً قاطعاً بعدم بيع أو تأجير أو مشاركة أي بيانات شخصية أو سجلات دراسية خاصة بالطلبة أو أولياء الأمور مع أي جهات إعلانية أو تجارية خارجية تحت أي ظرف.',
        'تُعالج طلبات المساعد الذكي حصراً لتقديم الشرح التربوي والتغذية الراجعة الأكاديمية ضمن جلسة الطالب الخاصة.',
      ],
    },
    {
      id: 'user-rights',
      number: 'سابعاً',
      title: 'حقوق المستخدم والاحتفاظ بالبيانات وتصحيحها',
      icon: UserCheck,
      paragraphs: [
        'يحق لكل طالب أو مستخدم في المنصة مراجعة بياناته الشخصية وتحديثها من صفحة «حسابي والخصوصية»، كما يحق له طلب تصحيح أي بيانات غير دقيقة أو طلب إيقاف حسابه وحذف بياناته غير المرتبطة بالتزامات توثيقية إدارية عبر التواصل الرسمي مع إدارة المنصة.',
      ],
    },
    {
      id: 'governance',
      number: 'ثامناً',
      title: 'التحديثات الرسمية والمسؤولية',
      icon: FileCheck2,
      paragraphs: [
        'قد تقوم إدارة منصة «مِعيار» بتحديث بنود هذه الوثيقة دورياً لمواكبة التحسينات الأمنية والتنظيمية، مع نشر النسخة المعتمدة في هذه الصفحة بشكل دائم وشفاف للجميع.',
      ],
    },
  ],
  en: [
    {
      id: 'scope',
      number: 'Section 1',
      title: 'Scope & Commitment to Privacy',
      icon: ShieldCheck,
      paragraphs: [
        'This Privacy & Data Protection Policy governs how Miyar collects, stores, processes, and safeguards personal and academic information for Iraqi 6th Preparatory Scientific students, parents, teachers, and administrators.',
        'Miyar is committed to high technical and organizational standards to preserve student confidentiality and restrict all data use strictly to legitimate educational purposes.',
      ],
    },
    {
      id: 'data-collected',
      number: 'Section 2',
      title: 'Data We Collect & Purpose',
      icon: Database,
      paragraphs: [
        'We only collect the minimum data required to deliver instruction, manage activation codes, and track academic progress:',
      ],
      bullets: [
        'Identity & activation details: full name, student activation code, governorate, school, grade/branch, and profile preference used to personalize the interface and tone.',
        'Account & authentication records: email address, unique user identifier, and sign-in timestamps to secure sessions and enable recovery.',
        'Optional contact details: student or parent phone number entered for administrative follow-up, masked on unauthenticated verification screens.',
        'Learning & assessment records: exam and assignment answers, uploaded solution papers, mistake log, personal notes, topic mastery metrics, and private AI Tutor session history.',
      ],
    },
    {
      id: 'security-measures',
      number: 'Section 3',
      title: 'Technical & Security Safeguards',
      icon: Lock,
      paragraphs: [
        'Miyar enforces layered security controls to defend against unauthorized access, tampering, and automated abuse:',
      ],
      bullets: [
        'Encrypted transport: all traffic is served over HTTPS with strict browser security headers against code injection and MIME sniffing.',
        'Authentication & RBAC: every API endpoint and database rule verifies Firebase ID Tokens in real time and prevents any user from reading another student’s records or modifying grades and roles.',
        'Abuse & brute-force protection: rate limiting guards code verification, activation, and AI endpoints alongside strict input sanitization.',
        'Audit logging: blocked attempts and sensitive administrative actions are logged with append-only protection from client interfaces.',
      ],
    },
    {
      id: 'parent-consent',
      number: 'Section 4',
      title: 'Student Privacy & Parent-Link Controls',
      icon: Users,
      paragraphs: [
        'No parent account can view a student’s grades or academic reports without explicit student consent:',
      ],
      bullets: [
        'The student generates a temporary 48-hour invite code inside their profile and manually approves the parent’s link request.',
        'Students may decline requests or revoke access at any time, immediately terminating parent visibility.',
      ],
    },
    {
      id: 'google-integration',
      number: 'Section 5',
      title: 'Google Sign-In, Drive & Sheets Use',
      icon: KeyRound,
      paragraphs: [
        'When signing in with Google, Miyar only accesses your verified name, email address, and profile photo to simplify and secure authentication.',
        'Google Drive and Google Sheets integrations inside the Admin Console are restricted exclusively to authorized staff to import rosters or curriculum files, and access tokens are never shared for external purposes.',
      ],
    },
    {
      id: 'no-sharing',
      number: 'Section 6',
      title: 'No Commercial Sale or Sharing',
      icon: EyeOff,
      paragraphs: [
        'Miyar strictly pledges never to sell, rent, or share student or parent personal data or learning records with external advertisers or commercial third parties under any circumstances.',
        'AI Tutor requests are processed solely to provide pedagogical explanations and feedback inside the student’s private session.',
      ],
    },
    {
      id: 'user-rights',
      number: 'Section 7',
      title: 'User Rights, Retention & Corrections',
      icon: UserCheck,
      paragraphs: [
        'Students may review and update their profile details at any time in My Profile, and may request corrections or account deactivation/deletion (subject to required administrative records) through official platform support.',
      ],
    },
    {
      id: 'governance',
      number: 'Section 8',
      title: 'Policy Updates & Governance',
      icon: FileCheck2,
      paragraphs: [
        'Miyar may update this policy periodically to reflect security or regulatory improvements. The latest approved version is always published transparently on this page.',
      ],
    },
  ],
};

export function PrivacyPolicy() {
  const { t, language } = useTranslation();
  const sections = POLICY_SECTIONS_BY_LANG[language];

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#0B1120] font-tajawal selection:bg-[#C59B3B]/25">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-[#FAF9F6]/92 backdrop-blur-md border-b border-stone-200/90 pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 sm:h-18 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 shrink-0 min-h-[44px]">
            <div className="w-9 h-9 rounded-lg bg-[#0B1120] border border-[#C59B3B]/50 flex items-center justify-center text-[#E8C872] font-cairo font-black text-base">
              {t('common.brandMonogram')}
            </div>
            <span className="text-lg font-black font-cairo text-[#0B1120] whitespace-nowrap">
              {t('common.brandName')}
            </span>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <LanguageSwitcher />
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 text-xs sm:text-sm font-bold text-stone-700 hover:text-[#0B1120] transition-colors whitespace-nowrap"
            >
              <ArrowRight className="w-4 h-4 ltr:rotate-180" />
              {t('privacy.backHome')}
            </Link>
            <Link to="/login">
              <Button className="min-h-[44px] h-11 bg-[#0B1120] hover:bg-slate-800 text-[#FAF9F6] rounded-lg px-4 text-xs sm:text-sm font-bold whitespace-nowrap">
                {t('privacy.loginBtn')}
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Document Hero */}
      <section className="border-b border-stone-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#8E6B1E]">
            <ShieldCheck className="w-4 h-4" />
            <span>{t('privacy.badge')}</span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-black font-cairo text-[#0B1120] leading-snug">
            {t('privacy.title')}
          </h1>
          <p className="text-sm sm:text-base text-stone-600 max-w-3xl leading-relaxed">
            {t('privacy.subtitle')}
          </p>
          <div className="pt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-stone-500 border-t border-stone-100">
            <span>{t('privacy.lastUpdated')}</span>
            <span>{t('privacy.scopeBadge')}</span>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-6">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <article
              key={section.id}
              id={section.id}
              className="bg-white rounded-2xl border border-stone-200/90 p-5 sm:p-8 shadow-2xs space-y-4 scroll-mt-24"
            >
              <div className="flex items-start sm:items-center gap-3.5 border-b border-stone-100 pb-4">
                <div className="w-10 h-10 rounded-xl bg-[#0B1120] text-[#E8C872] flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] font-bold text-[#8E6B1E]">{section.number}</div>
                  <h2 className="text-lg sm:text-xl font-black font-cairo text-[#0B1120]">
                    {section.title}
                  </h2>
                </div>
              </div>

              <div className="space-y-3 text-sm sm:text-[15px] text-stone-700 leading-relaxed">
                {section.paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>

              {section.bullets && section.bullets.length > 0 && (
                <ul className="space-y-2.5 pt-1">
                  {section.bullets.map((bullet, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 text-sm sm:text-[15px] text-stone-700 leading-relaxed bg-[#FAF9F6] border border-stone-200/70 rounded-xl p-3.5"
                    >
                      <span className="w-2 h-2 rounded-full bg-[#C59B3B] shrink-0 mt-2" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          );
        })}

        {/* Bottom CTA */}
        <div className="bg-[#0B1120] text-[#FAF9F6] rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-base sm:text-lg font-black font-cairo text-[#E8C872]">
              {t('privacy.ctaTitle')}
            </div>
            <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">
              {t('privacy.ctaDesc')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link to="/activate">
              <Button className="min-h-[44px] bg-[#E8C872] hover:bg-[#d9b65c] text-[#0B1120] font-black text-xs sm:text-sm px-5">
                {t('privacy.ctaActivate')}
              </Button>
            </Link>
            <Link to="/">
              <Button
                variant="outline"
                className="min-h-[44px] border-slate-700 bg-transparent text-[#FAF9F6] hover:bg-slate-800 text-xs sm:text-sm px-5"
              >
                {t('privacy.ctaHome')}
              </Button>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
