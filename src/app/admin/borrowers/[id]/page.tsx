'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { KycRisk } from '@/components/admin/KycRisk';
import { useParams } from 'next/navigation';
import { AdminErrorState, AdminLoadingSkeleton, AdminPageHeader, AdminStatCard, AdminStatusBadge } from '@/components/admin/AdminComponents';
import { CustomerAccessControls } from '@/components/admin/CustomerAccessControls';
import { BorrowerIncomeCheck } from '@/components/admin/underwriting/BorrowerIncomeCheck';
import { Activity, Complaints, Documents, Facts, IdentityChecks, MiniTable, Notes, Nothing, Section, contactFacts } from '@/components/admin/customer/CustomerSections';
import { OpenKycFileButton } from '@/components/documents/OpenKycFileButton';
import { ListPage } from '@/components/admin/list/AdminList';
import { RecordLink, Rupees, Sub, When } from '@/components/admin/list/cells';
import { useStaffPermissions } from '@/components/admin/useStaffPermissions';
import { staffGet, StaffApiError } from '@/components/admin/useStaffRole';
import { DPD_BUCKET_LABELS } from '@/lib/admin/lists/meta';
import { recordLinks } from '@/lib/admin/record-links';
import { formatIndiaDate, formatInrFromPaise, formatPersonName, humanizeCode } from '@/lib/ui/format';

