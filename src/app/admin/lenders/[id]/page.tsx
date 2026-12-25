'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { KycRisk } from '@/components/admin/KycRisk';
import { useParams } from 'next/navigation';
import { AdminErrorState, AdminLoadingSkeleton, AdminPageHeader, AdminStatCard, AdminStatusBadge, adminLabel } from '@/components/admin/AdminComponents';
import { CustomerAccessControls } from '@/components/admin/CustomerAccessControls';
import { NomineeClaimFlag } from '@/components/admin/NomineeClaimFlag';
import { ReviewNoteBox } from '@/components/admin/ReviewNoteBox';
import { Activity, Complaints, Documents, Facts, IdentityChecks, MiniTable, Notes, Nothing, Section, contactFacts } from '@/components/admin/customer/CustomerSections';
import { OpenKycFileButton } from '@/components/documents/OpenKycFileButton';
import { ListPage } from '@/components/admin/list/AdminList';
import { Feedback, RecordLink, Rupees, Sub, When } from '@/components/admin/list/cells';
import { useStaffPermissions } from '@/components/admin/useStaffPermissions';
import { staffGet, staffPost, StaffApiError } from '@/components/admin/useStaffRole';
import { recordLinks } from '@/lib/admin/record-links';
import { formatIndiaDate, formatInrFromPaise, formatPersonName } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const LOAN_STATUS: Record<string, string> = { ON_TIME: 'On time', OVERDUE: 'Overdue', NPA: 'More than 90 days late', CLOSED: 'Closed', WRITTEN_OFF: 'Written off' };

