// Phase 66: an empty screen is an invitation to act — say what is missing and offer the next step.
import React from 'react';
import Link from 'next/link';

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: { label: string; href?: string; onClick?: () => void };
  icon?: React.ReactNode;
  className?: string;
}

export function EmptyState({ title, description, action, icon, className = '' }: EmptyStateProps) {
  const btn = 'inline-flex items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700';
  return (
    <div className={`flex flex-col items-start gap-2 rounded-xl border border-dashed border-rule bg-white/60 dark:bg-slate-900/40 p-6 ${className}`}>
      {icon && <div className="text-ink-muted" aria-hidden="true">{icon}</div>}
      <p className="text-base font-semibold text-ink dark:text-slate-100">{title}</p>
      {description && <p className="max-w-prose text-sm text-ink-muted dark:text-slate-400">{description}</p>}
      {action &&
        (action.href ? (
          <Link href={action.href} className={`mt-2 ${btn}`}>{action.label}</Link>
        ) : (
          <button type="button" onClick={action.onClick} className={`mt-2 ${btn}`}>{action.label}</button>
        ))}
    </div>
  );
}
