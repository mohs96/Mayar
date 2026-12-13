import React from 'react';
import { CheckCircle2, FileUp, Loader2, Sparkles, X } from 'lucide-react';
import { cn } from './Button';
import { formatEtaAr, formatFileSizeAr } from '../../services/chunkedUploadService';

export interface UploadProgressCardProps {
  fileName: string;
  uploadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec?: number;
  etaSeconds?: number | null;
  currentChunk?: number;
  totalChunks?: number;
  fileIndex?: number;
  totalFiles?: number;
  stageText: string;
  stageTone?: 'uploading' | 'analyzing' | 'completed';
  onCancel?: () => void;
  className?: string;
}

export function UploadProgressCard({
  fileName,
  uploadedBytes,
  totalBytes,
  percent,
  speedBytesPerSec = 0,
  etaSeconds = null,
  currentChunk,
  totalChunks,
  fileIndex,
  totalFiles,
  stageText,
  stageTone = 'uploading',
  onCancel,
  className,
}: UploadProgressCardProps) {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  const etaText = formatEtaAr(etaSeconds);
  const speedText =
    speedBytesPerSec > 0 ? `${formatFileSizeAr(speedBytesPerSec)}/ث` : '';

  const toneStyles =
    stageTone === 'completed'
      ? {
          container: 'bg-emerald-50/80 border-emerald-200',
          barBg: 'bg-emerald-200/70',
          barFill: 'bg-emerald-600',
          badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
          percentText: 'text-emerald-800',
        }
      : stageTone === 'analyzing'
      ? {
          container: 'bg-indigo-50/80 border-indigo-200',
          barBg: 'bg-indigo-200/70',
          barFill: 'bg-indigo-600',
          badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
          percentText: 'text-indigo-800',
        }
      : {
          container: 'bg-sky-50/80 border-sky-200',
          barBg: 'bg-sky-200/70',
          barFill: 'bg-sky-600',
          badge: 'bg-sky-100 text-sky-800 border-sky-200',
          percentText: 'text-sky-800',
        };

  return (
    <div
      dir="rtl"
      className={cn(
        'rounded-2xl border p-4 space-y-3 transition-colors min-w-0',
        toneStyles.container,
        className
      )}
    >
      <div className="flex items-start justify-between gap-3 min-w-0">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="mt-0.5 p-2 rounded-xl bg-white border border-slate-200/80 shrink-0">
            {stageTone === 'completed' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : stageTone === 'analyzing' ? (
              <Sparkles className="w-4 h-4 text-indigo-600 animate-spin" />
            ) : (
              <FileUp className="w-4 h-4 text-sky-600" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="text-xs font-black text-slate-900 truncate max-w-full">
                {fileName}
              </span>
              {typeof totalFiles === 'number' && totalFiles > 1 && typeof fileIndex === 'number' && (
                <span
                  className={cn(
                    'px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 tabular-nums',
                    toneStyles.badge
                  )}
                >
                  ملف {fileIndex + 1} من {totalFiles}
                </span>
              )}
              {typeof totalChunks === 'number' &&
                totalChunks > 1 &&
                typeof currentChunk === 'number' &&
                currentChunk > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white text-slate-700 border border-slate-200 shrink-0 tabular-nums">
                    الجزء {currentChunk} / {totalChunks}
                  </span>
                )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
              {stageTone !== 'completed' && (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-slate-600" />
              )}
              <span className="truncate">{stageText}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={cn(
              'text-base sm:text-lg font-black tabular-nums',
              toneStyles.percentText
            )}
          >
            {safePercent}%
          </span>
          {onCancel && stageTone !== 'completed' && (
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[36px] min-w-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-xl bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
              title="إلغاء الرفع"
            >
              <X className="w-3.5 h-3.5" />
              <span>إلغاء</span>
            </button>
          )}
        </div>
      </div>

      {/* Progress Track */}
      <div className={cn('h-2.5 w-full rounded-full overflow-hidden', toneStyles.barBg)}>
        <div
          className={cn(
            'h-full rounded-full transition-all duration-200 ease-out',
            toneStyles.barFill
          )}
          style={{ width: `${safePercent}%` }}
        />
      </div>

      {/* Byte telemetry, speed & ETA */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 tabular-nums">
        <span>
          تم نقل{' '}
          <strong className="text-slate-900">{formatFileSizeAr(uploadedBytes)}</strong> من{' '}
          <strong className="text-slate-900">{formatFileSizeAr(totalBytes)}</strong>
        </span>
        <div className="flex flex-wrap items-center gap-3">
          {speedText && (
            <span>
              السرعة: <strong className="text-slate-800">{speedText}</strong>
            </span>
          )}
          {etaText && stageTone === 'uploading' && (
            <span>
              المتبقي: <strong className="text-slate-800">{etaText}</strong>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
