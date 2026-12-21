// Phase 66: amounts are the hero of each screen — wide, tabular figures, always with ₹.
import React from 'react';
import { SrRupees } from './SrRupees';

const fmt = (rupees: number, decimals: boolean) =>
  new Intl.NumberFormat('en-IN', { minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: decimals ? 2 : 0 }).format(rupees);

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
  const tones = { default: 'text-ink dark:text-slate-100', credit: 'text-credit', debit: 'text-debit', muted: 'text-ink-muted' };
  if (value == null || !Number.isFinite(value)) return <span className={`text-ink-muted ${className}`}>—</span>;
  return (
    <span className={`money ${sizes[size]} ${tones[tone]} ${className}`}>
      <span aria-hidden="true">₹</span>
      <SrRupees />
      {fmt(value, decimals)}
    </span>
  );
}
