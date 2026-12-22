import React from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('bkc-skeleton rounded-xl', className)} />;
}

export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-2xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5 shadow-[var(--bkc-shadow-sm)] space-y-3',
        className
      )}
    >
      <Skeleton className="h-3.5 w-24" />
      <Skeleton className="h-7 w-36" />
      <Skeleton className="h-3 w-44" />
    </div>
  );
}

export function SkeletonList({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div aria-busy="true" aria-label="Loading" className={cn('space-y-3', className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 rounded-2xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-4 shadow-[var(--bkc-shadow-sm)]"
        >
          <Skeleton className="h-10 w-10 rounded-xl shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
          <Skeleton className="h-6 w-16 rounded-full shrink-0" />
        </div>
      ))}
    </div>
  );
}
