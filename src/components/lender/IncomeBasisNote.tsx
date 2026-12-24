'use client';
// Phase 90: says where a borrower's income figure comes from, wherever a lender sees one.
import React from 'react';
import { useI18n } from '@/lib/i18n/client';

export function IncomeBasisNote({ basis }: { basis?: string | null }) {
  const { tp } = useI18n();
  const checked = basis === 'DOCUMENTS_CHECKED';
  return (
    <span className={`block text-xs font-medium ${checked ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-300'}`}>
      {checked ? tp('Income checked by Bankscart from documents') : tp('Income declared by the borrower, not checked')}
    </span>
  );
}
