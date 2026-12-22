'use client';

// Shared accessible "i" tooltip / Learn-more sheet trigger.
// Keeps numbers and actions prominent while tucking prose one tap away.
import React, { useState } from 'react';
import { Info } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';

export interface InfoTooltipProps {
  title: string;
  children: React.ReactNode;
  ariaLabel?: string;
  /** Optional text trigger instead of the circular "i" icon (e.g. "Learn more"). */
  label?: string;
  className?: string;
}

export function InfoTooltip({
  title,
  children,
  ariaLabel,
  label,
  className = '',
}: InfoTooltipProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      {label ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`inline-flex items-center gap-1 text-xs font-semibold text-[var(--bkc-primary)] hover:underline cursor-pointer ${className}`}
        >
          {label}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={ariaLabel || title}
          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] text-[var(--bkc-muted)] hover:border-[var(--bkc-primary)] hover:text-[var(--bkc-primary)] transition-colors cursor-pointer align-middle ${className}`}
        >
          <Info className="h-3 w-3" aria-hidden="true" />
        </button>
      )}

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={title}
        maxWidth="md"
      >
        <div className="space-y-3 text-sm leading-relaxed text-[var(--bkc-body)]">
          {children}
        </div>
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-xl bg-[var(--bkc-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--bkc-primary-hover)] transition-colors"
          >
            OK
          </button>
        </div>
      </Modal>
    </>
  );
}
