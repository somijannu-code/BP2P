import React from 'react';
import { cn } from '@/lib/utils';

export interface StatTileProps {
  label: React.ReactNode;
  value: React.ReactNode;
  subtext?: React.ReactNode;
  icon?: React.ReactNode;
  highlight?: boolean;
  className?: string;
}

export function StatTile({
  label,
  value,
  subtext,
  icon,
  highlight = false,
  className,
}: StatTileProps) {
  return (
    <div
      className={cn(
        'rounded-2xl border p-4 sm:p-5 transition-all',
        highlight
          ? 'bkc-kpi-highlight'
          : 'border-[var(--bkc-rule)] bg-[var(--bkc-surface)] shadow-[var(--bkc-shadow-sm)]',
        className
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--bkc-muted)]">{label}</span>
        {icon && (
          <span
            aria-hidden="true"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary)]"
          >
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2 min-w-0">{value}</div>
      {subtext && <div className="mt-1 text-xs leading-snug text-[var(--bkc-muted)]">{subtext}</div>}
    </div>
  );
}
