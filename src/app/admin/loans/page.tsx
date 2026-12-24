'use client';

import React, { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatusBadge, plainCodesInText } from '@/components/admin/AdminComponents';
import { Button } from '@/components/ui/Button';
import { ListPage, ListPager, ListTable, ListTabs, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Notice, RecordLink, Rupees, Sub, When } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatPersonName } from '@/lib/ui/format';

const TABS = [{ key: 'agreements', label: 'Agreements' }, { key: 'readiness', label: 'Readiness checks' }];

function LenderShares({ shares }: { shares: any[] }) {
  if (shares.length === 0) return <p className="text-sm text-[var(--bkc-muted)]">No lender shares are recorded on this agreement.</p>;
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {shares.map((s) => (
        <li key={s.id} className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-3 text-sm">
          <RecordLink href={recordLinks.lender(String(s.lender_id))}>{formatPersonName(s.lender_name) || `Customer ${s.lender_id}`}</RecordLink>
          <div className="mt-1"><Rupees paise={s.committed_amount_paise} className="font-semibold" /> <span className="text-[var(--bkc-muted)]">({(Number(s.share_bps) / 100).toFixed(2)}%)</span></div>
          <Sub>Share of each EMI: <Rupees paise={s.monthly_emi_share_paise} /></Sub>
        </li>
      ))}
    </ul>
  );
}

function Agreements() {
  const list = useAdminList(LISTS.agreements, '/api/v1/admin/loan-operations', 'agreements');
  const [open, setOpen] = useState<string | null>(null);
  const columns: ListColumn<any>[] = [
    { key: 'number', header: 'Agreement', sort: 'number', cell: (a) => (<><div className="font-semibold text-[var(--bkc-ink)]">{a.agreement_number}</div><Sub>Version {a.current_version_number || 1}{a.loan_request_reference ? ` · ${a.loan_request_reference}` : ''}</Sub></>) },
    { key: 'borrower', header: 'Borrower', cell: (a) => (<><RecordLink href={recordLinks.borrower(String(a.borrower_id))}>{formatPersonName(a.borrower_name) || `Customer ${a.borrower_id}`}</RecordLink><Sub>Customer {a.borrower_id}</Sub></>) },
    { key: 'amount', header: 'Loan', sort: 'amount', cell: (a) => (<><Rupees paise={a.principal_amount_paise} className="font-semibold" /><Sub className="whitespace-nowrap">{a.tenure_months} months at {(a.interest_rate_bps / 100).toFixed(2)}%</Sub></>) },
    { key: 'accepted', header: 'Accepted', cell: (a) => (<><div>Borrower: {a.borrower_accepted ? 'yes' : 'not yet'}</div><Sub>Lenders: {a.accepted_lenders_count} of {a.participating_lenders_count}</Sub></>) },
    { key: 'status', header: 'Status', cell: (a) => <AdminStatusBadge status={a.status} /> },
    { key: 'created', header: 'Created', sort: 'created', cell: (a) => <When at={a.created_at} /> },
    { key: 'shares', header: 'Lender shares', align: 'right', action: true, cell: (a) => <Button size="sm" variant="outline" className="whitespace-nowrap" aria-expanded={open === String(a.id)} onClick={() => setOpen(open === String(a.id) ? null : String(a.id))}>{open === String(a.id) ? 'Hide' : 'Show'}</Button> },
  ];
  return (
    <>
      {list.data?.esignAndEscrowNotice && <Notice>{list.data.esignAndEscrowNotice}</Notice>}
      <ListToolbar list={list}><AdminCsvExportButton kind="agreements" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={columns} rowKey={(a) => String(a.id)}
        expanded={(a) => (open === String(a.id) ? <LenderShares shares={(list.data?.lenderParticipations || []).filter((s: any) => String(s.agreement_id) === String(a.id))} /> : null)}
        empty={{ title: 'No agreements yet', description: 'An agreement appears here once a checker approves the readiness check for a fully committed listing.' }} />
      <ListPager list={list} />
    </>
  );
}

const READINESS: ListColumn<any>[] = [
  { key: 'listing', header: 'Listing', cell: (e) => (e.marketplace_listing_id ? <><RecordLink href={recordLinks.listing(String(e.marketplace_listing_id))}>Listing {e.marketplace_listing_id}</RecordLink><Sub>{e.anonymized_borrower_code}</Sub></> : <Sub>No listing</Sub>) },
  { key: 'amount', header: 'Loan amount', sort: 'amount', align: 'right', cell: (e) => <Rupees paise={e.target_principal_paise} /> },
  { key: 'committed', header: 'Committed', align: 'right', cell: (e) => (<><Rupees paise={e.committed_principal_paise} /><Sub>{e.commitments_count} {e.commitments_count === 1 ? 'commitment' : 'commitments'}</Sub></>) },
  { key: 'status', header: 'Result', cell: (e) => <AdminStatusBadge status={e.readiness_status} /> },
  { key: 'problems', header: 'Problems found', cell: (e) => {
    const all: any[] = Array.isArray(e.blocker_reasons) ? e.blocker_reasons : [];
    return all.length === 0 ? <Sub>None</Sub> : <ul className="max-w-xs list-disc pl-4 text-xs">{all.slice(0, 3).map((b, i) => <li key={i}>{plainCodesInText(typeof b === 'string' ? b : b?.message || b?.reason || b?.code || '')}</li>)}{all.length > 3 && <li>and {all.length - 3} more</li>}</ul>;
  } },
  { key: 'people', header: 'Reviewed by', cell: (e) => (e.maker_label || e.checker_label ? <><div>{e.maker_label || 'No maker yet'}</div><Sub>Checker: {e.checker_label || 'not yet'}</Sub></> : <Sub>Not reviewed</Sub>) },
  { key: 'checked', header: 'Checked', sort: 'checked', cell: (e) => <When at={e.created_at} withTime /> },
];

function Readiness() {
  const list = useAdminList(LISTS.readiness, '/api/v1/admin/loan-operations', 'readinessEvaluations', { view: 'readiness' });
  return (
    <>
      <ListToolbar list={list}><AdminCsvExportButton kind="readiness-checks" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={READINESS} rowKey={(e) => String(e.id)} empty={{ title: 'No readiness checks yet', description: 'Checks appear here when staff review a listing on the "Ready to disburse" screen.' }} />
      <ListPager list={list} />
    </>
  );
}

function LoanOperations() {
  const view = useSearchParams().get('view') === 'readiness' ? 'readiness' : 'agreements';
  return (
    <div className="space-y-5">
      <AdminPageHeader title="Loan operations" description="Follow each loan from the readiness check to the signed agreement, with every lender's share." breadcrumbs={[{ label: 'Loan operations' }]} />
      <ListTabs label="What to show" tabs={TABS} current={view} />
      {view === 'readiness' ? <Readiness /> : <Agreements />}
    </div>
  );
}

export default function AdminLoanOperationsPage() {
  return <ListPage><LoanOperations /></ListPage>;
}
