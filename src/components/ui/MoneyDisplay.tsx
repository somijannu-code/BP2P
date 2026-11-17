import React from 'react';
import { cn, formatINR, formatRupees } from '@/lib/utils';

export interface MoneyDisplayProps extends React.HTMLAttributes<HTMLSpanElement> {
  paise?: bigint | number;
  rupees?: number;
  includeDecimals?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  variant?: 'neutral' | 'success' | 'danger' | 'warning' | 'muted';
}

export function MoneyDisplay({
  paise,
  rupees,
  includeDecimals = true,
  size = 'md',
  variant = 'neutral',
  className,
  ...props
}: MoneyDisplayProps) {
  let formatted = '₹0.00';
  if (paise !== undefined) {
    formatted = formatINR(paise, includeDecimals);
  } else if (rupees !== undefined) {
    formatted = `₹${formatRupees(rupees, includeDecimals)}`;
  }

  const sizes = {
    xs: 'text-xs',
    sm: 'text-sm font-medium',
    md: 'text-base font-semibold',
    lg: 'text-lg font-bold',
    xl: 'text-xl font-bold',
    '2xl': 'text-2xl font-extrabold',
  };

  const variants = {
    neutral: 'text-slate-900 dark:text-slate-100',
    muted: 'text-slate-500 dark:text-slate-400',
    success: 'text-emerald-600 dark:text-emerald-400',
    danger: 'text-rose-600 dark:text-rose-400',
    warning: 'text-amber-600 dark:text-amber-400',
  };

  return (
    <span
      className={cn('tabular-nums font-mono tracking-tight', sizes[size], variants[variant], className)}
      {...props}
    >
      {formatted}
    </span>
  );
}
