'use client';

import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { LISTS } from '@/lib/admin/lists/meta';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export type AdminCsvExportKind = (typeof LISTS)[keyof typeof LISTS]['key'];

const count = (n: number) => n.toLocaleString('en-IN');

/**
 * Downloads an audit-logged, masked CSV register from `/api/v1/admin/exports/[kind]`
 * without navigating away from the page on errors (e.g. 403 or network failures).
 * `query` carries the list's search, filters and order, so the file holds what the screen shows.
 */
export function AdminCsvExportButton({ kind, query, disabled = false }: { kind: AdminCsvExportKind; query?: string; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const handleExport = async () => {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/v1/admin/exports/${kind}${query ? `?${query}` : ''}`, { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Export failed (HTTP ${res.status})`);
      }
      const rows = Number(res.headers.get('x-export-rows') || 0);
      const total = Number(res.headers.get('x-export-total') || 0);
      const filename = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || `bankscart-${kind}.csv`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNote({ ok: true, text: rows < total
        ? `Saved the first ${count(rows)} of ${count(total)} rows. Narrow the filters to export the rest.`
        : `Saved ${count(rows)} ${rows === 1 ? 'row' : 'rows'}. The export was recorded in your name.` });
    } catch (err) {
      setNote({ ok: false, text: friendlyErrorMessage(err, 'Could not export CSV.') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" onClick={handleExport} isLoading={busy} disabled={disabled} leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}>
        Export CSV
      </Button>
      {note && <p role={note.ok ? 'status' : 'alert'} className={`text-xs ${note.ok ? 'text-[var(--bkc-body)]' : 'text-rose-700 dark:text-rose-300'}`}>{note.text}</p>}
    </div>
  );
}
