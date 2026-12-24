'use client';
// Phase 79: open a stored KYC file. Asks the server for a short-lived, user-bound link (each request
// is access-checked and logged), then downloads through it. Files uploaded before storage existed
// say so instead of offering a button.
import React, { useState } from 'react';
import { useI18n } from '@/lib/i18n/client';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { apiError } from '@/lib/client/api-error';

export function OpenKycFileButton({ documentId, hasStoredFile, scanStatus, onOpened }: { documentId: string | number; hasStoredFile?: boolean; scanStatus?: string; onOpened?: () => void }) {
  const { tp } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!hasStoredFile) {
    return <span className="text-xs text-slate-500">{tp('File not stored (uploaded before 21 Dec)')}</span>;
  }
  if (scanStatus === 'INFECTED' || scanStatus === 'QUARANTINED') {
    return <span className="text-xs font-semibold text-red-700">{tp('Blocked after malware check')}</span>;
  }

  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/documents/kyc/${encodeURIComponent(String(documentId))}/link`, { credentials: 'same-origin', cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success || !data.url) throw apiError(data, 'Could not open the file.');
      window.location.assign(String(data.url));
      onOpened?.();
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <button type="button" onClick={open} disabled={busy}
        className="whitespace-nowrap rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60">
        {busy ? tp('Opening…') : tp('Open file')}
      </button>
      {error && <span className="text-xs text-red-700" role="alert">{error}</span>}
    </span>
  );
}
