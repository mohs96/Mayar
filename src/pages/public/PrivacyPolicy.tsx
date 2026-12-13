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

interface PolicySection {
  id: string;
  number: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  paragraphs: string[];
  bullets?: string[];
}

const POLICY_SECTIONS: PolicySection[] = [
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
];

export function PrivacyPolicy() {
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
              م
            </div>
            <span className="text-lg font-black font-cairo text-[#0B1120] whitespace-nowrap">
              مِعيار
            </span>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 text-xs sm:text-sm font-bold text-stone-700 hover:text-[#0B1120] transition-colors whitespace-nowrap"
            >
              <ArrowRight className="w-4 h-4" />
              العودة للرئيسية
            </Link>
            <Link to="/login">
              <Button className="min-h-[44px] h-11 bg-[#0B1120] hover:bg-slate-800 text-[#FAF9F6] rounded-lg px-4 text-xs sm:text-sm font-bold whitespace-nowrap">
                تسجيل الدخول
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
            <span>وثيقة رسمية معتمدة — منصة مِعيار التعليمية</span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-black font-cairo text-[#0B1120] leading-snug">
            سياسة الخصوصية وحماية البيانات وأمن المعلومات
          </h1>
          <p className="text-sm sm:text-base text-stone-600 max-w-3xl leading-relaxed">
            توضح هذه الوثيقة الضوابط القانونية والتقنية التي تلتزم بها منصة «مِعيار» لحماية بيانات الطلبة وأولياء الأمور والكادر التدريسي وتأمين المنصة ضد أي وصول غير مصرح به أو تسريب أو عبث.
          </p>
          <div className="pt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-stone-500 border-t border-stone-100">
            <span>آخر تحديث معتمد: ديسمبر 2026</span>
            <span>النطاق: منصة مِعيار لطلبة السادس الإعدادي العلمي</span>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-6">
        {POLICY_SECTIONS.map((section) => {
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
              استفسارات الخصوصية ومراجعة البيانات
            </div>
            <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">
              يمكن للطلبة مراجعة إعدادات الخصوصية وربط ولي الأمر مباشرة من صفحة «حسابي والخصوصية» بعد تسجيل الدخول.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link to="/activate">
              <Button className="min-h-[44px] bg-[#E8C872] hover:bg-[#d9b65c] text-[#0B1120] font-black text-xs sm:text-sm px-5">
                تفعيل كود الطالب
              </Button>
            </Link>
            <Link to="/">
              <Button
                variant="outline"
                className="min-h-[44px] border-slate-700 bg-transparent text-[#FAF9F6] hover:bg-slate-800 text-xs sm:text-sm px-5"
              >
                الصفحة الرئيسية
              </Button>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
