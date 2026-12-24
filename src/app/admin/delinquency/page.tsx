'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AdminErrorState, AdminLoadingSkeleton, AdminPageHeader, AdminStatCard } from '@/components/admin/AdminComponents';
import { CollectionsDistributionPanel } from '@/components/admin/CollectionsDistributionPanel';
import { PaymentHelpBanner } from '@/components/admin/PaymentHelpFlag';
import { JobRunPanel } from '@/components/admin/JobRunPanel';
import { MiniTable, Nothing, Section } from '@/components/admin/customer/CustomerSections';
import { RecordLink, Rupees } from '@/components/admin/list/cells';
import { staffGet, StaffApiError } from '@/components/admin/useStaffRole';
import { DPD_BUCKET_LABELS } from '@/lib/admin/lists/meta';
import { formatInrFromPaise } from '@/lib/ui/format';

const ORDER = Object.keys(DPD_BUCKET_LABELS);

export default function AdminDelinquencyPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const load = useCallback(() => {
    staffGet('/api/v1/admin/operations/stats')
      .then((j) => { setData(j.data.current); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  useEffect(load, [load]);

  const buckets: any[] = [...(data?.buckets || [])].sort((a, b) => ORDER.indexOf(b.bucket) - ORDER.indexOf(a.bucket));
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Overdue and collections"
        description="How much is overdue and for how long, and repayments waiting to be paid out to lenders. Follow up with borrowers on the overdue loan cases screen."
        breadcrumbs={[{ label: 'Overdue and collections' }]}
      />
      {/* Phase 70: payouts to lenders and the daily jobs show for the roles allowed to use them,
          even when the overdue figures cannot be loaded for this role. */}
      <PaymentHelpBanner />
      <CollectionsDistributionPanel />
      <JobRunPanel />
      {error ? <AdminErrorState title="Couldn't load the overdue figures" message={error.msg} forbidden={error.forbidden} onRetry={load} /> : !data ? <AdminLoadingSkeleton /> : (<>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <AdminStatCard label="Overdue loans" value={data.loans} subtext={data.loans > 0 ? `${data.unassigned} with nobody assigned` : 'None'} highlight={data.loans > 0} />
          <AdminStatCard label="Overdue amount" value={formatInrFromPaise(data.overduePaise, { always: true })} subtext={`${data.installmentsOverdue} ${data.installmentsOverdue === 1 ? 'instalment' : 'instalments'}`} />
          <AdminStatCard label="Instalments due today" value={data.installmentsDueToday} />
          <AdminStatCard label="Promises to pay" value={data.promises ? data.promises.OPEN : '—'} subtext={data.promises ? `Open now. ${data.promises.BROKEN} not kept, ${data.promises.KEPT} kept` : 'Needs a database update (migration 082)'} highlight={Boolean(data.promises?.BROKEN)} />
        </div>
        <Section title="By how late they are" action={<RecordLink href="/admin/servicing-cases">Open overdue loan cases</RecordLink>}>
          {buckets.length === 0 ? <Nothing>Nothing is overdue.</Nothing> : (
            <MiniTable label="Overdue loans by days late" head={['How late', ['Loans', 'right'], ['Overdue', 'right'], ['Principal still to repay', 'right']]} rows={buckets.map((b) => ({ key: b.bucket, cells: [
              <RecordLink key="l" href={`/admin/servicing-cases${b.bucket.startsWith('OVERDUE') ? `?late=${b.bucket}` : ''}`} className="whitespace-nowrap">{DPD_BUCKET_LABELS[b.bucket]}</RecordLink>, b.loans, <Rupees key="o" paise={b.overduePaise} />, <Rupees key="p" paise={b.principalPaise} />,
            ] }))} />
          )}
        </Section>
      </>)}
    </div>
  );
}
