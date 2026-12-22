'use client';

// Pill / segmented selector sharing Harbor Blue-Teal tokens.
import React from 'react';
import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
  badge?: React.ReactNode;
}

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  fullWidth = false,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)] p-1',
        fullWidth && 'flex w-full',
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-all cursor-pointer',
              size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[32px]' : 'px-4 py-2 text-sm min-h-[38px]',
              fullWidth && 'flex-1',
              active
                ? 'bg-[var(--bkc-surface)] text-[var(--bkc-ink)] shadow-[var(--bkc-shadow-sm)]'
                : 'text-[var(--bkc-muted)] hover:text-[var(--bkc-ink)]'
            )}
          >
            <span>{opt.label}</span>
            {opt.badge}
          </button>
        );
      })}
    </div>
  );
}
