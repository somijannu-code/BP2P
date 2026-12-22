'use client';

import React, { useId } from 'react';

interface BankscartLogoProps {
  variant?: 'full' | 'mark' | 'text';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  showTagline?: boolean;
  tone?: 'auto' | 'light' | 'dark';
}

// Approved Option A — "Open Ledger" geometric split-bar mark echoing 1-to-1 escrow.
// Replaces the legacy raster BanksCart.com coin graphic across portals without removing PNG assets.
export function BankscartLogo({
  variant = 'full',
  size = 'md',
  className = '',
  showTagline = false,
  tone = 'auto',
}: BankscartLogoProps) {
  const iconSizeMap = { sm: 24, md: 28, lg: 36, xl: 44 };
  const textSizeMap = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-2xl',
    xl: 'text-3xl',
  };
  const iconSize = iconSizeMap[size];
  const textClass =
    tone === 'dark'
      ? 'text-white'
      : tone === 'light'
      ? 'text-[#0A2239]'
      : 'text-[#0A2239] dark:text-white';
  const uid = useId().replace(/:/g, '');
  const gradId = `bkc-mark-grad-${tone}-${uid}`;
  const gradStart = tone === 'dark' ? '#174463' : '#0D5E82';
  const gradEnd = tone === 'dark' ? '#0F6270' : '#0A7380';

  const markSvg = (
    <svg
      width={iconSize}
      height={iconSize}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={gradStart} />
          <stop offset="100%" stopColor={gradEnd} />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${gradId})`} />
      <rect x="8" y="8" width="6.5" height="16" rx="2" fill="#FFFFFF" />
      <rect x="17.5" y="8" width="6.5" height="9.5" rx="2" fill="#99DCE6" />
      <rect x="17.5" y="19.5" width="6.5" height="4.5" rx="2" fill="#FFFFFF" />
    </svg>
  );

  if (variant === 'mark') {
    return (
      <span className={`inline-flex items-center justify-center select-none ${className}`} aria-label="Bankscart">
        {markSvg}
      </span>
    );
  }

  if (variant === 'text') {
    return (
      <span className={`inline-flex flex-col select-none ${className}`}>
        <span className={`font-bold tracking-tight leading-none ${textSizeMap[size]} ${textClass}`}>
          Bankscart
        </span>
        {showTagline && (
          <span className="text-xs font-medium text-[#52637A] dark:text-slate-400 tracking-normal mt-0.5">
            P2P Lending · Model A
          </span>
        )}
      </span>
    );
  }

  return (
    <span className={`inline-flex flex-col select-none ${className}`}>
      <span className="inline-flex items-center gap-2">
        {markSvg}
        <span className={`font-bold tracking-[-0.03em] leading-none ${textSizeMap[size]} ${textClass}`}>
          Bankscart
        </span>
      </span>
      {showTagline && (
        <span className="text-xs font-medium text-[#52637A] dark:text-slate-400 tracking-normal mt-1">
          P2P Lending · Model A
        </span>
      )}
    </span>
  );
}
