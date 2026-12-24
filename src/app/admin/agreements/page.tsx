'use client';

import React, { useEffect, useState } from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatusBadge } from '@/components/admin/AdminComponents';
import { staffPost } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { ListPage, ListPager, ListTable, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Feedback, Fingerprint, Notice, RecordLink, Rupees, Sub, When } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatPersonName } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

function Agreements() {
  const list = useAdminList(LISTS.agreements, '/api/v1/admin/loan-operations', 'agreements');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Phase 70: only roles holding PUBLISH_AGREEMENT see the publish button (the server still enforces it).
  const [canPublish, setCanPublish] = useState(false);
  useEffect(() => {
    fetch('/api/v1/admin/me', { credentials: 'same-origin' })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((j) => setCanPublish(Boolean(j?.staff?.permissions?.includes('PUBLISH_AGREEMENT'))))
      .catch(() => setCanPublish(false));
  }, []);

  const publish = async (a: any) => {
    setBusy(String(a.id));
    setNotice(null);
    try {
      await staffPost(`/api/v1/agreements/${encodeURIComponent(String(a.id))}/publish`, {});
      setNotice({ ok: true, text: `${a.agreement_number} is published. The borrower and lenders can now accept it.` });
      list.reload();
    } catch (e) {
      setNotice({ ok: false, text: `Not published. ${friendlyErrorMessage(e)}` });
    } finally {
      setBusy(null);
    }
  };

  const columns: ListColumn<any>[] = [
    { key: 'number', header: 'Agreement', sort: 'number', cell: (a) => (<><div className="font-semibold text-[var(--bkc-ink)]">{a.agreement_number}</div><Sub>Version {a.current_version_number || 1}</Sub></>) },
    { key: 'borrower', header: 'Borrower', cell: (a) => (<><RecordLink href={recordLinks.borrower(String(a.borrower_id))}>{formatPersonName(a.borrower_name) || `Customer ${a.borrower_id}`}</RecordLink><Sub>Customer {a.borrower_id}</Sub></>) },
    { key: 'amount', header: 'Amount', sort: 'amount', align: 'right', cell: (a) => <Rupees paise={a.principal_amount_paise} className="font-semibold" /> },
    { key: 'accepted', header: 'Accepted', cell: (a) => (<><div>Borrower: {a.borrower_accepted ? 'yes' : 'not yet'}</div><Sub>Lenders: {a.accepted_lenders_count} of {a.participating_lenders_count}</Sub></>) },
    { key: 'ready', header: 'Ready to pay out', cell: (a) => (a.is_pre_disbursement_ready ? 'Yes (sandbox)' : 'No') },
    { key: 'status', header: 'Status', cell: (a) => <AdminStatusBadge status={a.status} /> },
    { key: 'hash', header: 'Document fingerprint', cell: (a) => <Fingerprint value={a.latest_version_hash} /> },
    { key: 'created', header: 'Created', sort: 'created', cell: (a) => <When at={a.created_at} /> },
    ...(canPublish ? [{ key: 'action', header: 'Action', align: 'right' as const, action: true, cell: (a: any) => (a.status === 'AGREEMENT_DRAFT' && canPublish
      ? <Button size="sm" className="whitespace-nowrap" isLoading={busy === String(a.id)} onClick={() => publish(a)}>Publish</Button> : null) }] : []),
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader title="Agreements" description="Check agreement documents, see who has accepted, and publish agreements for borrowers and lenders to accept." breadcrumbs={[{ label: 'Agreements' }]} />
      {list.data?.esignAndEscrowNotice && <Notice>{list.data.esignAndEscrowNotice}</Notice>}
      <Feedback notice={notice} />
      <ListToolbar list={list}><AdminCsvExportButton kind="agreements" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={columns} rowKey={(a) => String(a.id)} empty={{ title: 'No agreements yet', description: 'Create one on the "Ready to disburse" screen once the checker approves the loan.' }} />
      <ListPager list={list} />
    </div>
  );
}

export default function AdminAgreementsPage() {
  return <ListPage><Agreements /></ListPage>;
}
