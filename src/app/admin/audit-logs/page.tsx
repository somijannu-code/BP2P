'use client';

import React from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, StaffCode, adminLabel } from '@/components/admin/AdminComponents';
import { ListPage, ListPager, ListTable, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Sub, When } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';

const COLUMNS: ListColumn<any>[] = [
  { key: 'time', header: 'Time (India)', sort: 'recorded', cell: (l) => <When at={l.created_at} withTime /> },
  { key: 'actor', header: 'Done by', cell: (l) => (<><div>{l.actor_role ? adminLabel(l.actor_role) : 'Nobody signed in'}</div>{l.actor_id && <Sub>Sign-in {l.actor_id}</Sub>}</>) },
  { key: 'action', header: 'Action', cell: (l) => <span title={l.action_type}>{adminLabel(l.action_type)}</span> },
  { key: 'record', header: 'Record', cell: (l) => (<><div>{adminLabel(l.target_entity_type)}</div><Sub className="break-all">{l.target_entity_id}</Sub></>) },
  { key: 'details', header: 'Details', cell: (l) => (
    <details className="max-w-md">
      <summary className="cursor-pointer text-xs font-semibold text-[var(--bkc-primary)]">Show details</summary>
      <StaffCode code={l.action_type} className="mt-2 text-xs" />
      <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-xs text-[var(--bkc-muted)]">{JSON.stringify(l.details || {}, null, 2)}</pre>
    </details>
  ) },
];

function AuditLog() {
  const list = useAdminList(LISTS.audit, '/api/v1/admin/audit-logs', 'logs');
  return (
    <div className="space-y-5">
      <AdminPageHeader title="Audit log" description="Every recorded action on the platform. Personal identifiers are removed, and nobody can edit or delete an entry. Exports are recorded here too." breadcrumbs={[{ label: 'Audit log' }]} />
      <ListToolbar list={list}><AdminCsvExportButton kind="audit-logs" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={COLUMNS} rowKey={(l) => String(l.id)} empty={{ title: 'Nothing recorded yet', description: 'Entries appear here as people use the platform.' }} />
      <ListPager list={list} />
    </div>
  );
}

export default function AdminAuditLogsPage() {
  return <ListPage><AuditLog /></ListPage>;
}
