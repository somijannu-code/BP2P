'use client';

import React from 'react';
import Image from 'next/image';

interface BankscartLogoProps {
  variant?: 'full' | 'mark' | 'text';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  showTagline?: boolean;
}

export function BankscartLogo({
  variant = 'full',
  size = 'md',
  className = '',
  showTagline = false,
}: BankscartLogoProps) {
  // Size mappings
  const heightMap = {
    sm: 24,
    md: 32,
    lg: 40,
    xl: 52,
  };

  const height = heightMap[size];
  const width = Math.round(height * 5.2); // Aspect ratio ~5.2:1 (842x162)

  if (variant === 'mark') {
    return (
      <div
        className={`inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 via-brand-500 to-sky-600 text-white shadow-md shadow-brand-500/20 font-black tracking-tight select-none ${
          size === 'sm'
            ? 'w-7 h-7 text-xs'
            : size === 'md'
            ? 'w-9 h-9 text-sm'
            : size === 'lg'
            ? 'w-11 h-11 text-base'
            : 'w-14 h-14 text-xl'
        } ${className}`}
        aria-label="Bankscart Mark"
      >
        <span className="font-extrabold flex items-center">
          <span className="text-white">B</span>
          <span className="text-sky-200 text-[10px] ml-0.5 font-bold">₹</span>
        </span>
      </div>
    );
  }

  if (variant === 'text') {
    return (
      <div className={`inline-flex flex-col select-none ${className}`}>
        <div className="flex items-center tracking-tight leading-none">
          <span
            className={`font-black tracking-tight ${
              size === 'sm'
                ? 'text-lg'
                : size === 'md'
                ? 'text-xl'
                : size === 'lg'
                ? 'text-2xl'
                : 'text-3xl'
            } text-transparent bg-clip-text bg-gradient-to-r from-brand-600 via-brand-500 to-sky-500`}
          >
            Banks
          </span>
          <span
            className={`font-black tracking-tight text-slate-900 dark:text-white ${
              size === 'sm'
                ? 'text-lg'
                : size === 'md'
                ? 'text-xl'
                : size === 'lg'
                ? 'text-2xl'
                : 'text-3xl'
            }`}
          >
            Cart
          </span>
          <span className="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-brand-50 dark:bg-brand-950/80 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
            .com
          </span>
        </div>
        {showTagline && (
          <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 tracking-normal mt-0.5">
            P2P Lending Marketplace
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`inline-flex flex-col select-none ${className}`}>
      <div className="flex items-center gap-2">
        <div className="relative flex items-center">
          <Image
            src="/brand/bankscart-logo.png"
            alt="Bankscart P2P Lending Platform"
            width={width}
            height={height}
            className="h-auto object-contain max-h-[44px] w-auto drop-shadow-xs"
            priority
          />
        </div>
      </div>
      {showTagline && (
        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 tracking-normal mt-0.5">
          P2P Lending Marketplace • Model A
        </span>
      )}
    </div>
  );
}
