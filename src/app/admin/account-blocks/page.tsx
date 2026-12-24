'use client';

// Phase 92: customer accounts that are blocked now, recent history, and a way to look up any customer by number.

import React, { useCallback, useEffect, useState } from 'react';
import { AdminEmptyState, AdminErrorState, AdminLoadingSkeleton, AdminPageHeader } from '@/components/admin/AdminComponents';
import { CustomerAccessControls, type BlockView } from '@/components/admin/CustomerAccessControls';
import { NeedsUpdate, inputCls } from '@/components/admin/ReasonField';
import { StaffApiError, staffGet } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { formatIndiaDate } from '@/lib/ui/format';

const who = (b: BlockView) => `${b.customerName || 'Name not verified yet'} · ${b.customerKind === 'LENDER' ? 'Lender' : 'Borrower'} ${b.participantId}`;

export default function AccountBlocksPage() {
  const [data, setData] = useState<{ schemaReady: boolean; canBlock: boolean; active: BlockView[]; ended: BlockView[] } | null>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    staffGet('/api/v1/admin/account-blocks').then((d) => { setData(d); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  if (error) return <AdminErrorState title="Couldn't load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />;
  if (!data) return <AdminLoadingSkeleton />;
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Account blocks" description="Stop new business on a customer's account, or stop them signing in. Repayments, payouts to lenders, statements, complaints and data requests always carry on." breadcrumbs={[{ label: 'Account blocks' }]} />
      {!data.schemaReady && <NeedsUpdate />}
      {data.schemaReady && (
        <Card className="p-5">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (typed) setOpen(typed); }}>
            <label className="block w-full max-w-xs text-sm font-medium text-[var(--bkc-body)]">
              Customer number
              <input inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, '').slice(0, 18))} className={inputCls} />
            </label>
            <Button type="submit" variant="outline" disabled={!typed}>{data.canBlock ? 'Open to block or lift' : 'Open'}</Button>
            <p className="w-full text-xs text-[var(--bkc-muted)]">The number shown on the customer&apos;s page under Borrowers or Lenders.</p>
          </form>
        </Card>
      )}
      {open && <CustomerAccessControls key={open} participantId={open} onChange={load} />}
      <section aria-labelledby="blocked-now" className="space-y-3">
        <h2 id="blocked-now" className="text-base font-bold text-[var(--bkc-ink)]">Blocked now ({data.active.length})</h2>
        {data.active.length === 0 ? <AdminEmptyState title="No blocked accounts" description="Every customer can use their account normally." /> : (
          <ul className="space-y-3">
            {data.active.map((b) => (
              <li key={b.id}>
                <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0 text-sm">
                    <p className="break-words font-semibold text-[var(--bkc-ink)]">{who(b)}</p>
                    <p className="text-[var(--bkc-body)]">{b.levelLabel} · {b.categoryLabel}</p>
                    <p className="text-xs text-[var(--bkc-muted)]">{b.blockedBy}, {formatIndiaDate(b.blockedAt, { withTime: true })}</p>
                  </div>
                  <Button size="sm" variant="outline" aria-label={`Open ${who(b)}`} onClick={() => { setOpen(b.participantId); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Open</Button>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
      {data.ended.length > 0 && (
        <section aria-labelledby="blocks-ended" className="space-y-3">
          <h2 id="blocks-ended" className="text-base font-bold text-[var(--bkc-ink)]">Lifted or changed</h2>
          <Card className="divide-y divide-[var(--bkc-rule)] px-4">
            {data.ended.map((b) => (
              <p key={b.id} className="break-words py-3 text-sm text-[var(--bkc-body)]"><strong className="text-[var(--bkc-ink)]">{who(b)}</strong> · {b.levelLabel} · {formatIndiaDate(b.blockedAt)} to {formatIndiaDate(b.endedAt)}{b.status === 'REPLACED' ? ', changed' : `, lifted (approved by ${b.endedBy})`}</p>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}
