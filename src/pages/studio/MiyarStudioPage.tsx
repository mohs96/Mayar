import React from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { MiyarStudioShell } from '../../components/studio/MiyarStudioShell';

export function MiyarStudioPage() {
  const { textbookId } = useParams<{ textbookId: string }>();
  const [searchParams] = useSearchParams();

  const unitId = searchParams.get('unitId');
  const exerciseId = searchParams.get('exerciseId');
  const initialQuestion = searchParams.get('question') || '';

  if (!textbookId) {
    return (
      <div dir="rtl" className="flex min-h-screen flex-col items-center justify-center bg-[#F8F7FC] p-6 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#FDF2F0] text-[#9A3C2E]">
          <AlertCircle className="h-5 w-5" />
        </div>
        <h1 className="font-cairo text-lg font-bold text-[#231B42]">معرّف الكتاب غير متوفر</h1>
        <p className="mt-1 text-sm text-[#5E5875]">اختر كتاباً من المكتبة لفتح استوديو مِعيار.</p>
        <Link
          to="/library"
          className="mt-4 rounded-xl bg-[#4D3C82] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3E306B]"
        >
          العودة للمكتبة
        </Link>
      </div>
    );
  }

  return (
    <main className="h-screen w-screen overflow-hidden bg-[#F8F7FC]">
      <MiyarStudioShell
        mode="full"
        textbookId={textbookId}
        unitId={unitId}
        exerciseId={exerciseId}
        initialQuestion={initialQuestion}
      />
    </main>
  );
}
