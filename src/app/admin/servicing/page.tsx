'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatCard, AdminStatusBadge, adminLabel } from '@/components/admin/AdminComponents';
import { LoanClosurePanel } from '@/components/admin/LoanClosurePanel';
import { CoolingOffExitPanel } from '@/components/admin/CoolingOffExitPanel';
import { WriteOffPanel } from '@/components/admin/WriteOffPanel';
import { ListPage, ListPager, ListTable, ListTabs, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Notice, RecordLink, Rupees, Sub, When } from '@/components/admin/list/cells';
import { DPD_BUCKET_LABELS, LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatInrFromPaise, formatPersonName } from '@/lib/ui/format';

const TABS = [{ key: 'loans', label: 'Loans' }, { key: 'installments', label: 'Instalments' }];

const borrower: ListColumn<any> = { key: 'borrower', header: 'Borrower', cell: (s) => (<><RecordLink href={recordLinks.borrower(String(s.borrower_id))}>{formatPersonName(s.borrower_name) || `Customer ${s.borrower_id}`}</RecordLink><Sub>Customer {s.borrower_id}</Sub></>) };
const agreement: ListColumn<any> = { key: 'agreement', header: 'Agreement', cell: (s) => <RecordLink href={recordLinks.agreement(s.agreement_number)}>{s.agreement_number}</RecordLink> };

const LOANS: ListColumn<any>[] = [
  agreement, borrower,
  { key: 'principal', header: 'Loan amount', sort: 'principal', align: 'right', cell: (s) => <Rupees paise={s.total_principal_paise} className="font-semibold" /> },
  { key: 'total', header: 'Total to repay', align: 'right', cell: (s) => <Rupees paise={s.total_repayable_paise} /> },
  { key: 'paid', header: 'Paid', align: 'right', cell: (s) => <Rupees paise={s.paid_total_paise} /> },
  { key: 'outstanding', header: 'Still to pay', sort: 'outstanding', align: 'right', cell: (s) => <Rupees paise={s.outstanding_total_paise} /> },
  { key: 'status', header: 'Status', cell: (s) => <AdminStatusBadge status={s.status} /> },
  { key: 'started', header: 'Started', sort: 'started', cell: (s) => <When at={s.created_at} /> },
];

const INSTALMENTS: ListColumn<any>[] = [
  { ...agreement, cell: (i) => (<><RecordLink href={recordLinks.agreement(i.agreement_number)}>{i.agreement_number}</RecordLink><Sub>Instalment {i.installment_number}</Sub></>) },
  borrower,
  { key: 'due', header: 'Due', sort: 'due', cell: (i) => <When at={i.due_date} /> },
  { key: 'amount', header: 'Amount', align: 'right', cell: (i) => <Rupees paise={i.total_installment_paise} className="font-semibold" /> },
  { key: 'outstanding', header: 'Still to pay', sort: 'outstanding', align: 'right', cell: (i) => <Rupees paise={i.outstanding_total_paise} /> },
  { key: 'late', header: 'How late', sort: 'late', cell: (i) => (i.dpd > 0 ? <><div className="whitespace-nowrap">{i.dpd} {i.dpd === 1 ? 'day' : 'days'}</div><Sub className="whitespace-nowrap">{DPD_BUCKET_LABELS[i.dpd_bucket]}</Sub></> : <Sub>Not late</Sub>) },
  { key: 'status', header: 'Status', cell: (i) => <AdminStatusBadge status={i.status} /> },
  { key: 'last', header: 'Last payment', cell: (i) => <When at={i.last_payment_date} /> },
];

function Repayments() {
  const view = useSearchParams().get('view') === 'installments' ? 'installments' : 'loans';
  // One hook per list keeps the figures on screen while switching; the key resets paging state between the two.
  return <RepaymentList key={view} view={view} />;
}

function RepaymentList({ view }: { view: 'loans' | 'installments' }) {
  const loans = view === 'loans';
  const list = useAdminList(loans ? LISTS.schedules : LISTS.installments, '/api/v1/admin/servicing', loans ? 'schedules' : 'installments', loans ? undefined : { view: 'installments' });
  const summary = list.data?.dashboard?.summary;
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Repayments" description="Repayment schedules and recorded payments, and closing loans that are fully repaid." breadcrumbs={[{ label: 'Repayments' }]} />
      <Notice>Sandbox: repayments here are simulated and no real money moves. Escrow bank: {adminLabel(list.data?.settlementTruthfulness?.escrowRailStatus || 'NOT_INTEGRATED').toLowerCase()}.</Notice>
      {summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <AdminStatCard label="Loans being repaid" value={summary.totalActiveSchedules || 0} />
          <AdminStatCard label="Total to be repaid" value={formatInrFromPaise(summary.totalActiveAgreementsPaise, { always: true })} />
          <AdminStatCard label="Paid so far (simulated)" value={formatInrFromPaise(summary.totalPaidPaise, { always: true })} />
          <AdminStatCard label="Open record problems" value={summary.totalOpenExceptions || 0} highlight={(summary.totalOpenExceptions || 0) > 0} />
        </div>
      )}
      <section aria-labelledby="repayment-list" className="space-y-4">
        <h2 id="repayment-list" className="text-lg font-semibold text-[var(--bkc-ink)]">{loans ? 'All loans' : 'All instalments'}</h2>
        <ListTabs label="What to show" tabs={TABS} current={view} />
        <ListToolbar list={list}><AdminCsvExportButton kind={loans ? 'repayment-schedules' : 'instalments'} {...list.exportProps} /></ListToolbar>
        <ListTable list={list} columns={loans ? LOANS : INSTALMENTS} rowKey={(r) => String(r.id)} empty={{ title: 'Nothing here yet', description: 'Repayment schedules start when a loan is paid out.' }} />
        <ListPager list={list} />
      </section>
      <LoanClosurePanel />
      <CoolingOffExitPanel />
      <WriteOffPanel />
    </div>
  );
}

export default function AdminServicingPage() {
  return <ListPage><Repayments /></ListPage>;
}