function LenderPage() {
  const id = String(useParams()?.id || '');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const { can } = useStaffPermissions();
  const load = useCallback(() => {
    staffGet(`/api/v1/admin/lenders/${encodeURIComponent(id)}`)
      .then((j) => { setData(j); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, [id]);
  useEffect(load, [load]);

  // Maker recommends and a different checker decides; both write their own note.
  const certificateStep = async (caseId: string, step: 'RECOMMEND_APPROVE' | 'RECOMMEND_REJECT' | 'APPROVED' | 'REJECTED', notes: string) => {
    setNotice(null);
    const maker = step === 'RECOMMEND_APPROVE' || step === 'RECOMMEND_REJECT';
    try {
      if (maker) await staffPost(`/api/v1/operations/ca-certifications/${caseId}/maker-review`, { recommendation: step, notes });
      else await staffPost(`/api/v1/operations/ca-certifications/${caseId}/checker-decision`, { decision: step, notes });
      setNotice({ ok: true, text: maker ? 'Recommendation saved. A different person (checker) decides next.' : step === 'APPROVED' ? 'Certificate approved. The lender\'s higher limit now applies.' : 'Certificate rejected.' });
      load();
    } catch (e) {
      setNotice({ ok: false, text: friendlyErrorMessage(e) });
    }
  };

  if (error) return <div className="space-y-5"><AdminPageHeader title="Lender" breadcrumbs={[{ label: 'Lenders', href: '/admin/lenders' }, { label: id }]} /><AdminErrorState title="Couldn't open this lender" message={error.msg} forbidden={error.forbidden} onRetry={load} /></div>;
  if (!data) return <AdminLoadingSkeleton />;

  const l = data.lender;
  const exp = data.exposure;
  const p = data.portfolio;
  const loans: any[] = [...p.active, ...p.closed];
  const kyc = data.kycHistory || [];
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={formatPersonName(l.fullName)}
        description={`${adminLabel(l.participantType)}, customer number ${l.participantId}, joined ${formatIndiaDate(l.registeredAt)}. Personal numbers are masked, and opening this page is recorded.`}
        badge={<AdminStatusBadge status={l.status} />}
        breadcrumbs={[{ label: 'Lenders', href: '/admin/lenders' }, { label: `Customer ${l.participantId}` }]}
      />
      <NomineeClaimFlag lenderId={l.participantId} />
      <Feedback notice={notice} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <AdminStatCard label="Lent out now" value={formatInrFromPaise(p.totals.outstandingPrincipalPaise, { always: true })} subtext={`${p.active.length} open ${p.active.length === 1 ? 'loan' : 'loans'}`} />
        <AdminStatCard label="Received back" value={formatInrFromPaise((BigInt(p.totals.principalReceivedPaise) + BigInt(p.totals.interestReceivedPaise)).toString(), { always: true })} subtext={`Interest ${formatInrFromPaise(p.totals.interestReceivedPaise, { always: true })}`} />
        <AdminStatCard label="More than 90 days late" value={formatInrFromPaise(p.totals.npaOutstandingPaise, { always: true })} subtext={`Written off ${formatInrFromPaise(p.totals.writtenOffPaise, { always: true })}`} highlight={Number(p.totals.npaOutstandingPaise) > 0} />
        <AdminStatCard label="Open complaints" value={data.complaints.open} subtext={`${data.complaints.total} in all`} highlight={data.complaints.open > 0} />
      </div>
      <CustomerAccessControls participantId={l.participantId} onChange={load} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Section title="Identity and contact">
          <Facts items={[
            ['Legal name', l.nameChecked ? formatPersonName(l.fullName) : 'Not checked yet'],
            ['KYC risk', <KycRisk key="kr" risk={data.kycRisk} />],
            ['PAN (masked)', l.panMasked === 'UNVERIFIED' ? 'Not checked' : l.panMasked],
            ['Aadhaar (masked)', l.aadhaarMasked],
            ...contactFacts(data.contact),
            ['Nominee', l.nomineeName || 'Not named'],
            ['Bank account', data.bankAccounts.length === 0 ? 'None on file' : data.bankAccounts.map((b: any) => <span key={b.id} className="block">{b.account_number_masked} · {b.bank_name || b.ifsc_code}{b.is_penny_drop_verified ? ' (checked)' : ' (not checked)'}</span>)],
          ]} />
        </Section>
        <Section title="Lending limit, all P2P platforms together">
          <Facts items={[
            ['Limit that applies', <Rupees key="a" paise={exp.applicableCapPaise} />],
            ['Used now', <Rupees key="u" paise={exp.totalCurrentP2pExposurePaise} />],
            ['Room left', <Rupees key="r" paise={exp.remainingExposureHeadroomPaise} className="font-semibold" />],
            ['Net-worth certificate', exp.hasValidCaNetWorthCert ? 'Valid' : l.caCertVerificationStatus === 'UNVERIFIED' ? 'None on file' : adminLabel(l.caCertVerificationStatus)],
          ]} />
        </Section>
      </div>
      <Section title="Net-worth certificates">
        {data.caCertificationCases.length === 0 ? <Nothing>No certificate has been sent for checking.</Nothing> : (
          <ul className="divide-y divide-[var(--bkc-rule)]">
            {data.caCertificationCases.map((c: any) => (
              <li key={c.id} className="space-y-3 py-3 first:pt-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="text-sm">
                    <div className="font-semibold">Net worth <Rupees paise={c.ca_certified_net_worth_paise} /></div>
                    <Sub>UDIN {c.ca_udin} · CA membership {c.ca_membership_number}</Sub>
                    <Sub>{c.maker_label ? `Reviewed by ${c.maker_label}` : 'Not reviewed yet'}{c.checker_label ? `, decided by ${c.checker_label}` : ''}</Sub>
                  </div>
                  <AdminStatusBadge status={c.status} />
                </div>
                {c.status === 'PENDING_MAKER' && can('SUBMIT_CA_CERT_MAKER') && (
                  <ReviewNoteBox
                    hint="Check the UDIN and the certificate. A different person (checker) decides."
                    actions={[
                      { label: 'Recommend reject', tone: 'danger', run: (n) => certificateStep(String(c.id), 'RECOMMEND_REJECT', n) },
                      { label: 'Recommend approval', tone: 'primary', run: (n) => certificateStep(String(c.id), 'RECOMMEND_APPROVE', n) },
                    ]}
                  />
                )}
                {c.status === 'PENDING_CHECKER' && can('DECIDE_CA_CERT_CHECKER') && (
                  <ReviewNoteBox
                    hint="The maker has reviewed this. You must be a different person to decide."
                    actions={[
                      { label: 'Reject', tone: 'danger', run: (n) => certificateStep(String(c.id), 'REJECTED', n) },
                      { label: 'Approve', tone: 'primary', run: (n) => certificateStep(String(c.id), 'APPROVED', n) },
                    ]}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Commitments" action={data.commitmentTotals.total > 0 ? <RecordLink href={`/admin/commitments?lender=${l.participantId}`}>All {data.commitmentTotals.total} commitments</RecordLink> : undefined}>
        {data.commitments.length === 0 ? <Nothing>No commitments yet.</Nothing> : (<>
          <p className="text-sm text-[var(--bkc-body)]">Committed and not withdrawn: <Rupees paise={data.commitmentTotals.committed_paise} className="font-semibold" /></p>
          <MiniTable label="Latest commitments" head={['Listing', ['Amount', 'right'], 'Status', 'Made']} rows={data.commitments.map((c: any) => ({ key: String(c.id), cells: [
            <><RecordLink href={recordLinks.listing(String(c.marketplace_listing_id))} className="whitespace-nowrap">Listing {c.marketplace_listing_id}</RecordLink><Sub>{c.anonymized_borrower_code}</Sub></>, <Rupees key="a" paise={c.commitment_amount_paise} />, <AdminStatusBadge key="s" status={c.status} />, <When key="w" at={c.created_at} />,
          ] }))} />
        </>)}
      </Section>
      <Section title="Loans" action={data.agreementsJoined > 0 ? <RecordLink href={`/admin/loans?lender=${l.participantId}`}>All {data.agreementsJoined} agreements</RecordLink> : undefined}>
        {loans.length === 0 ? <Nothing>None of this lender&apos;s loans has been paid out yet.</Nothing> : (
          <MiniTable label="Loans" head={['Agreement', ['Lent', 'right'], ['Received', 'right'], ['Waiting to be paid out', 'right'], ['Principal still out', 'right'], 'Status']} rows={loans.slice(0, 25).map((x) => ({ key: x.participationId, cells: [
            <RecordLink key="l" href={recordLinks.agreement(x.agreementNumber)} className="whitespace-nowrap">{x.agreementNumber}</RecordLink>, <Rupees key="a" paise={x.principalLentPaise} />, <Rupees key="b" paise={x.totalReceivedPaise} />, <Rupees key="c" paise={x.awaitingPayoutPaise} />, <Rupees key="d" paise={x.outstandingPrincipalPaise} />,
            <><span className="whitespace-nowrap">{LOAN_STATUS[x.status] || adminLabel(x.status)}</span>{x.dpd > 0 && <Sub>{x.dpd} days late</Sub>}</>,
          ] }))} />
        )}
        {loans.length > 25 && <Sub>Showing 25 of {loans.length} paid-out loans. The totals above cover all of them.</Sub>}
      </Section>
      {!data.complianceFlagsRestricted && (
        <Section title="Compliance cases" action={<RecordLink href="/admin/compliance">Open the compliance centre</RecordLink>}>
          {data.complianceFlags.length === 0 ? <Nothing>No compliance cases.</Nothing> : (
            <MiniTable label="Compliance cases" head={['Case', 'Priority', 'Status', 'Opened']} rows={data.complianceFlags.map((c: any) => ({ key: String(c.id), cells: [adminLabel(c.case_type), adminLabel(c.priority), <AdminStatusBadge key="s" status={c.status} />, <When key="w" at={c.created_at} />] }))} />
          )}
        </Section>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <IdentityChecks participantId={l.participantId} checks={kyc} />
        <Documents participantId={l.participantId} data={data} openFile={(d) => <OpenKycFileButton documentId={d.id} hasStoredFile={Boolean(d.has_stored_file)} scanStatus={d.malware_scan_status} />} />
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Complaints data={data} />
        <Notes api={`/api/v1/admin/lenders/${encodeURIComponent(id)}`} notes={data.notes} canAdd={can('ADD_LENDER_NOTE')} onAdded={load} />
      </div>
      <Activity participantId={l.participantId} />
    </div>
  );
}

export default function AdminLenderDetailPage() {
  return <ListPage><LenderPage /></ListPage>;
}
