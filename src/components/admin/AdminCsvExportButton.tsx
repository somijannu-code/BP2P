'use client';

import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export type AdminCsvExportKind = 'borrowers' | 'lenders' | 'grievances' | 'audit-logs';

/**
 * Downloads an audit-logged, masked CSV register from `/api/v1/admin/exports/[kind]`
 * without navigating away from the page on errors (e.g. 403 or network failures).
 */
export function AdminCsvExportButton({ kind }: { kind: AdminCsvExportKind }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/exports/${kind}`, { credentials: 'same-origin' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Export failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const match = /filename="([^"]+)"/.exec(cd);
      const filename = match ? match[1] : `bankscart-${kind}-${new Date().toISOString().slice(0, 10)}.csv`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(friendlyErrorMessage(err, 'Could not export CSV.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={handleExport}
        disabled={busy}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
      >
        <Download className="w-3.5 h-3.5" />
        {busy ? 'Exporting…' : 'Export CSV'}
      </button>
      {error && <span className="text-[11px] text-rose-600 dark:text-rose-400">{error}</span>}
    </div>
  );
}
