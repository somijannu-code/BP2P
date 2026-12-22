'use client';

// =============================================================================
// <Amount> — Bankscart hero money display.
// Renders Indian-formatted rupees bold and paise in a lighter, muted tone:
//   ₹28,000.00 -> "₹28,000" (bold) + ".00" (muted)
// Accepts paise (preferred: bigint | string | number) or rupees.
// Never invents or rounds away non-zero paise; matches formatInr grouping.
// =============================================================================

import React from 'react';
import { cn } from '@/lib/utils';
import { SrRupees } from './SrRupees';

export interface AmountProps {
  /** Amount in paise (preferred: database stores paise). */
  paise?: number | string | bigint | null;
  /** Or amount in rupees. */
  rupees?: number | null;
  /** Show ".00" even when paise are zero (default: true for crisp ₹28,000.00 display). */
  showZeroPaise?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'default' | 'credit' | 'debit' | 'muted' | 'inverse' | 'primary';
  className?: string;
  /** Optional prefix such as "+" or "−" when explicitly desired. */
  prefix?: string;
}

const SIZE_CLASSES: Record<NonNullable<AmountProps['size']>, { main: string; paise: string; symbol: string }> = {
  sm: { main: 'text-sm font-bold', paise: 'text-xs font-medium', symbol: 'text-xs font-semibold' },
  md: { main: 'text-lg font-bold', paise: 'text-sm font-medium', symbol: 'text-base font-semibold' },
  lg: { main: 'text-2xl font-extrabold', paise: 'text-base font-semibold', symbol: 'text-xl font-bold' },
  xl: { main: 'text-3xl sm:text-4xl font-extrabold', paise: 'text-lg sm:text-xl font-semibold', symbol: 'text-2xl sm:text-3xl font-bold' },
};

const TONE_CLASSES: Record<NonNullable<AmountProps['tone']>, { main: string; paise: string }> = {
  default: { main: 'text-[var(--bkc-ink)]', paise: 'text-[var(--bkc-muted)]' },
  credit: { main: 'text-[var(--bkc-credit)]', paise: 'text-[var(--bkc-credit)]/70' },
  debit: { main: 'text-[var(--bkc-danger)]', paise: 'text-[var(--bkc-danger)]/70' },
  muted: { main: 'text-[var(--bkc-muted)]', paise: 'text-[var(--bkc-muted)]/70' },
  primary: { main: 'text-[var(--bkc-primary)]', paise: 'text-[var(--bkc-primary)]/70' },
  inverse: { main: 'text-white', paise: 'text-white/65' },
};

function toPaiseParts(
  paise?: number | string | bigint | null,
  rupees?: number | null
): { negative: boolean; wholeStr: string; fracStr: string } | null {
  let totalPaise: bigint | null = null;
  if (paise != null && paise !== '') {
    try {
      if (typeof paise === 'bigint') totalPaise = paise;
      else if (typeof paise === 'number' && Number.isFinite(paise)) totalPaise = BigInt(Math.round(paise));
      else if (typeof paise === 'string') totalPaise = BigInt(paise.trim().split('.')[0] || '0');
    } catch {
      return null;
    }
  } else if (rupees != null && Number.isFinite(rupees)) {
    totalPaise = BigInt(Math.round(rupees * 100));
  }
  if (totalPaise === null) return null;

  const negative = totalPaise < 0n;
  const abs = negative ? -totalPaise : totalPaise;
  const whole = abs / 100n;
  const frac = abs % 100n;
  const wholeStr = new Intl.NumberFormat('en-IN').format(whole);
  const fracStr = String(frac).padStart(2, '0');
  return { negative, wholeStr, fracStr };
}

export function Amount({
  paise,
  rupees,
  showZeroPaise = true,
  size = 'md',
  tone = 'default',
  className = '',
  prefix,
}: AmountProps) {
  const parts = toPaiseParts(paise, rupees);
  const s = SIZE_CLASSES[size];
  const t = TONE_CLASSES[tone];

  if (!parts) {
    return <span className={cn('text-[var(--bkc-muted)] tabular-nums', s.main, className)}>—</span>;
  }

  const showFrac = showZeroPaise || parts.fracStr !== '00';

  return (
    <span className={cn('bkc-money inline-flex items-baseline whitespace-nowrap tracking-[-0.02em] tabular-nums', t.main, s.main, className)}>
      {prefix ? <span>{prefix}</span> : parts.negative ? <span aria-hidden="true">−</span> : null}
      {parts.negative && !prefix && <span className="sr-only">minus </span>}
      <span aria-hidden="true" className={cn('mr-[0.06em] opacity-90', s.symbol)}>₹</span>
      <SrRupees />
      <span>{parts.wholeStr}</span>
      {showFrac && (
        <span className={cn('font-medium', s.paise, t.paise)}>.{parts.fracStr}</span>
      )}
    </span>
  );
}
