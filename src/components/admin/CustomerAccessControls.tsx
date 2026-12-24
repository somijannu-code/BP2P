'use client';

// Phase 92: one customer's account block — what it stops, who placed it, and how to lift it. Self-contained: mount it
// on a borrower or lender page with <CustomerAccessControls participantId={id} />. Shows nothing to roles that cannot
// see blocks. Blocking is immediate; lifting needs a different person.

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { SelectField } from '@/components/ui/SelectField';
import { formatIndiaDate } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { BLOCK_CATEGORIES, BLOCK_LEVELS, NEVER_STOPPED, RESTRICTED_CATEGORIES, TIPPING_OFF_WARNING, type BlockLevel } from '@/lib/compliance/account-block-policy';
import { AccessRequestCard, type AccessRequestView } from './AccessRequestCard';
import { ActionNotice, ApproverNote, NeedsUpdate, ReasonField, reasonOk } from './ReasonField';
import { StaffApiError, staffGet, staffPost } from './useStaffRole';

export interface BlockView {
  id: string; participantId: string; customerName: string | null; customerKind: 'BORROWER' | 'LENDER';
  level: BlockLevel; levelLabel: string; categoryLabel: string; reason: string | null; restricted: boolean; sensitive: boolean; status: string;
  blockedBy: string | null; blockedAt: string; endedBy: string | null; endedAt: string | null;
}
interface View {
  schemaReady: boolean; customer: { participantId: string; name: string | null; kind: string };
  current: BlockView | null; history: BlockView[]; request: AccessRequestView | null; approvers: string[]; canBlock: boolean; canAskToLift: boolean;
}

function Warning() {
  return (
    <p role="note" className="flex gap-2 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-danger-soft)] p-3 text-sm text-[var(--bkc-danger)]">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>{TIPPING_OFF_WARNING}</span>
    </p>
  );
}

