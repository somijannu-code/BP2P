'use client';

import React from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatusBadge } from '@/components/admin/AdminComponents';
import { ListPage, ListPager, ListTable, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { RecordLink, Sub } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatIndiaDate, formatInrFromPaise, formatPersonName } from '@/lib/ui/format';
import { plainRecommendation } from '@/lib/underwriting/rule-plain';

const COLUMNS: ListColumn<any>[] = [
  { key: 'request', header: 'Request', sort: 'amount', cell: (q) => (<>
    <RecordLink href={recordLinks.loanRequest(q.id)}>{formatInrFromPaise(q.requested_amount_paise)} for {q.requested_tenure_months} months</RecordLink>
    <Sub>{q.loan_purpose}</Sub>
    <Sub>{q.reference_number} · {formatIndiaDate(q.created_at)}</Sub>
  </>) },
  { key: 'borrower', header: 'Borrower', cell: (q) => (<>
    <div className="font-medium text-[var(--bkc-ink)]">{formatPersonName(q.full_legal_name) || 'Name not on file'}</div>
    <Sub className="whitespace-nowrap">{q.pan_masked ? `PAN ${q.pan_masked}` : 'Identity not checked'}</Sub>
  </>) },
  { key: 'income', header: 'Income', cell: (q) => (<>
    <div>{q.income?.amountPaise ? `${formatInrFromPaise(q.income.amountPaise)} a month` : 'Not given'}</div>
    <div className={`text-xs ${q.income?.checked ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-300'}`}>
      {q.income?.checked ? 'Checked by staff' : q.income?.amountPaise ? 'Declared, not checked' : ''}
    </div>
  </>) },
  { key: 'policy', header: 'Policy check', cell: (q) => (<>
    <div>{plainRecommendation(q.assessment_recommendation)}</div>
    <Sub>EMIs {q.calculated_foir_bps ? `${(q.calculated_foir_bps / 100).toFixed(1)}% of income` : 'not worked out'}</Sub>
  </>) },
  { key: 'status', header: 'Status', sort: 'waiting', cell: (q) => <AdminStatusBadge status={q.status} /> },
];

/** The queue. Everything needed to decide, and the decision itself, is on /admin/underwriting/[requestId]. */
function Underwriting() {
  const list = useAdminList(LISTS.underwriting, '/api/v1/admin/underwriting', 'queue');
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Underwriting"
        description="Loan requests to review. Open one to read the documents, check the income and decide. One person recommends and a different person decides."
        breadcrumbs={[{ label: 'Underwriting' }]}
      />
      <ListToolbar list={list}><AdminCsvExportButton kind="loan-requests" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={COLUMNS} rowKey={(q) => String(q.id)} empty={{ title: 'No loan requests waiting', description: 'Requests appear here once a borrower sends them.' }} />
      <ListPager list={list} />
    </div>
  );
}

export default function AdminUnderwritingPage() {
  return <ListPage><Underwriting /></ListPage>;
}
