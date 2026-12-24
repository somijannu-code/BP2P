'use client';

import React, { useState } from 'react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { AdminPageHeader, AdminStatusBadge, adminLabel } from '@/components/admin/AdminComponents';
import { ListingPipeline } from '@/components/admin/ListingPipeline';
import { ListingDeadlineExtensionPanel } from '@/components/admin/ListingDeadlineExtensionPanel';
import { ReviewNoteBox } from '@/components/admin/ReviewNoteBox';
import { staffPost, useStaffViewer, viewerHasRole } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { ListPage, ListPager, ListTable, ListToolbar, type ListColumn } from '@/components/admin/list/AdminList';
import { useAdminList } from '@/components/admin/list/useAdminList';
import { Feedback, Rupees, Sub, When } from '@/components/admin/list/cells';
import { LISTS } from '@/lib/admin/lists/meta';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const PAUSE_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'] as const; // marketplace/listings/[id]/pause and /resume

function Listings({ version, reloadPipeline }: { version: number; reloadPipeline: () => void }) {
  const list = useAdminList(LISTS.listings, '/api/v1/admin/marketplace-oversight', 'listings', { v: String(version) });
  const canPause = viewerHasRole(useStaffViewer(), PAUSE_ROLES);
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // The reason typed here goes on the listing's record; nothing is written for the reviewer.
  const change = async (l: any, action: 'pause' | 'resume', reason: string) => {
    setNotice(null);
    try {
      await staffPost(`/api/v1/marketplace/listings/${encodeURIComponent(String(l.id))}/${action}`, { reason });
      setNotice({ ok: true, text: action === 'pause' ? `Listing ${l.id} is paused. Lenders cannot commit to it.` : `Listing ${l.id} is open again.` });
      setOpen(null);
      list.reload();
      reloadPipeline();
    } catch (e) {
      setNotice({ ok: false, text: `Listing ${l.id} was not changed. ${friendlyErrorMessage(e)}` });
    }
  };
  const step = (l: any): 'pause' | 'resume' | null => (l.status === 'ACTIVE' ? 'pause' : l.status === 'PAUSED' ? 'resume' : null);

  const columns: ListColumn<any>[] = [
    { key: 'listing', header: 'Listing', cell: (l) => (<><div className="whitespace-nowrap font-semibold text-[var(--bkc-ink)]">Listing {l.id}</div><Sub>{l.anonymized_borrower_code}{l.loan_request_reference ? ` · ${l.loan_request_reference}` : ''}</Sub></>) },
    { key: 'terms', header: 'Grade and terms', cell: (l) => (<><div>{adminLabel(String(l.risk_grade || '').startsWith('GRADE_') ? l.risk_grade : `GRADE_${l.risk_grade}`)}</div><Sub className="whitespace-nowrap">{l.tenure_months} months at {(l.interest_rate_bps / 100).toFixed(2)}%</Sub></>) },
    { key: 'amount', header: 'Loan amount', sort: 'amount', align: 'right', cell: (l) => <Rupees paise={l.target_principal_paise} className="font-semibold" /> },
    { key: 'remaining', header: 'Still to fund', sort: 'remaining', align: 'right', cell: (l) => (<><Rupees paise={l.remaining_principal_paise} /><Sub>Funded <Rupees paise={l.funded_principal_paise} /></Sub></>) },
    { key: 'lenders', header: 'Lenders', cell: (l) => (<><div className="whitespace-nowrap">{l.confirmed_lenders_count} confirmed</div>{l.pending_lenders_count > 0 && <Sub>{l.pending_lenders_count} not confirmed yet</Sub>}</>) },
    { key: 'closes', header: 'Closes', sort: 'closes', cell: (l) => <When at={l.expires_at} /> },
    { key: 'status', header: 'Status', cell: (l) => <AdminStatusBadge status={l.status} /> },
    ...(canPause ? [{ key: 'action', header: 'Action', align: 'right' as const, action: true, cell: (l: any) => (step(l)
      ? <Button size="sm" variant="outline" className="whitespace-nowrap" aria-expanded={open === String(l.id)} onClick={() => setOpen(open === String(l.id) ? null : String(l.id))}>{open === String(l.id) ? 'Close' : step(l) === 'pause' ? 'Pause' : 'Resume'}</Button> : null) }] : []),
  ];
  return (
    <section aria-labelledby="all-listings" className="space-y-4">
      <h2 id="all-listings" className="text-lg font-semibold text-[var(--bkc-ink)]">All listings</h2>
      <Feedback notice={notice} />
      <ListToolbar list={list}><AdminCsvExportButton kind="listings" {...list.exportProps} /></ListToolbar>
      <ListTable list={list} columns={columns} rowKey={(l) => String(l.id)}
        expanded={(l) => (open === String(l.id) && step(l) ? (
          <div className="max-w-xl">
            <ReviewNoteBox label="Reason" hint={step(l) === 'pause' ? 'Lenders cannot commit while a listing is paused. Existing commitments stay as they are.' : 'Lenders can commit again once the listing is open.'}
              actions={[{ label: step(l) === 'pause' ? 'Pause this listing' : 'Open this listing again', tone: step(l) === 'pause' ? 'danger' : 'primary', run: (reason) => change(l, step(l) as 'pause' | 'resume', reason) }]} />
          </div>
        ) : null)}
        empty={{ title: 'No listings yet', description: 'A listing appears here once an approved loan request is put on the marketplace.' }} />
      <ListPager list={list} />
    </section>
  );
}

function Marketplace() {
  const [version, setVersion] = useState(0);
  const [pipeline, setPipeline] = useState(0);
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Marketplace" description="List approved loans and supervise live listings. Lenders choose each loan themselves; nothing is matched or pooled automatically." breadcrumbs={[{ label: 'Marketplace' }]} />
      <ListingPipeline key={pipeline} onChanged={() => setVersion((v) => v + 1)} />
      <ListingDeadlineExtensionPanel />
      <Listings version={version} reloadPipeline={() => setPipeline((v) => v + 1)} />
    </div>
  );
}

export default function AdminMarketplaceOversightPage() {
  return <ListPage><Marketplace /></ListPage>;
}
