'use client';

import React from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatusBadge } from '@/components/admin/AdminComponents';
import { ListPage, ListPager, ListTable, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { RecordLink, Rupees, Sub, When } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatPersonName } from '@/lib/ui/format';

const COLUMNS: ListColumn<any>[] = [
  { key: 'name', header: 'Borrower', sort: 'name', cell: (b) => (<>
    <RecordLink href={recordLinks.borrower(b.participantId)}>{formatPersonName(b.fullName)}</RecordLink>
    <Sub className="break-all">Customer {b.participantId} · {b.email}</Sub>
  </>) },
  { key: 'identity', header: 'Identity check', cell: (b) => (<><AdminStatusBadge status={b.kycStatus} /><Sub className="mt-1 whitespace-nowrap">{b.panMasked === 'UNVERIFIED' ? 'PAN not checked' : `PAN ${b.panMasked}`}</Sub></>) },
  { key: 'mobile', header: 'Mobile', cell: (b) => <span className="whitespace-nowrap">{b.mobileMasked}</span> },
  { key: 'income', header: 'Monthly income', cell: (b) => (
    Number(b.verifiedMonthlyIncomePaise) > 0 ? <><Rupees paise={b.verifiedMonthlyIncomePaise} /><Sub>Checked by staff</Sub></>
      : Number(b.declaredMonthlyIncomePaise || 0) > 0 ? <><Rupees paise={b.declaredMonthlyIncomePaise} /><Sub>Declared, not checked</Sub></>
      : <Sub>Not given</Sub>
  ) },
  { key: 'requests', header: 'Loan requests', sort: 'requests', align: 'right', cell: (b) => b.loanRequestsCount },
  { key: 'complaints', header: 'Open complaints', align: 'right', cell: (b) => b.openGrievancesCount },
  { key: 'joined', header: 'Joined', sort: 'joined', cell: (b) => <When at={b.registeredAt} /> },
  { key: 'account', header: 'Account', cell: (b) => <AdminStatusBadge status={b.participantStatus} /> },
];

function Borrowers() {
  const list = useAdminList(LISTS.borrowers, '/api/v1/admin/borrowers', 'borrowers');
  return (
    <div className="space-y-5">
      <AdminPageHeader title="Borrowers" description="Find a borrower and see their identity checks, loans, repayments, documents and notes. Personal numbers are masked." breadcrumbs={[{ label: 'Borrowers' }]} />
      <ListToolbar list={list}><AdminCsvExportButton kind="borrowers" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={COLUMNS} rowKey={(b) => b.participantId} empty={{ title: 'No borrowers yet', description: 'Borrowers appear here once they sign up.' }} />
      <ListPager list={list} />
    </div>
  );
}

export default function AdminBorrowersPage() {
  return <ListPage><Borrowers /></ListPage>;
}
