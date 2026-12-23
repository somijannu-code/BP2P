'use client';

import React from 'react';

interface BankscartLogoProps {
  variant?: 'full' | 'mark' | 'text';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  showTagline?: boolean;
  tone?: 'auto' | 'light' | 'dark';
}

// BanksCart.com logo (from docs/design/archive/old-brand/bankscart-logo.png).
// Full banner lives at /brand/bankscart-logo.png (842x162); right-side coins emblem at /brand/bankscart-mark.png.
export function BankscartLogo({
  variant = 'full',
  size = 'md',
  className = '',
  showTagline = false,
  tone = 'auto',
}: BankscartLogoProps) {
  const fullHeightMap = { sm: 24, md: 30, lg: 38, xl: 48 };
  const markSizeMap = { sm: 24, md: 30, lg: 38, xl: 46 };
  const textSizeMap = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-2xl',
    xl: 'text-3xl',
  };
  const textClass =
    tone === 'dark'
      ? 'text-white'
      : tone === 'light'
      ? 'text-[#0A2239]'
      : 'text-[#0A2239] dark:text-white';
  // Give the dark-lettered PNG a clean white backing when placed on dark surfaces.
  const surfacePill =
    tone === 'dark'
      ? 'rounded-lg bg-white px-2 py-1'
      : tone === 'light'
      ? ''
      : 'dark:rounded-lg dark:bg-white dark:px-2 dark:py-1';

  if (variant === 'mark') {
    const px = markSizeMap[size];
    return (
      <span className={`inline-flex items-center justify-center shrink-0 select-none ${className}`} aria-label="BanksCart">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/bankscart-mark.png?v=4"
          alt="BanksCart"
          width={px}
          height={px}
          className="object-contain shrink-0 rounded-md"
          style={{ width: px, height: px }}
        />
      </span>
    );
  }

  if (variant === 'text') {
    return (
      <span className={`inline-flex flex-col select-none ${className}`}>
        <span className={`font-bold tracking-tight leading-none ${textSizeMap[size]} ${textClass}`}>
          BanksCart
        </span>
        {showTagline && (
          <span className="text-xs font-medium text-[#52637A] dark:text-slate-400 tracking-normal mt-0.5">
            P2P Lending · Model A
          </span>
        )}
      </span>
    );
  }

  const h = fullHeightMap[size];
  const w = Math.round((h * 842) / 162);

  return (
    <span className={`inline-flex flex-col select-none shrink-0 ${className}`}>
      <span className={`inline-flex items-center ${surfacePill}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/bankscart-logo.png?v=4"
          alt="BanksCart.com"
          width={w}
          height={h}
          className="object-contain shrink-0 w-auto"
          style={{ height: h }}
        />
      </span>
      {showTagline && (
        <span className="text-xs font-medium text-[#52637A] dark:text-slate-400 tracking-normal mt-1">
          P2P Lending · Model A
        </span>
      )}
    </span>
  );
}
