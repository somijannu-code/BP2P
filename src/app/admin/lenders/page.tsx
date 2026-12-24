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
  { key: 'name', header: 'Lender', sort: 'name', cell: (l) => (<>
    <RecordLink href={recordLinks.lender(l.participantId)}>{formatPersonName(l.fullName)}</RecordLink>
    <Sub className="break-all">Customer {l.participantId} · {l.email}</Sub>
  </>) },
  { key: 'identity', header: 'Identity check', cell: (l) => (<><AdminStatusBadge status={l.kycStatus} /><Sub className="mt-1 whitespace-nowrap">{l.panMasked === 'UNVERIFIED' ? 'PAN not checked' : `PAN ${l.panMasked}`}</Sub></>) },
  { key: 'ca', header: 'Net-worth certificate', cell: (l) => (l.caCertVerificationStatus === 'UNVERIFIED' ? <Sub>None on file</Sub> : <AdminStatusBadge status={l.caCertVerificationStatus} />) },
  { key: 'committed', header: 'Committed', sort: 'committed', align: 'right', cell: (l) => <Rupees paise={l.committedPaise} /> },
  { key: 'outside', header: 'Declared elsewhere', align: 'right', cell: (l) => <Rupees paise={l.outsideExposurePaise} /> },
  { key: 'loans', header: 'Loans joined', align: 'right', cell: (l) => l.participationsCount },
  { key: 'flags', header: 'Open cases', align: 'right', cell: (l) => l.complianceFlagsCount },
  { key: 'joined', header: 'Joined', sort: 'joined', cell: (l) => <When at={l.registeredAt} /> },
  { key: 'account', header: 'Account', cell: (l) => <AdminStatusBadge status={l.participantStatus} /> },
];

function Lenders() {
  const list = useAdminList(LISTS.lenders, '/api/v1/admin/lenders', 'lenders');
  return (
    <div className="space-y-5">
      <AdminPageHeader title="Lenders" description="Find a lender and see their identity checks, lending limits, net-worth certificate, loans and notes. Personal numbers are masked." breadcrumbs={[{ label: 'Lenders' }]} />
      <ListToolbar list={list}><AdminCsvExportButton kind="lenders" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={COLUMNS} rowKey={(l) => l.participantId} empty={{ title: 'No lenders yet', description: 'Lenders appear here once they sign up.' }} />
      <ListPager list={list} />
    </div>
  );
}

export default function AdminLendersPage() {
  return <ListPage><Lenders /></ListPage>;
}
