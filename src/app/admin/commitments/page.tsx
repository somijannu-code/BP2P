'use client';

import React from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatusBadge } from '@/components/admin/AdminComponents';
import { ListPage, ListPager, ListTable, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Fingerprint, RecordLink, Rupees, Sub, When } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatPersonName } from '@/lib/ui/format';

const COLUMNS: ListColumn<any>[] = [
  { key: 'lender', header: 'Lender', cell: (c) => (<>
    <RecordLink href={recordLinks.lender(c.lender_id)}>{formatPersonName(c.lender_name) || `Customer ${c.lender_id}`}</RecordLink>
    <Sub>Customer {c.lender_id}</Sub>
  </>) },
  { key: 'listing', header: 'Listing chosen', cell: (c) => (<>
    <RecordLink href={recordLinks.listing(String(c.marketplace_listing_id))}>Listing {c.marketplace_listing_id}</RecordLink>
    <Sub>{c.anonymized_borrower_code}</Sub>
  </>) },
  { key: 'amount', header: 'Amount', sort: 'amount', align: 'right', cell: (c) => <Rupees paise={c.commitment_amount_paise} className="font-semibold" /> },
  { key: 'status', header: 'Status', cell: (c) => <AdminStatusBadge status={c.status} /> },
  { key: 'made', header: 'Made', sort: 'made', cell: (c) => <When at={c.created_at} withTime /> },
  { key: 'consent', header: 'Consent record', cell: (c) => (c.consent_hash ? <Fingerprint value={c.consent_hash} /> : <Sub>Not confirmed yet</Sub>) },
];

function Commitments() {
  const list = useAdminList(LISTS.commitments, '/api/v1/admin/marketplace-oversight', 'commitments', { view: 'commitments' });
  return (
    <div className="space-y-5">
      <AdminPageHeader title="Lender commitments" description="Every commitment a lender made, the listing they chose and the consent record. Read only: staff cannot create or change commitments." breadcrumbs={[{ label: 'Lender commitments' }]} />
      <ListToolbar list={list}><AdminCsvExportButton kind="commitments" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={COLUMNS} rowKey={(c) => String(c.id)} empty={{ title: 'No commitments yet', description: 'A commitment appears here when a lender chooses a listing and confirms the amount.' }} />
      <ListPager list={list} />
    </div>
  );
}

export default function AdminCommitmentsPage() {
  return <ListPage><Commitments /></ListPage>;
}
