// Phase 66: amounts are the hero of each screen — wide, tabular figures, always with ₹ and muted paise.
import React from 'react';
import { SrRupees } from './SrRupees';

// Phase 78: never round paise away — whole rupees show no decimals, any paise show two (same rule as formatInr).
const fmt = (rupees: number, decimals: boolean) => {
  const twoDp = decimals || Math.round(Math.abs(rupees) * 100) % 100 !== 0;
  return new Intl.NumberFormat('en-IN', { minimumFractionDigits: twoDp ? 2 : 0, maximumFractionDigits: twoDp ? 2 : 0 }).format(rupees);
};

export interface MoneyProps {
  /** Amount in paise (preferred: the platform stores paise) */
  paise?: number | string | bigint | null;
  /** Or amount in rupees */
  rupees?: number | null;
  decimals?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'default' | 'credit' | 'debit' | 'muted';
  className?: string;
}

export function Money({ paise, rupees, decimals = false, size = 'md', tone = 'default', className = '' }: MoneyProps) {
  const value = rupees != null ? rupees : paise != null && paise !== '' ? Number(paise) / 100 : null;
  const sizes = { sm: 'text-sm', md: 'text-lg', lg: 'text-2xl', xl: 'text-3xl' };
  const paiseSizes = { sm: 'text-xs', md: 'text-sm', lg: 'text-base', xl: 'text-lg' };
  const tones = { default: 'text-[var(--bkc-ink)]', credit: 'text-[var(--bkc-credit)]', debit: 'text-[var(--bkc-danger)]', muted: 'text-[var(--bkc-muted)]' };
  if (value == null || !Number.isFinite(value)) return <span className={`text-[var(--bkc-muted)] ${className}`}>—</span>;
  const formatted = fmt(value, decimals);
  const [whole, frac] = formatted.split('.');
  return (
    <span className={`bkc-money inline-flex items-baseline whitespace-nowrap tabular-nums ${sizes[size]} ${tones[tone]} ${className}`}>
      <span aria-hidden="true" className="mr-[0.05em] opacity-90">₹</span>
      <SrRupees />
      <span>{whole}</span>
      {frac !== undefined && <span className={`font-medium opacity-65 ${paiseSizes[size]}`}>.{frac}</span>}
    </span>
  );
}
