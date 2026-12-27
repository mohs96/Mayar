import React, { useEffect } from 'react';
import { MiyarStudioShell } from './MiyarStudioShell';

export interface MiyarStudioDrawerProps {
  open: boolean;
  onClose: () => void;
  textbookId: string;
  unitId?: string | null;
  exerciseId?: string | null;
  initialQuestion?: string;
  currentStep?: string;
  headerSubtitle?: string;
}

export function MiyarStudioDrawer({
  open,
  onClose,
  textbookId,
  unitId,
  exerciseId,
  initialQuestion,
  currentStep,
  headerSubtitle,
}: MiyarStudioDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1D1536]/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="استوديو مِعيار التفاعلي"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-[540px] flex-col overflow-hidden border-r border-[#E5E3F0] bg-[#FFFFFF] shadow-[0_12px_48px_-8px_rgba(35,27,66,0.28)]"
        onClick={(e) => e.stopPropagation()}
      >
        <MiyarStudioShell
          mode="drawer"
          textbookId={textbookId}
          unitId={unitId}
          exerciseId={exerciseId}
          initialQuestion={initialQuestion}
          currentStep={currentStep}
          headerSubtitle={headerSubtitle}
          onClose={onClose}
        />
      </div>
    </div>
  );
}
