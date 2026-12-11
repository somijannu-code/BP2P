// Phase 66: regulatory detail stays one click away instead of filling the page.
import React from 'react';

export function RulesDisclosure({ title = 'Rules that apply', children, className = '' }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <details className={`group rounded-xl border border-rule bg-white dark:bg-slate-900 ${className}`}>
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-ink dark:text-slate-100 flex items-center justify-between">
        {title}
        <span aria-hidden="true" className="text-ink-muted transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="border-t border-rule px-4 py-3 text-sm leading-relaxed text-ink-soft dark:text-slate-300 space-y-2">{children}</div>
    </details>
  );
}
