'use client';
// Phase 69: legal and regulatory text stays out of the page. The customer ticks one box
// ("I have read and agree to the …") and can open the full text in a popup to read it.
import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';

export function TermsPopup({
  open,
  onClose,
  title,
  children,
  onAgree,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  /** When given, the popup shows an "I agree" button that ticks the box and closes. */
  onAgree?: () => void;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    // Capture phase so Escape closes only this popup, not a dialog underneath it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/60"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 sm:rounded-xl rounded-t-xl border border-rule dark:border-slate-800 shadow-xl flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-rule dark:border-slate-800">
          <h2 id={titleId} className="text-lg font-semibold text-ink dark:text-slate-100">
            {title}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-paper dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className="px-5 py-4 overflow-y-auto text-sm leading-relaxed text-ink-soft dark:text-slate-300 space-y-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1.5 [&_h3]:font-semibold [&_h3]:text-ink dark:[&_h3]:text-slate-100 [&_h3]:pt-1">
          {children}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-rule dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold rounded-lg text-ink hover:bg-paper dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Close
          </button>
          {onAgree && (
            <button
              type="button"
              onClick={() => {
                onAgree();
                onClose();
              }}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700"
            >
              I agree
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** A text link that opens the given terms in a popup. */
export function TermsLink({
  label,
  title,
  children,
  className = '',
}: {
  label: React.ReactNode;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className={`font-semibold text-brand-700 dark:text-brand-300 underline underline-offset-2 hover:text-brand-800 ${className}`}
      >
        {label}
      </button>
      <TermsPopup open={open} onClose={() => setOpen(false)} title={title}>
        {children}
      </TermsPopup>
    </>
  );
}

/**
 * One tick box: "I have read and agree to the <link>". The box is never pre-ticked.
 * The link opens the full terms; the popup's "I agree" button also ticks the box.
 */
export function AgreeToTerms({
  checked,
  onChange,
  linkLabel,
  title,
  children,
  prefix = 'I have read and agree to the',
  suffix,
  disabled,
  className = '',
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  linkLabel: string;
  title: string;
  children: React.ReactNode;
  prefix?: string;
  suffix?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={`flex items-start gap-3 rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 ${className}`}>
      <input
        id={id}
        type="checkbox"
        aria-label={`${prefix} ${linkLabel}`}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
      />
      <label htmlFor={id} className="text-sm leading-relaxed text-ink dark:text-slate-200">
        {prefix}{' '}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            setOpen(true);
          }}
          className="font-semibold text-brand-700 dark:text-brand-300 underline underline-offset-2 hover:text-brand-800"
        >
          {linkLabel}
        </button>
        {suffix ? <> {suffix}</> : '.'}
      </label>
      <TermsPopup open={open} onClose={() => setOpen(false)} title={title} onAgree={disabled ? undefined : () => onChange(true)}>
        {children}
      </TermsPopup>
    </div>
  );
}
