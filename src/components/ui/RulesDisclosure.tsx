// Phase 69: regulatory detail is one click away, in a popup, instead of filling the page.
import React from 'react';
import { TermsLink } from './TermsConsent';

export function RulesDisclosure({ title = 'Rules that apply', children, className = '' }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`text-sm text-ink-muted dark:text-slate-400 ${className}`}>
      <TermsLink label={title} title={title}>
        {children}
      </TermsLink>
    </div>
  );
}
