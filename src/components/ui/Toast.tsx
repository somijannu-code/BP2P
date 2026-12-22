'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ToastProps {
  tone?: 'success' | 'error' | 'warning' | 'info';
  message: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const STYLES = {
  success: {
    box: 'border-[#b4e0cc] bg-[var(--bkc-credit-soft)] text-[var(--bkc-credit)]',
    Icon: CheckCircle2,
    role: 'status' as const,
  },
  error: {
    box: 'border-[#f2b8b2] bg-[var(--bkc-danger-soft)] text-[var(--bkc-danger)]',
    Icon: XCircle,
    role: 'alert' as const,
  },
  warning: {
    box: 'border-[#f5d076] bg-[var(--bkc-caution-soft)] text-[var(--bkc-caution)]',
    Icon: AlertTriangle,
    role: 'status' as const,
  },
  info: {
    box: 'border-[#b0dce6] bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary-hover)] dark:text-[#93d5e6]',
    Icon: Info,
    role: 'status' as const,
  },
};

export function Toast({ tone = 'info', message, onDismiss, className }: ToastProps) {
  const cfg = STYLES[tone];
  const Icon = cfg.Icon;
  return (
    <div
      role={cfg.role}
      className={cn(
        'bkc-toast-enter flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm font-medium shadow-[var(--bkc-shadow-sm)]',
        cfg.box,
        className
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 leading-snug">{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="rounded-lg p-0.5 opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
