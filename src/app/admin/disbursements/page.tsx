'use client';

// =============================================================================
// Disbursement Desk (Phase 65F) — operations screen for the funding → disbursement pipeline.
//   Maker: open funding call → (lenders pay) → request disbursement; withdraw own request.
//   Checker: approve / reject → execute (with confirmation) → or cancel an approved one.
// Every decision needs typed notes or a reason; the server enforces roles and maker ≠ checker.
// Sandbox: money movement is simulated; live execution is blocked server-side.
// =============================================================================

import React, { useCallback, useState } from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { ListPage, ListPager, ListTable, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { RecordLink, Sub } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import {
  AdminPageHeader,
  AdminStatusBadge,
  getAdminCsrfHeaders,
  adminLabel,
  StaffCode,
} from '@/components/admin/AdminComponents';
import { formatInr, formatIndiaDate } from '@/lib/ui/format';

type Stage = 'OPEN_FUNDING_CALL' | 'AWAITING_LENDER_PAYMENTS' | 'REQUEST_DISBURSEMENT' | 'AWAITING_CHECKER_APPROVAL' | 'READY_TO_EXECUTE' | 'DISBURSED' | 'FUNDING_CLOSED';

interface Row {
  agreementId: string;
  agreementNumber: string;
  borrowerId: string;
  principalPaise: string;
  feePaise: string;
  interestRateBps: number;
  tenureMonths: number;
  lenders: number;
  stage: Stage;
  fundingCall: { id: string; status: string; payByDate: string | null; paid: number; total: number; mustClearBy: string | null; clearsToday: boolean } | null;
  disbursement: { id: string; status: string; netPaise: string; makerUserId: string | null; checkerUserId: string | null; makerLabel: string | null; checkerLabel: string | null; valueDate: string | null; utr: string | null; beneficiaryMasked: string; failureReason: string | null } | null;
}

type ActionKind = 'OPEN_CALL' | 'REQUEST' | 'APPROVE' | 'EXECUTE' | 'CANCEL';
interface PendingAction { kind: ActionKind; row: Row; idempotencyKey: string }

const rupees = (paise: string) => formatInr(Number(BigInt(paise || '0')) / 100);
const MAKERS = ['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN'];
const CHECKERS = ['OPERATIONS_CHECKER', 'ADMIN'];

const STAGE_LABEL: Record<Stage, string> = {
  OPEN_FUNDING_CALL: 'Open funding call',
  AWAITING_LENDER_PAYMENTS: 'Waiting for lenders to pay',
  REQUEST_DISBURSEMENT: 'Ready to request disbursement',
  AWAITING_CHECKER_APPROVAL: 'Waiting for checker approval',
  READY_TO_EXECUTE: 'Approved — ready to execute',
  DISBURSED: 'Disbursed',
  FUNDING_CLOSED: 'Funding closed — lenders refunded',
};

const ACTION_COPY: Record<ActionKind, { title: string; field: 'notes' | 'reason' | null; min: number; button: string; tone: string }> = {
  OPEN_CALL: { title: 'Open funding call', field: null, min: 0, button: 'Open funding call', tone: 'bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)]' },
  REQUEST: { title: 'Request disbursement', field: 'notes', min: 0, button: 'Request disbursement', tone: 'bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)]' },
  APPROVE: { title: 'Approve disbursement (checker)', field: 'notes', min: 5, button: 'Approve', tone: 'bg-emerald-600 hover:bg-emerald-700' },
  EXECUTE: { title: 'Execute disbursement (checker)', field: null, min: 0, button: 'Execute disbursement', tone: 'bg-emerald-700 hover:bg-emerald-800' },
  CANCEL: { title: 'Withdraw / reject / cancel disbursement', field: 'reason', min: 10, button: 'Confirm cancellation', tone: 'bg-rose-600 hover:bg-rose-700' },
};

function DisbursementDesk() {
  const list = useAdminList<Row>(LISTS.desk, '/api/v1/operations/disbursement-desk', 'rows');
  const role: string = list.data?.viewerRole || '';
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [detail, setDetail] = useState<{ agreementId: string; data: any } | null>(null);
  const reload = useCallback(() => list.reload(), [list]);

  const isMaker = MAKERS.includes(role);
  const isChecker = CHECKERS.includes(role);

  const openAction = (kind: ActionKind, row: Row) => {
    setText('');
    setPending({ kind, row, idempotencyKey: `desk-${kind.toLowerCase()}-${row.agreementId}-${crypto.randomUUID()}` });
  };

  const submit = async () => {
    if (!pending) return;
    const { kind, row, idempotencyKey } = pending;
    const copy = ACTION_COPY[kind];
    if (copy.field && text.trim().length < copy.min) return;
    const d = row.disbursement;
    const [url, body]: [string, Record<string, unknown>] =
      kind === 'OPEN_CALL' ? ['/api/v1/operations/funding-calls', { agreementId: row.agreementId }]
      : kind === 'REQUEST' ? ['/api/v1/operations/disbursements', { agreementId: row.agreementId, idempotencyKey, notes: text.trim() || undefined }]
      : kind === 'APPROVE' ? [`/api/v1/operations/disbursements/${d!.id}/approve`, { notes: text.trim() }]
      : kind === 'EXECUTE' ? [`/api/v1/operations/disbursements/${d!.id}/execute`, {}]
      : [`/api/v1/operations/disbursements/${d!.id}/cancel`, { reason: text.trim() }];
    setSubmitting(true);
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      setFlash(res.ok && j.success
        ? { ok: true, text: `${copy.title}: done for ${row.agreementNumber}.` }
        : { ok: false, text: `${copy.title} refused (${j.code || res.status}): ${j.error || 'request failed'}` });
      setPending(null);
      reload();
    } finally {
      setSubmitting(false);
    }
  };

  const showDetail = async (row: Row) => {
    if (detail?.agreementId === row.agreementId) { setDetail(null); return; }
    const [fc, ds] = await Promise.all([
      row.fundingCall ? fetch(`/api/v1/operations/funding-calls/${row.fundingCall.id}`, { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null) : null,
      row.disbursement ? fetch(`/api/v1/operations/disbursements/${row.disbursement.id}`, { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null) : null,
    ]);
    setDetail({ agreementId: row.agreementId, data: { fc, ds } });
  };

  const actionsFor = (row: Row) => {
    const b: React.ReactNode[] = [];
    const btn = (kind: ActionKind, label: string, cls: string) => (
      <button key={kind} type="button" onClick={() => openAction(kind, row)} className={`px-2.5 py-1 rounded text-white font-semibold ${cls}`}>{label}</button>
    );
    if (row.stage === 'OPEN_FUNDING_CALL' && isMaker) b.push(btn('OPEN_CALL', 'Open funding call', 'bg-[var(--bkc-primary)]'));
    if (row.stage === 'REQUEST_DISBURSEMENT' && isMaker) b.push(btn('REQUEST', 'Request disbursement', 'bg-[var(--bkc-primary)]'));
    if (row.stage === 'AWAITING_CHECKER_APPROVAL') {
      if (isChecker) b.push(btn('APPROVE', 'Approve', 'bg-emerald-600'));
      if (isChecker || isMaker) b.push(btn('CANCEL', isChecker ? 'Reject' : 'Withdraw', 'bg-rose-600'));
    }
    if (row.stage === 'READY_TO_EXECUTE' && isChecker) {
      b.push(btn('EXECUTE', 'Execute', 'bg-emerald-700'));
      b.push(btn('CANCEL', 'Cancel', 'bg-rose-600'));
    }
    return b;
  };

  const columns: ListColumn<Row>[] = [
    { key: 'agreement', header: 'Agreement', cell: (r) => (<>
      <button type="button" aria-expanded={detail?.agreementId === r.agreementId} onClick={() => showDetail(r)} className="whitespace-nowrap font-semibold text-[var(--bkc-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]">{r.agreementNumber}</button>
      <Sub><RecordLink href={recordLinks.borrower(r.borrowerId)} className="font-normal">Borrower {r.borrowerId}</RecordLink> · {r.lenders} {r.lenders === 1 ? 'lender' : 'lenders'} · {r.tenureMonths} months at {(r.interestRateBps / 100).toFixed(2)}%</Sub>
    </>) },
    { key: 'next', header: 'Next step', sort: 'waiting', cell: (r) => <span className="font-semibold">{STAGE_LABEL[r.stage]}</span> },
    { key: 'amount', header: 'Amount', sort: 'amount', align: 'right', cell: (r) => (<>
      <div className="whitespace-nowrap font-semibold">{rupees(r.principalPaise)}</div>
      <Sub className="whitespace-nowrap">Fee {rupees(r.feePaise)}</Sub>
      <Sub className="whitespace-nowrap">Net {rupees((BigInt(r.principalPaise) - BigInt(r.feePaise)).toString())}</Sub>
    </>) },
    { key: 'funding', header: 'Lender funding', cell: (r) => (r.fundingCall ? (<>
      <AdminStatusBadge status={r.fundingCall.status} />
      <Sub className="mt-1">Paid {r.fundingCall.paid} of {r.fundingCall.total}{r.fundingCall.status === 'OPEN' && r.fundingCall.payByDate && <> · pay by {formatIndiaDate(r.fundingCall.payByDate)}</>}{r.fundingCall.mustClearBy && r.fundingCall.status !== 'CONSUMED' && <> · clear by {formatIndiaDate(r.fundingCall.mustClearBy)}</>}</Sub>
      {r.fundingCall.clearsToday && r.stage !== 'DISBURSED' && <div className="text-xs font-bold text-rose-600 dark:text-rose-400">Clears today</div>}
    </>) : <Sub>Not opened</Sub>) },
    { key: 'payout', header: 'Disbursement', cell: (r) => (r.disbursement ? (<>
      <AdminStatusBadge status={r.disbursement.status} />
      <Sub className="mt-1">No. {r.disbursement.id} to {r.disbursement.beneficiaryMasked}{r.disbursement.valueDate && <> · value {formatIndiaDate(r.disbursement.valueDate)}</>}{r.disbursement.utr && <> · UTR {r.disbursement.utr}</>}</Sub>
      {r.disbursement.makerLabel && <Sub>Requested by {r.disbursement.makerLabel}{r.disbursement.checkerLabel && <>, approved by {r.disbursement.checkerLabel}</>}</Sub>}
      {r.disbursement.failureReason && <div className="text-xs text-rose-600 dark:text-rose-400">{r.disbursement.failureReason}</div>}
    </>) : <Sub>None yet</Sub>) },
    { key: 'actions', header: 'Actions', align: 'right', action: true, cell: (r) => <div className="flex justify-end gap-2 whitespace-nowrap">{actionsFor(r)}</div> },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Disbursement desk"
        description="Funding calls, lender payments and disbursements, each approved by a maker and a different checker. In the sandbox all money movement is simulated."
        breadcrumbs={[{ label: 'Disbursement desk' }]}
      />

      <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
        RBI T+1: lenders&apos; money must be disbursed by the day after it arrives, or it is returned automatically at 17:30 IST.
        Rows marked <strong>clears today</strong> must be disbursed today.
      </div>

      {flash && (
        <div role="status" className={`p-3 rounded-lg border text-xs ${flash.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>
          {flash.text}
        </div>
      )}

      <ListToolbar list={list}><AdminCsvExportButton kind="disbursement-desk" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} rowKey={(r) => r.agreementId} empty={{ title: 'Nothing to disburse', description: 'Agreements appear here once every party has accepted and the agreement is ready to pay out.' }}
        expanded={(r) => (detail?.agreementId === r.agreementId ? <DetailPanel data={detail.data} /> : null)} columns={columns} />
      <ListPager list={list} />

      {pending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="desk-dialog-title">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <h2 id="desk-dialog-title" className="text-sm font-bold">{ACTION_COPY[pending.kind].title}</h2>
            <dl className="text-xs grid grid-cols-2 gap-y-1">
              <dt className="text-slate-500">Agreement</dt><dd className="font-semibold">{pending.row.agreementNumber}</dd>
              <dt className="text-slate-500">Principal</dt><dd>{rupees(pending.row.principalPaise)}</dd>
              {pending.row.disbursement && (<><dt className="text-slate-500">Net to borrower</dt><dd className="font-semibold">{rupees(pending.row.disbursement.netPaise)}</dd>
                <dt className="text-slate-500">Borrower account</dt><dd>{pending.row.disbursement.beneficiaryMasked}</dd></>)}
            </dl>
            {pending.kind === 'EXECUTE' && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                This sends the net amount from the Lenders&apos; Escrow Account to the borrower&apos;s verified account and starts the repayment schedule.
                Sandbox: the transfer is simulated — no real money moves.
              </p>
            )}
            {ACTION_COPY[pending.kind].field && (
              <label className="block text-xs space-y-1">
                <span className="font-semibold">
                  {ACTION_COPY[pending.kind].field === 'reason' ? 'Reason' : 'Notes'}
                  {ACTION_COPY[pending.kind].min > 0 ? ` (at least ${ACTION_COPY[pending.kind].min} characters)` : ' (optional)'}
                </span>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2" />
              </label>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPending(null)} className="px-3 py-1.5 rounded text-xs border border-slate-300 dark:border-slate-700">Back</button>
              <button type="button" onClick={submit}
                disabled={submitting || (ACTION_COPY[pending.kind].field !== null && text.trim().length < ACTION_COPY[pending.kind].min)}
                className={`px-3 py-1.5 rounded text-xs text-white font-semibold disabled:opacity-50 ${ACTION_COPY[pending.kind].tone}`}>
                {submitting ? 'Working…' : ACTION_COPY[pending.kind].button}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminDisbursementDeskPage() {
  return <ListPage><DisbursementDesk /></ListPage>;
}

function DetailPanel({ data }: { data: any }) {
  const payins: any[] = data?.fc?.payins || [];
  const events: Array<{ when: string; what: string; who: string }> = [
    ...(data?.fc?.events || []).map((e: any) => ({ when: String(e.created_at), what: e.event_type, who: e.actor_role || '' })),
    ...(data?.ds?.events || []).map((e: any) => ({ when: String(e.created_at), what: `DISBURSEMENT_${e.event_type}`, who: e.actor_role || '' })),
  ].sort((a, b) => a.when.localeCompare(b.when));
  return (
    <div className="grid md:grid-cols-2 gap-4 text-xs">
      <div>
        <div className="font-bold mb-1">Lender pay-ins</div>
        {payins.length === 0 ? <div className="text-slate-500">No funding call yet.</div> : (
          <ul className="space-y-0.5">
            {payins.map((p) => (
              <li key={p.id}>Lender #{p.lender_id} • {rupees(String(p.amount_paise))} • <strong>{adminLabel(p.status)}</strong>
                {p.source_account_masked && <> • from {p.source_account_masked}</>}
                {p.must_clear_by && <> • clear by {formatIndiaDate(p.must_clear_by)}</>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <div className="font-bold mb-1">Audit trail</div>
        {events.length === 0 ? <div className="text-slate-500">No events.</div> : (
          <ul className="space-y-0.5">
            {events.map((e, i) => <li key={i}>{formatIndiaDate(e.when, { withTime: true })} • <StaffCode code={e.what} className="align-top" />{e.who && <> • {adminLabel(e.who)}</>}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
