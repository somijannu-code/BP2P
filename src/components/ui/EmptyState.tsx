// Empty state with optional original Bankscart illustration and calm rounded-2xl surface.
import React from 'react';
import Link from 'next/link';
import { EmptyPortfolioIllustration, NoLoansIllustration, ErrorIllustration, IdentityCheckIllustration, SuccessIllustration, WelcomeIllustration } from './Illustrations';

export type EmptyIllustrationName = 'portfolio' | 'loans' | 'error' | 'identity' | 'success' | 'welcome';

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: { label: string; href?: string; onClick?: () => void };
  icon?: React.ReactNode;
  illustration?: EmptyIllustrationName;
  className?: string;
}

const ILL_MAP: Record<EmptyIllustrationName, React.FC<{ size?: number; className?: string }>> = {
  portfolio: EmptyPortfolioIllustration,
  loans: NoLoansIllustration,
  error: ErrorIllustration,
  identity: IdentityCheckIllustration,
  success: SuccessIllustration,
  welcome: WelcomeIllustration,
};

export function EmptyState({ title, description, action, icon, illustration, className = '' }: EmptyStateProps) {
  const btn = 'inline-flex items-center justify-center rounded-xl bkc-btn-gradient px-4 py-2.5 min-h-[42px] text-sm font-semibold text-white';
  const Illustration = illustration ? ILL_MAP[illustration] : null;
  return (
    <div className={`flex flex-col items-center text-center gap-2.5 rounded-[20px] border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] shadow-[var(--bkc-shadow-sm)] px-6 py-8 sm:py-10 ${className}`}>
      {Illustration ? (
        <Illustration size={120} />
      ) : (
        icon && <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary)]" aria-hidden="true">{icon}</div>
      )}
      <p className="text-base font-bold text-[var(--bkc-ink)] tracking-tight">{title}</p>
      {description && <p className="max-w-md text-sm text-[var(--bkc-muted)] leading-relaxed">{description}</p>}
      {action &&
        (action.href ? (
          <Link href={action.href} className={`mt-2 ${btn}`}>{action.label}</Link>
        ) : (
          <button type="button" onClick={action.onClick} className={`mt-2 ${btn}`}>{action.label}</button>
        ))}
    </div>
  );
}