function BorrowerPage() {
  const id = String(useParams()?.id || '');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const { can } = useStaffPermissions();
  const load = useCallback(() => {
    staffGet(`/api/v1/admin/borrowers/${encodeURIComponent(id)}`)
      .then((j) => { setData(j); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, [id]);
  useEffect(load, [load]);

  if (error) return <div className="space-y-5"><AdminPageHeader title="Borrower" breadcrumbs={[{ label: 'Borrowers', href: '/admin/borrowers' }, { label: id }]} /><AdminErrorState title="Couldn't open this borrower" message={error.msg} forbidden={error.forbidden} onRetry={load} /></div>;
  if (!data) return <AdminLoadingSkeleton />;

  const b = data.borrower;
  const r = data.repayments;
  const kyc = data.onboardingHistory?.[0];
  const liveLoans = data.agreements.filter((a: any) => a.schedule_status === 'ACTIVE').length;
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={formatPersonName(b.fullName)}
        description={`Borrower, customer number ${b.participantId}, joined ${formatIndiaDate(b.registeredAt)}. Personal numbers are masked, and opening this page is recorded.`}
        badge={<AdminStatusBadge status={b.status} />}
        breadcrumbs={[{ label: 'Borrowers', href: '/admin/borrowers' }, { label: `Customer ${b.participantId}` }]}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <AdminStatCard label="Still to repay" value={formatInrFromPaise(r.outstandingPaise, { always: true })} subtext={`${liveLoans} ${liveLoans === 1 ? 'loan' : 'loans'} being repaid`} />
        <AdminStatCard label="Overdue" value={formatInrFromPaise(r.overduePaise, { always: true })} subtext={r.dpd > 0 ? `${r.dpd} ${r.dpd === 1 ? 'day' : 'days'} late` : 'Nothing late'} highlight={Number(r.overduePaise) > 0} />
        <AdminStatCard label="Next instalment" value={r.next ? formatInrFromPaise(r.next.amountPaise, { always: true }) : 'None'} subtext={r.next ? `Due ${formatIndiaDate(r.next.dueDate)}` : undefined} />
        <AdminStatCard label="Open complaints" value={data.complaints.open} subtext={`${data.complaints.total} in all`} highlight={data.complaints.open > 0} />
      </div>
      <CustomerAccessControls participantId={b.participantId} onChange={load} />
      <Section title="Identity and contact">
        <Facts items={[
          ['Legal name', b.nameChecked ? formatPersonName(b.fullName) : 'Not checked yet'],
          ['Identity check', <AdminStatusBadge key="k" status={kyc?.status || 'REGISTRATION_STARTED'} />],
          ['KYC risk', <KycRisk key="kr" risk={data.kycRisk} />],
          ['PAN (masked)', b.panMasked === 'UNVERIFIED' ? 'Not checked' : b.panMasked],
          ['Aadhaar (masked)', b.aadhaarMasked],
          ...contactFacts(data.contact),
          ['Work', [humanizeCode(b.profile.employmentType), b.profile.employerName].filter(Boolean).join(' at ') || 'Not given'],
          // Roles with the income check see these figures there, with the evidence.
          ...(can('VIEW_UNDERWRITING_QUEUE') ? [] : [
            ['Monthly income, checked by staff', Number(b.profile.verifiedMonthlyIncomePaise) > 0 ? <Rupees key="v" paise={b.profile.verifiedMonthlyIncomePaise} /> : 'Not checked yet'],
            ['Monthly income, stated by the borrower', Number(b.profile.declaredMonthlyIncomePaise || 0) > 0 ? <Rupees key="d" paise={b.profile.declaredMonthlyIncomePaise} /> : 'Not given'],
          ] as Array<[string, React.ReactNode]>),
          ['EMIs as a share of income', b.profile.foirBps ? `${(b.profile.foirBps / 100).toFixed(1)}%` : 'Not worked out'],
        ]} />
      </Section>
      {can('VIEW_UNDERWRITING_QUEUE') && <BorrowerIncomeCheck participantId={b.participantId} onChanged={load} />}
      <Section title="Loan requests" action={data.loanRequests.length > 0 ? <RecordLink href={`/admin/underwriting?borrower=${b.participantId}`}>Open in underwriting</RecordLink> : undefined}>
        {data.loanRequests.length === 0 ? <Nothing>No loan requests yet.</Nothing> : (
          <MiniTable label="Loan requests" head={['Request', ['Amount', 'right'], 'Purpose', 'Status', 'Listing', 'Created']} rows={data.loanRequests.map((q: any) => ({ key: String(q.id), cells: [
            <RecordLink key="l" href={recordLinks.loanRequest(q.id)} className="whitespace-nowrap">{q.reference_number}</RecordLink>, <><Rupees paise={q.requested_amount_paise} /><Sub>{q.requested_tenure_months} months</Sub></>, humanizeCode(q.loan_purpose) || q.loan_purpose,
            <AdminStatusBadge key="s" status={q.status} />, q.listing_id ? <><RecordLink href={recordLinks.listing(String(q.listing_id))} className="whitespace-nowrap">Listing {q.listing_id}</RecordLink><Sub>{humanizeCode(q.listing_status)}</Sub></> : <Sub>Not listed</Sub>, <When key="w" at={q.created_at} />,
          ] }))} />
        )}
      </Section>
      <Section title="Loans" action={data.agreements.length > 0 ? <RecordLink href={`/admin/servicing?borrower=${b.participantId}`}>Open in repayments</RecordLink> : undefined}>
        {data.agreements.length === 0 ? <Nothing>No loan agreements yet.</Nothing> : (
          <MiniTable label="Loans" head={['Agreement', ['Loan', 'right'], ['Paid', 'right'], ['Still to pay', 'right'], 'How late', 'Status']} rows={data.agreements.map((a: any) => ({ key: String(a.id), cells: [
            <RecordLink key="l" href={recordLinks.agreement(a.agreement_number)} className="whitespace-nowrap">{a.agreement_number}</RecordLink>, <><Rupees paise={a.principal_amount_paise} /><Sub className="whitespace-nowrap">{a.tenure_months} months at {(a.interest_rate_bps / 100).toFixed(2)}%</Sub></>,
            <Rupees key="p" paise={a.paid_total_paise} />, <Rupees key="o" paise={a.outstanding_total_paise} />, a.current_dpd > 0 ? <><div className="whitespace-nowrap">{a.current_dpd} days</div><Sub>{DPD_BUCKET_LABELS[a.dpd_bucket]}</Sub></> : <Sub>Not late</Sub>, <AdminStatusBadge key="s" status={a.status} />,
          ] }))} />
        )}
      </Section>
      <Section title="Latest repayments" action={data.recentPayments.length > 0 ? <RecordLink href={`/admin/servicing?view=installments&borrower=${b.participantId}`}>All instalments</RecordLink> : undefined}>
        {data.recentPayments.length === 0 ? <Nothing>No repayments recorded yet.</Nothing> : (
          <MiniTable label="Latest repayments" head={['Paid on', ['Amount', 'right'], 'For', 'Reference', 'Status']} rows={data.recentPayments.map((p: any) => ({ key: String(p.id), cells: [
            <When key="w" at={p.payment_date} />, <Rupees key="a" paise={p.amount_paise} />, <span key="f" className="whitespace-nowrap">{p.agreement_number}, instalment {p.installment_number}</span>, <span key="r" className="break-all text-xs">{p.payment_reference}</span>, <AdminStatusBadge key="s" status={p.status} />,
          ] }))} />
        )}
      </Section>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <IdentityChecks participantId={b.participantId} checks={data.kycHistory} />
        <Documents participantId={b.participantId} data={data} openFile={(d) => <OpenKycFileButton documentId={d.id} hasStoredFile={Boolean(d.has_stored_file)} scanStatus={d.malware_scan_status} />} />
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Complaints data={data} />
        <Notes api={`/api/v1/admin/borrowers/${encodeURIComponent(id)}`} notes={data.notes} canAdd={can('ADD_BORROWER_NOTE')} onAdded={load} />
      </div>
      <Activity participantId={b.participantId} />
    </div>
  );
}

export default function AdminBorrowerDetailPage() {
  return <ListPage><BorrowerPage /></ListPage>;
}
