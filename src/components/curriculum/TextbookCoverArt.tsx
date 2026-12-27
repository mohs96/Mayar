import React from 'react';
import { BookOpen, Calculator, FlaskConical, Languages, Leaf } from 'lucide-react';
import type { DomainProfile } from '../../../shared/curriculumTypes';

interface TextbookCoverArtProps {
  title: string;
  subjectTitle?: string | null;
  editionYear?: number | null;
  coverUrl?: string | null;
  domainProfile?: DomainProfile;
  size?: 'sm' | 'md' | 'lg';
}

const DOMAIN_META: Record<
  DomainProfile,
  {
    bg: string;
    border: string;
    accent: string;
    icon: React.ComponentType<{ className?: string }>;
    symbol: string;
  }
> = {
  stem_math: {
    bg: 'bg-[#3D2E6B]',
    border: 'border-[#5A4891]',
    accent: 'text-[#F0B775]',
    icon: Calculator,
    symbol: '∫ f(x) dx',
  },
  stem_physics_chem: {
    bg: 'bg-[#363264]',
    border: 'border-[#56508F]',
    accent: 'text-[#F0B775]',
    icon: FlaskConical,
    symbol: 'ΔE = hv',
  },
  life_sciences: {
    bg: 'bg-[#2E4F54]',
    border: 'border-[#447177]',
    accent: 'text-[#F0B775]',
    icon: Leaf,
    symbol: 'DNA → RNA',
  },
  languages_humanities: {
    bg: 'bg-[#4E3564]',
    border: 'border-[#72538C]',
    accent: 'text-[#F0B775]',
    icon: Languages,
    symbol: 'أ ب ج',
  },
};

export function TextbookCoverArt({
  title,
  subjectTitle,
  editionYear,
  coverUrl,
  domainProfile = 'stem_math',
  size = 'md',
}: TextbookCoverArtProps) {
  const sizeClasses =
    size === 'sm'
      ? 'h-24 w-[74px] rounded-lg'
      : size === 'lg'
        ? 'h-48 w-36 rounded-2xl'
        : 'h-36 w-[108px] rounded-xl';

  if (coverUrl) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden border border-[#E5E3F0] bg-[#FFFFFF] ${sizeClasses}`}
      >
        <img
          src={coverUrl}
          alt={title}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      </div>
    );
  }

  const meta = DOMAIN_META[domainProfile] || DOMAIN_META.stem_math;
  const Icon = meta.icon || BookOpen;

  return (
    <div
      className={`relative flex shrink-0 flex-col justify-between overflow-hidden border p-3 text-white ${meta.bg} ${meta.border} ${sizeClasses}`}
      aria-hidden="true"
    >
      {/* Subtle architectural book spine sheen */}
      <div className="pointer-events-none absolute inset-y-0 right-0 w-2 bg-white/10" />
      <div className="pointer-events-none absolute -bottom-5 -left-5 h-20 w-20 rounded-full border border-white/15" />

      <div className="flex items-center justify-between gap-1">
        <Icon className={`${size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} ${meta.accent}`} />
        {editionYear ? (
          <span className="font-jakarta text-[10px] font-semibold tracking-wide text-white/80 tabular-nums">
            {editionYear}
          </span>
        ) : null}
      </div>

      <div className="my-auto py-1">
        <p
          className={`font-cairo font-bold leading-snug text-white ${
            size === 'sm'
              ? 'line-clamp-2 text-[10px]'
              : size === 'lg'
                ? 'line-clamp-3 text-sm'
                : 'line-clamp-3 text-xs'
          }`}
        >
          {subjectTitle || title}
        </p>
      </div>

      <div className="flex items-center justify-between border-t border-white/15 pt-1.5">
        <span
          dir="ltr"
          className={`truncate font-jakarta font-medium text-white/75 ${
            size === 'sm' ? 'text-[9px]' : 'text-[10px]'
          }`}
        >
          {meta.symbol}
        </span>
      </div>
    </div>
  );
}
