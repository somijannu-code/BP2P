import React from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ListRowProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  href?: string;
  onClick?: () => void;
  showChevron?: boolean;
  className?: string;
}

export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  href,
  onClick,
  showChevron = Boolean(href || onClick),
  className,
}: ListRowProps) {
  const interactive = Boolean(href || onClick);
  const content = (
    <>
      {leading && (
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary)]">
          {leading}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-[var(--bkc-ink)]">{title}</span>
        {subtitle && (
          <span className="mt-0.5 block truncate text-xs text-[var(--bkc-muted)]">{subtitle}</span>
        )}
      </span>
      {trailing && <span className="shrink-0 text-right">{trailing}</span>}
      {showChevron && (
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--bkc-muted)]" />
      )}
    </>
  );

  const classes = cn(
    'flex w-full items-center gap-3 rounded-2xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-4 py-3 text-left shadow-[var(--bkc-shadow-sm)] transition-all',
    interactive && 'hover:border-[var(--bkc-rule-strong)] hover:bg-[var(--bkc-surface-alt)]/55 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]',
    className
  );

  if (href) {
    return (
      <Link href={href} className={classes}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={classes}>
        {content}
      </button>
    );
  }
  return <div className={classes}>{content}</div>;
}
