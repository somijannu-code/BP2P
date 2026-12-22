'use client';

// Responsive overlay: bottom sheet on mobile (< sm), centered soft modal on desktop (>= sm).
import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
}

export function BottomSheet({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = 'lg',
}: BottomSheetProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const widths = {
    sm: 'sm:max-w-sm',
    md: 'sm:max-w-md',
    lg: 'sm:max-w-lg',
    xl: 'sm:max-w-xl',
    '2xl': 'sm:max-w-2xl',
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[#08111b]/65 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'bkc-sheet-enter w-full bg-[var(--bkc-surface)] border border-[var(--bkc-rule)] shadow-[var(--bkc-shadow-lg)]',
          'rounded-t-[20px] sm:rounded-[20px] max-h-[88vh] flex flex-col overflow-hidden',
          widths[maxWidth]
        )}
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[var(--bkc-rule-strong)]" />
        </div>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--bkc-rule)] shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[var(--bkc-ink)] tracking-tight">{title}</h2>
            {description && (
              <p className="mt-0.5 text-xs text-[var(--bkc-muted)]">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-xl p-1.5 text-[var(--bkc-muted)] hover:bg-[var(--bkc-surface-alt)] hover:text-[var(--bkc-ink)] transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 text-sm text-[var(--bkc-body)]">
          {children}
        </div>
        {footer && (
          <div className="flex items-center justify-end gap-2.5 border-t border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)]/50 px-5 py-3.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
