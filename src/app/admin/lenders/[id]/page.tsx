'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
  adminLabel,
} from '@/components/admin/AdminComponents';
import { OpenKycFileButton } from '@/components/documents/OpenKycFileButton';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { ReviewNoteBox } from '@/components/admin/ReviewNoteBox';
import { useStaffPermissions } from '@/components/admin/useStaffPermissions';
import { formatInr, formatIndiaDate } from '@/lib/ui/format';

export default function AdminLenderDetailPage() {
  const params = useParams();
  const id = String(params?.id || '');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [noteText, setNoteText] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const { can } = useStaffPermissions();

  const loadRequest = useCallback(() => {
    fetch(`/api/v1/admin/lenders/${id}`, { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setData(j);
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, [id]);
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    return loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    if (id) loadRequest();
  }, [id, loadRequest]);

  // Maker recommends and a different checker decides; both write their own note.
  const handleCaAction = async (caseId: string, step: 'RECOMMEND_APPROVE' | 'RECOMMEND_REJECT' | 'APPROVED' | 'REJECTED', notes: string) => {
    setActionMsg(null);
    const isMaker = step === 'RECOMMEND_APPROVE' || step === 'RECOMMEND_REJECT';
    const endpoint = isMaker
      ? `/api/v1/operations/ca-certifications/${caseId}/maker-review`
      : `/api/v1/operations/ca-certifications/${caseId}/checker-decision`;
    const body = isMaker ? { recommendation: step, notes } : { decision: step, notes };
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
    const j = await res.json().catch(() => ({}));
    const done: Record<string, string> = {
      RECOMMEND_APPROVE: 'Recommendation saved. A different person (checker) decides next.',
      RECOMMEND_REJECT: 'Recommendation saved. A different person (checker) decides next.',
      APPROVED: 'Certificate approved. The lender\'s higher limit now applies.',
      REJECTED: 'Certificate rejected.',
    };
    setActionMsg(res.ok && j.success ? done[step] : friendlyErrorMessage(new Error(j.error || `HTTP ${res.status}`)));
    load();
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/v1/admin/lenders/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ noteText }),
    });
    const j = await res.json();
    if (res.ok && j.success) {
      setNoteText('');
      setActionMsg('Operational note saved.');
      load();
    } else {
      setActionMsg(`Note error: ${j.error}`);
    }
  };

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Not found'} forbidden={error?.forbidden} onRetry={load} />;
  }

  const l = data.lender;
  const exp = data.exposure;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={`${l.fullName} (#${l.participantId})`}
        description="Investment limits, net-worth certificate review (maker and checker must be different people), commitments and notes."
        badge={<AdminStatusBadge status={l.caCertVerificationStatus} />}
        breadcrumbs={[{ label: 'Lenders', href: '/admin/lenders' }, { label: `#${l.participantId}` }]}
      />

      {actionMsg && (
        <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-200">
          {actionMsg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <h3 className="font-bold text-slate-900 dark:text-white">Investment-limit headroom (across all P2P platforms)</h3>
          <div>Applicable Cap: <strong>{formatInr(Number(exp.applicableCapPaise) / 100)}</strong></div>
          <div>Current Total Exposure: {formatInr(Number(exp.totalCurrentP2pExposurePaise) / 100)}</div>
          <div>Remaining Headroom: <strong className="text-emerald-600">{formatInr(Number(exp.remainingExposureHeadroomPaise) / 100)}</strong></div>
          <div>CA Net-Worth Valid: {String(exp.hasValidCaNetWorthCert)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <h3 className="font-bold text-slate-900 dark:text-white">Commitments &amp; Participations</h3>
          <div>Commitments recorded: {(data.commitments || []).length}</div>
          <div>Active participations: {(data.activeInvestments || []).length}</div>
          <div>Repayment attributions (Simulated): {(data.repaymentHistory || []).length}</div>
          <div>Bank accounts verified: {(data.bankAccounts || []).filter((b: any) => b.is_penny_drop_verified).length}</div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
        <h3 className="font-bold text-slate-900 dark:text-white">Uploaded Documents</h3>
        {data.documentsAccessRestricted ? (
          <p className="text-amber-700 dark:text-amber-300">Documents are hidden because your role can&apos;t view customer documents.</p>
        ) : (data.documents || []).length === 0 ? (
          <p className="text-slate-500">No documents uploaded by this lender yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-3 py-2">Document</th>
                  <th className="px-3 py-2">Digest</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">File</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.documents.map((d: any) => (
                  <tr key={d.id}>
                    <td className="px-3 py-2">
                      <div className="font-semibold">{adminLabel(d.document_type)}</div>
                      <div className="text-slate-500">{d.file_name}</div>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-500">{String(d.file_hash_sha256 || '').slice(0, 14)}…</td>
                    <td className="px-3 py-2"><AdminStatusBadge status={d.verification_status} /></td>
                    <td className="px-3 py-2 text-right">
                      <OpenKycFileButton documentId={d.id} hasStoredFile={Boolean(d.has_stored_file)} scanStatus={d.malware_scan_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
        <h3 className="font-bold text-slate-900 dark:text-white">CA Net-Worth Certification Cases (Maker-Checker Protected)</h3>
        {(data.caCertificationCases || []).length === 0 ? (
          <p className="text-slate-500">No CA Net-Worth verification cases submitted.</p>
        ) : (
          <div className="space-y-2">
            {data.caCertificationCases.map((c: any) => (
              <div key={c.id} className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono font-bold">UDIN: {c.ca_udin} • Net Worth: {formatInr(Number(c.ca_certified_net_worth_paise) / 100)}</div>
                  <div className="text-xs text-slate-500">Status: <AdminStatusBadge status={c.status} /> • Submitted by {c.submitter_label || c.maker_label || '-'}{c.checker_label ? ` • Checker: ${c.checker_label}` : ''}</div>
                </div>
                {c.status === 'PENDING_MAKER' && can('SUBMIT_CA_CERT_MAKER') && (
                  <ReviewNoteBox
                    hint="Check the UDIN and the certificate. A different person (checker) decides."
                    actions={[
                      { label: 'Recommend reject', tone: 'danger', run: (n) => handleCaAction(String(c.id), 'RECOMMEND_REJECT', n) },
                      { label: 'Recommend approval', tone: 'primary', run: (n) => handleCaAction(String(c.id), 'RECOMMEND_APPROVE', n) },
                    ]}
                  />
                )}
                {c.status === 'PENDING_CHECKER' && can('DECIDE_CA_CERT_CHECKER') && (
                  <ReviewNoteBox
                    hint="The maker has reviewed this. You must be a different person to decide."
                    actions={[
                      { label: 'Reject', tone: 'danger', run: (n) => handleCaAction(String(c.id), 'REJECTED', n) },
                      { label: 'Approve', tone: 'primary', run: (n) => handleCaAction(String(c.id), 'APPROVED', n) },
                    ]}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
        <h3 className="font-bold text-slate-900 dark:text-white">Append-Only Lender Notes</h3>
        {can('ADD_LENDER_NOTE') && (
        <form onSubmit={handleAddNote} className="flex gap-2">
          <input
            type="text"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Add operational note..."
            className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800"
            required
          />
          <button type="submit" className="px-4 py-2 rounded-lg bg-[var(--bkc-primary)] text-white font-semibold">Save</button>
        </form>
        )}
        {(data.notes || []).map((n: any) => (
          <div key={n.id} className="p-2 rounded bg-slate-50 dark:bg-slate-800/50">
            <span className="text-xs text-slate-500">{n.author_label || n.author_role} • {formatIndiaDate(n.created_at, { withTime: true })}: </span>
            {n.note_text}
          </div>
        ))}
      </div>
    </div>
  );
}