export function CustomerAccessControls({ participantId, onChange }: { participantId: string | number; onChange?: () => void }) {
  const id = String(participantId);
  const [view, setView] = useState<View | null>(null);
  const [hidden, setHidden] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [dialog, setDialog] = useState<'block' | 'lift' | null>(null);
  const [level, setLevel] = useState<BlockLevel>('NO_NEW_BUSINESS');
  const [category, setCategory] = useState('');
  const [reason, setReason] = useState('');
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    staffGet(`/api/v1/admin/account-blocks/${encodeURIComponent(id)}`)
      .then((d) => { setView(d); setLoadError(null); })
      .catch((e) => { if (e instanceof StaffApiError && e.forbidden) setHidden(true); else setLoadError(friendlyErrorMessage(e)); });
  }, [id]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  if (hidden) return null;
  if (loadError) return <Card className="p-5"><ActionNotice notice={{ ok: false, text: loadError }} /></Card>;
  if (!view) return <div role="status" aria-label="Loading account access" className="h-24 rounded-2xl bkc-skeleton" />;

  const cur = view.current;
  const show = (d: 'block' | 'lift') => { setDialog(d); setLevel(cur ? 'NO_SIGN_IN' : 'NO_NEW_BUSINESS'); setCategory(''); setReason(''); setKeep(false); setError(null); };
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (dialog === 'block') {
        await staffPost('/api/v1/admin/account-blocks', { participantId: id, level, category, reason: reason.trim() });
        setNotice({ ok: true, text: `The block is in place now.${level === 'NO_SIGN_IN' ? ' The customer has been signed out.' : ''} They were sent a neutral notice with no reason.` });
      } else {
        await staffPost(`/api/v1/admin/account-blocks/${encodeURIComponent(id)}/lift-request`, { reason: reason.trim(), keepNoNewBusiness: keep });
        setNotice({ ok: true, text: 'Asked for. The block stays until a different person approves.' });
      }
      setDialog(null);
      load();
      onChange?.();
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-[var(--bkc-ink)]">Account access</h2>
          <p className="break-words text-xs text-[var(--bkc-muted)]">{view.customer.name || 'Name not verified yet'} · {view.customer.kind === 'LENDER' ? 'Lender' : 'Borrower'} {view.customer.participantId}</p>
          <p className="text-sm text-[var(--bkc-body)]">{cur ? <><strong>{cur.levelLabel}.</strong> {BLOCK_LEVELS[cur.level].stops}</> : 'No block. The customer can use their account normally.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {view.canBlock && !cur && <Button size="sm" variant="destructive" onClick={() => show('block')}>Block account</Button>}
          {view.canBlock && cur?.level === 'NO_NEW_BUSINESS' && <Button size="sm" variant="destructive" onClick={() => show('block')}>Stop sign-in too</Button>}
          {view.canAskToLift && !view.request && <Button size="sm" variant="outline" onClick={() => show('lift')}>Ask to lift the block</Button>}
        </div>
      </div>
      {!view.schemaReady && <NeedsUpdate />}
      <ActionNotice notice={notice} />
      {cur && (
        <>
          <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[9rem_1fr]">
            <dt className="text-[var(--bkc-muted)]">Why</dt><dd className="text-[var(--bkc-ink)]">{cur.categoryLabel}</dd>
            {cur.reason && <><dt className="text-[var(--bkc-muted)]">Details</dt><dd className="min-w-0 whitespace-pre-wrap break-words text-[var(--bkc-ink)]">{cur.reason}</dd></>}
            <dt className="text-[var(--bkc-muted)]">Placed</dt><dd className="text-[var(--bkc-ink)]">{cur.blockedBy}, {formatIndiaDate(cur.blockedAt, { withTime: true })}</dd>
          </dl>
          {cur.restricted && <Warning />}
          <p className="text-xs text-[var(--bkc-muted)]">{NEVER_STOPPED}</p>
        </>
      )}
      {view.request && <AccessRequestCard r={view.request} onDone={(text) => { setNotice({ ok: true, text }); load(); onChange?.(); }} />}
      {view.history.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-[var(--bkc-primary)]">Earlier blocks ({view.history.length})</summary>
          <ul className="mt-2 divide-y divide-[var(--bkc-rule)]">
            {view.history.map((h) => (
              <li key={h.id} className="py-2 text-[var(--bkc-body)]">
                <strong className="text-[var(--bkc-ink)]">{h.levelLabel}</strong> · {h.categoryLabel}. {h.blockedBy}, {formatIndiaDate(h.blockedAt)} to {formatIndiaDate(h.endedAt)}{h.status === 'REPLACED' ? ' (changed)' : ` (lifted, approved by ${h.endedBy})`}.
                {h.reason && <span className="block break-words text-xs text-[var(--bkc-muted)]">{h.reason}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}

      <Modal
        isOpen={dialog !== null}
        onClose={() => { if (!busy) setDialog(null); }}
        title={dialog === 'lift' ? 'Ask to lift this block' : cur ? 'Stop sign-in too' : 'Block this account'}
        description={dialog === 'lift' ? 'The block stays in place until a different person approves.' : 'It takes effect at once. Lifting it later needs a second person.'}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
            <Button variant={dialog === 'lift' ? 'brand' : 'destructive'} onClick={submit} isLoading={busy} disabled={busy || !reasonOk(reason) || (dialog === 'block' && !category)}>
              {dialog === 'lift' ? 'Ask for approval' : 'Block now'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {dialog === 'block' && (
            <>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-[var(--bkc-body)]">What should stop?</legend>
                {(Object.keys(BLOCK_LEVELS) as BlockLevel[]).filter((l) => !cur || l === 'NO_SIGN_IN').map((l) => (
                  <label key={l} className="flex cursor-pointer gap-2.5 rounded-xl border border-[var(--bkc-rule)] p-3 text-sm has-[:checked]:border-[var(--bkc-primary)]">
                    <input type="radio" name="block-level" className="mt-1" checked={level === l} onChange={() => setLevel(l)} />
                    <span><strong className="text-[var(--bkc-ink)]">{BLOCK_LEVELS[l].label}</strong><span className="block text-xs text-[var(--bkc-muted)]">{BLOCK_LEVELS[l].stops}</span></span>
                  </label>
                ))}
              </fieldset>
              <p className="text-xs text-[var(--bkc-muted)]">{NEVER_STOPPED}</p>
              <div>
                <label htmlFor="block-category" className="mb-1 block text-sm font-medium text-[var(--bkc-body)]">Why</label>
                <SelectField id="block-category" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Why the account is being blocked">
                  <option value="">Choose a reason</option>
                  {Object.entries(BLOCK_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </SelectField>
              </div>
              {RESTRICTED_CATEGORIES.includes(category) && <Warning />}
            </>
          )}
          {dialog === 'lift' && cur?.level === 'NO_SIGN_IN' && (
            <label className="flex gap-2.5 text-sm text-[var(--bkc-body)]">
              <input type="checkbox" className="mt-1" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
              <span>Let them sign in again, but keep new business stopped</span>
            </label>
          )}
          <ReasonField label="Your reason" hint="For staff only. The customer never sees it." value={reason} onChange={setReason} />
          {dialog === 'lift' && <ApproverNote approvers={view.approvers} />}
          {error && <ActionNotice notice={{ ok: false, text: error }} />}
        </div>
      </Modal>
    </Card>
  );
}
