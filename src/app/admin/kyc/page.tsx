'use client';

import React, { useState } from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatusBadge, adminLabel } from '@/components/admin/AdminComponents';
import { IdentityWorkflowRunsTable } from '@/components/admin/IdentityWorkflowRunsTable';
import { ReviewNoteBox } from '@/components/admin/ReviewNoteBox';
import { useStaffPermissions } from '@/components/admin/useStaffPermissions';
import { staffPost } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { ListPage, ListPager, ListTable, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Feedback, Notice, RecordLink, Sub, When } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatPersonName } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const DONE: Record<string, string> = { ASSIGN: 'Assigned to you', MAKER_RECOMMEND: 'Recommendation saved. A different person decides', CHECKER_DECIDE: 'Decision saved' };

function DocChecks({ c }: { c: any }) {
  const d = c.identityDocChecks?.digilocker;
  const s = c.identityDocChecks?.selfie;
  return (<>
    {d && <Sub>DigiLocker Aadhaar: {d.status === 'RETRIEVED' ? `fetched (XXXX ${d.aadhaarLast4})` : `${adminLabel(d.status)}${d.failureCode ? ` (${d.failureCode})` : ''}`}</Sub>}
    {s && (
      <Sub>
        Selfie: liveness {adminLabel(s.liveness)}{s.livenessScore !== null ? ` (${s.livenessScore})` : ''}, face match {adminLabel(s.face)}{s.faceScore !== null ? ` (${s.faceScore})` : ''}{s.failureCode ? ` · ${s.failureCode}` : ''}
      </Sub>
    )}
  </>);
}

function IdentityChecks() {
  const list = useAdminList(LISTS.kyc, '/api/v1/admin/kyc', 'cases');
  const { can } = useStaffPermissions();
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const canReview = can('ASSIGN_KYC_CASE') || can('RECOMMEND_KYC_CASE') || can('DECIDE_KYC_CASE');

  // Phase 66: every maker recommendation and checker decision carries the reviewer's own reason.
  const act = async (caseId: string, body: Record<string, unknown>) => {
    setNotice(null);
    try {
      await staffPost('/api/v1/admin/kyc', { caseId, ...body });
      setNotice({ ok: true, text: `${DONE[String(body.action)] || 'Saved'}.` });
      setOpen(null);
      list.reload();
    } catch (e) {
      setNotice({ ok: false, text: friendlyErrorMessage(e) });
    }
  };

  const columns: ListColumn<any>[] = [
    { key: 'customer', header: 'Customer', cell: (c) => (<>
      <RecordLink href={c.participant_type === 'BORROWER' ? recordLinks.borrower(String(c.participant_id)) : recordLinks.lender(String(c.participant_id))}>{formatPersonName(c.customer_name) || `Customer ${c.participant_id}`}</RecordLink>
      <Sub className="break-all">Customer {c.participant_id} · {c.email}</Sub>
    </>) },
    { key: 'check', header: 'Check', cell: (c) => (<><div className="whitespace-nowrap">{adminLabel(c.verification_type)}</div><Sub className="whitespace-nowrap">{c.input_identifier_masked}</Sub></>) },
    { key: 'how', header: 'How it was checked', cell: (c) => (<><div title={c.provider_name}>{adminLabel(c.verificationMode)}</div><DocChecks c={c} /></>) },
    { key: 'status', header: 'Result', sort: 'waiting', cell: (c) => <AdminStatusBadge status={c.status} /> },
    { key: 'started', header: 'Started', sort: 'started', cell: (c) => <When at={c.created_at} /> },
    { key: 'updated', header: 'Last updated', sort: 'updated', cell: (c) => <When at={c.updated_at} /> },
    ...(canReview ? [{ key: 'review', header: 'Review', align: 'right' as const, action: true, cell: (c: any) => (
      <Button size="sm" variant="outline" className="whitespace-nowrap" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? 'Close' : 'Review'}</Button>
    ) }] : []),
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader title="Identity checks" description="Review identity checks. A maker recommends and a different checker decides. In the sandbox, provider checks are simulated and live calls are off." breadcrumbs={[{ label: 'Identity checks' }]} />
      {list.data?.providerNotice && <Notice>{list.data.providerNotice}</Notice>}
      <Feedback notice={notice} />
      <ListToolbar list={list}><AdminCsvExportButton kind="identity-checks" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={columns} rowKey={(c) => String(c.id)}
        expanded={(c) => (open === c.id ? (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-2 text-sm">
              {c.maker_notes && <p><span className="font-semibold">Maker&apos;s note:</span> {c.maker_notes}</p>}
              {c.checker_notes && <p><span className="font-semibold">Checker&apos;s note:</span> {c.checker_notes}</p>}
              {!c.maker_notes && !c.checker_notes && <p className="text-[var(--bkc-muted)]">Nobody has written a note on this check yet.</p>}
              {can('ASSIGN_KYC_CASE') && <Button size="sm" variant="outline" onClick={() => act(c.id, { action: 'ASSIGN' })}>Assign to me</Button>}
            </div>
            <div className="space-y-5">
              {can('RECOMMEND_KYC_CASE') && (
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold">Recommend (maker)</h3>
                  <ReviewNoteBox label="Maker's reason" hint="A different person decides." actions={[
                    { label: 'Recommend rejection', tone: 'danger', run: (n) => act(c.id, { action: 'MAKER_RECOMMEND', recommendation: 'REJECT', notes: n }) },
                    { label: 'Recommend approval', tone: 'primary', run: (n) => act(c.id, { action: 'MAKER_RECOMMEND', recommendation: 'APPROVE', notes: n }) },
                  ]} />
                </div>
              )}
              {can('DECIDE_KYC_CASE') && (
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold">Decide (checker)</h3>
                  <ReviewNoteBox label="Checker's reason" hint="You must be a different person from the maker." actions={[
                    { label: 'Reject', tone: 'danger', run: (n) => act(c.id, { action: 'CHECKER_DECIDE', decision: 'REJECTED', notes: n }) },
                    { label: 'Approve', tone: 'primary', run: (n) => act(c.id, { action: 'CHECKER_DECIDE', decision: 'APPROVED', notes: n }) },
                  ]} />
                </div>
              )}
            </div>
          </div>
        ) : null)}
        empty={{ title: 'No identity checks yet', description: 'Checks appear here as customers go through onboarding.' }} />
      <ListPager list={list} />
      <IdentityWorkflowRunsTable />
    </div>
  );
}

export default function AdminKycOperationsPage() {
  return <ListPage><IdentityChecks /></ListPage>;
}
