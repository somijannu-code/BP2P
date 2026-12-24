'use client';

import React from 'react';
import { OpenKycFileButton } from '@/components/documents/OpenKycFileButton';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatusBadge, adminLabel } from '@/components/admin/AdminComponents';
import { ListPage, ListPager, ListTable, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Fingerprint, Notice, RecordLink, Sub, When } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatPersonName, humanizeCode } from '@/lib/ui/format';

const SCAN: Record<string, string> = { CLEAN: 'Clean', INFECTED: 'Virus found', PENDING: 'Waiting', SKIPPED: 'Not scanned', QUARANTINED: 'Held back' };

const COLUMNS: ListColumn<any>[] = [
  { key: 'type', header: 'Document', sort: 'type', cell: (d) => (<>
    <div className="font-semibold text-[var(--bkc-ink)]">{humanizeCode(d.document_type)}</div>
    <Sub className="break-all">{d.file_name}</Sub>
  </>) },
  { key: 'customer', header: 'Customer', cell: (d) => (<>
    <RecordLink href={d.participant_type === 'BORROWER' ? recordLinks.borrower(d.participant_id) : recordLinks.lender(d.participant_id)}>{formatPersonName(d.customer_name) || `Customer ${d.participant_id}`}</RecordLink>
    <Sub>Customer {d.participant_id}</Sub>
  </>) },
  { key: 'uploaded', header: 'Uploaded', sort: 'uploaded', cell: (d) => <When at={d.created_at} withTime /> },
  { key: 'scan', header: 'Virus scan', cell: (d) => SCAN[d.malware_scan_status] || adminLabel(d.malware_scan_status) },
  { key: 'hash', header: 'File fingerprint', cell: (d) => <Fingerprint value={d.file_hash_sha256} /> },
  { key: 'status', header: 'Status', cell: (d) => <AdminStatusBadge status={d.verification_status} /> },
];

function Documents() {
  const list = useAdminList(LISTS.documents, '/api/v1/admin/documents', 'documents');
  const keys = list.data?.keyManagementStatus;
  const columns = list.data?.canOpenFiles
    ? [...COLUMNS, { key: 'file', header: 'File', align: 'right' as const, action: true, cell: (d: any) => <OpenKycFileButton documentId={d.id} hasStoredFile={d.has_stored_file} scanStatus={d.malware_scan_status} /> }]
    : COLUMNS;
  return (
    <div className="space-y-5">
      <AdminPageHeader title="Documents" description="Identity and financial documents customers uploaded. Every file you open is logged with your name." breadcrumbs={[{ label: 'Documents' }]} />
      {keys && !keys.isProductionReady && <Notice>Encryption keys: {adminLabel(keys.status)} ({adminLabel(keys.provider)}). Not ready for live use.</Notice>}
      <ListToolbar list={list}><AdminCsvExportButton kind="documents" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={columns} rowKey={(d) => String(d.id)} empty={{ title: 'No documents yet', description: 'Documents appear here once customers upload them.' }} />
      <ListPager list={list} />
    </div>
  );
}

export default function AdminDocumentsPage() {
  return <ListPage><Documents /></ListPage>;
}
