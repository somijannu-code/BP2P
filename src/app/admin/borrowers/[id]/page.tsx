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
import { useStaffViewer } from '@/components/admin/useStaffRole';
import { SelectField } from '@/components/ui/SelectField';
import { formatInr, formatIndiaDate } from '@/lib/ui/format';
import { MIN_REVIEW_NOTE_LENGTH } from '@/lib/http/review-note';

export default function AdminBorrowerDetailPage() {
  const params = useParams();
  const id = String(params?.id || '');
  const viewer = useStaffViewer();
  const perms = viewer?.permissions || [];
  const canMakeIncome = perms.includes('PERFORM_UNDERWRITING_REVIEW');
  const canCheckIncome = perms.includes('DECIDE_UNDERWRITING_CHECKER');
  const canViewIncomeQueue = perms.includes('VIEW_UNDERWRITING_QUEUE');

  const [data, setData] = useState<any>(null);
  const [incomeData, setIncomeData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteMsg, setNoteMsg] = useState<string | null>(null);

  // Maker-checker income verification form state (Phase 90 A5)
  const [verifAmountRupees, setVerifAmountRupees] = useState('');
  const [verifMethod, setVerifMethod] = useState<'DOCUMENT_VERIFIED' | 'BANK_STATEMENT_VERIFIED'>('BANK_STATEMENT_VERIFIED');
  const [verifDocId, setVerifDocId] = useState('');
  const [verifNote, setVerifNote] = useState('');
  const [checkerNote, setCheckerNote] = useState('');
  const [verifMsg, setVerifMsg] = useState<string | null>(null);
  const [verifBusy, setVerifBusy] = useState(false);

  const loadIncome = useCallback(() => {
    if (!id || !canViewIncomeQueue) return;
    fetch(`/api/v1/admin/borrowers/${id}/income-verification`, { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (r.ok && j.success) setIncomeData(j);
      })
      .catch(() => {});
  }, [id, canViewIncomeQueue]);

  const loadRequest = useCallback(() => {
    fetch(`/api/v1/admin/borrowers/${id}`, { credentials: 'same-origin' })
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
    loadRequest();
    loadIncome();
  }, [loadRequest, loadIncome]);

  useEffect(() => {
    if (id) {
      loadRequest();
      loadIncome();
    }
  }, [id, loadRequest, loadIncome]);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setNoteMsg(null);
    const res = await fetch(`/api/v1/admin/borrowers/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ noteText }),
    });
    const j = await res.json();
    if (!res.ok || !j.success) {
      setNoteMsg(`Error: ${j.error}`);
      return;
    }
    setNoteText('');
    setNoteMsg('Operational note appended immutably.');
    load();
  };

  const handleSubmitIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifMsg(null);
    const rupees = Number(verifAmountRupees);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setVerifMsg('Error: Enter a valid positive monthly income in rupees.');
      return;
    }
    setVerifBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/borrowers/${id}/income-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({
          verifiedMonthlyIncomePaise: String(Math.round(rupees * 100)),
          verificationMethod: verifMethod,
          documentId: verifDocId || undefined,
          note: verifNote.trim(),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) {
        setVerifMsg(`Error: ${j.error}`);
        return;
      }
      setVerifAmountRupees('');
      setVerifDocId('');
      setVerifNote('');
      setVerifMsg('Income verification submitted for checker approval.');
      loadIncome();
      loadRequest();
    } finally {
      setVerifBusy(false);
    }
  };

  const handleDecideIncome = async (reviewId: string, decision: 'APPROVE' | 'REJECT') => {
    setVerifMsg(null);
    setVerifBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/borrowers/${id}/income-verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({ reviewId, decision, note: checkerNote.trim() }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) {
        setVerifMsg(`Error: ${j.error}`);
        return;
      }
      setCheckerNote('');
      setVerifMsg(decision === 'APPROVE' ? 'Income verification approved.' : 'Income verification rejected.');
      loadIncome();
      loadRequest();
    } finally {
      setVerifBusy(false);
    }
  };

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Not found'} forbidden={error?.forbidden} onRetry={load} />;
  }

  const b = data.borrower;
  const docs: any[] = data.documents || [];
  const pendingReview = (incomeData?.reviews || []).find((r: any) => r.status === 'PENDING_CHECKER');
  const isOwnSubmission = Boolean(pendingReview?.maker_is_self);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={`${b.fullName} (#${b.participantId})`}
        description="Borrower record. PAN, Aadhaar and mobile are masked, and every view and note is logged."
        badge={<AdminStatusBadge status={b.status} />}
        breadcrumbs={[{ label: 'Borrowers', href: '/admin/borrowers' }, { label: `#${b.participantId}` }]}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h3 className="font-bold text-slate-900 dark:text-white">Masked Identity &amp; Credit</h3>
          <div>Email: <span className="font-mono">{b.email}</span></div>
          <div>PAN (Masked): <span className="font-mono">{b.panMasked}</span></div>
          <div>Aadhaar (Masked): <span className="font-mono">{b.aadhaarMasked}</span></div>
          <div>Verified Monthly Income: <span className="font-semibold">{Number(b.profile.verifiedMonthlyIncomePaise) > 0 ? formatInr(Number(b.profile.verifiedMonthlyIncomePaise) / 100) : 'Not verified yet'}</span></div>
          <div>Self-Declared Monthly Income: <span className="font-semibold">{Number(b.profile.declaredMonthlyIncomePaise || 0) > 0 ? formatInr(Number(b.profile.declaredMonthlyIncomePaise) / 100) : 'Not provided'}</span></div>
          {incomeData?.income?.incomeVerificationStatus && (
            <div>Income Verification Status: <AdminStatusBadge status={incomeData.income.incomeVerificationStatus} /></div>
          )}
          <div>FOIR: {b.profile.foirBps ? `${(b.profile.foirBps / 100).toFixed(2)}%` : 'N/A'}</div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h3 className="font-bold text-slate-900 dark:text-white">KYC &amp; Document Summary</h3>
          {data.documentsAccessRestricted ? (
            <p className="text-amber-700 dark:text-amber-300">Documents are hidden because your role can&apos;t view borrower documents.</p>
          ) : (
            <p className="text-slate-500">Permitted document records: {docs.length}</p>
          )}
          <div>Verification cases: {(data.kycHistory || []).length}</div>
          <div>Loan requests: {(data.loanRequests || []).length}</div>
          <div>Loan agreements: {(data.agreements || []).length}</div>
          <div>Grievances: {(data.grievances || []).length}</div>
        </div>
      </div>

      {/* Phase 90 (A6): Staff Document Viewer */}
      {!data.documentsAccessRestricted && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
          <h3 className="font-bold text-slate-900 dark:text-white">Uploaded Documents</h3>
          {docs.length === 0 ? (
            <p className="text-slate-500">No documents uploaded by this borrower yet.</p>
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
                  {docs.map((d: any) => (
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
      )}

      {/* Phase 90 (A5): Maker-Checker Income Verification */}
      {canViewIncomeQueue && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white">Income Verification (Maker–Checker)</h3>
              <p className="text-slate-500">A maker submits evidence-backed income; a different checker approves or rejects it.</p>
            </div>
            {incomeData?.income?.incomeVerificationStatus && (
              <AdminStatusBadge status={incomeData.income.incomeVerificationStatus} />
            )}
          </div>

          {verifMsg && (
            <div className={`p-2.5 rounded-lg border text-xs ${verifMsg.startsWith('Error:') ? 'border-rose-200 bg-rose-50 text-rose-900 dark:bg-rose-950/30 dark:text-rose-200' : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'}`}>
              {verifMsg}
            </div>
          )}

          {pendingReview && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30 p-3 space-y-2.5">
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                Pending checker decision: {formatInr(Number(pendingReview.verified_monthly_income_paise) / 100)}/mo ({adminLabel(pendingReview.verification_method)})
              </div>
              <div className="text-slate-600 dark:text-slate-300">
                Submitted by <strong>{pendingReview.maker_label || pendingReview.maker_role}</strong>: {pendingReview.maker_note}
              </div>
              {canCheckIncome && (
                isOwnSubmission ? (
                  <p className="text-amber-800 dark:text-amber-300 font-medium">You submitted this review — a different checker must approve or reject it.</p>
                ) : (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={checkerNote}
                      onChange={(e) => setCheckerNote(e.target.value)}
                      placeholder={`Checker decision note (min ${MIN_REVIEW_NOTE_LENGTH} characters)`}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={verifBusy || checkerNote.trim().length < MIN_REVIEW_NOTE_LENGTH}
                        onClick={() => handleDecideIncome(String(pendingReview.id), 'APPROVE')}
                        className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-40 hover:bg-emerald-700"
                      >
                        Approve verified income
                      </button>
                      <button
                        type="button"
                        disabled={verifBusy || checkerNote.trim().length < MIN_REVIEW_NOTE_LENGTH}
                        onClick={() => handleDecideIncome(String(pendingReview.id), 'REJECT')}
                        className="px-3.5 py-2 rounded-lg bg-rose-600 text-white font-semibold disabled:opacity-40 hover:bg-rose-700"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                )
              )}
            </div>
          )}

          {canMakeIncome && !pendingReview && (
            <form onSubmit={handleSubmitIncome} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <input
                type="number"
                min="1"
                step="1"
                value={verifAmountRupees}
                onChange={(e) => setVerifAmountRupees(e.target.value)}
                placeholder="Verified monthly income (₹)"
                aria-label="Verified monthly income in rupees"
                required
                className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <SelectField
                value={verifMethod}
                onChange={(e) => setVerifMethod(e.target.value as 'DOCUMENT_VERIFIED' | 'BANK_STATEMENT_VERIFIED')}
                aria-label="Verification method"
              >
                <option value="BANK_STATEMENT_VERIFIED">Bank statement verified</option>
                <option value="DOCUMENT_VERIFIED">Document verified (payslip / ITR)</option>
              </SelectField>
              <SelectField value={verifDocId} onChange={(e) => setVerifDocId(e.target.value)} aria-label="Supporting document">
                <option value="">No linked document (optional)</option>
                {docs.map((d: any) => (
                  <option key={d.id} value={d.id}>{adminLabel(d.document_type)} — {d.file_name}</option>
                ))}
              </SelectField>
              <input
                type="text"
                value={verifNote}
                onChange={(e) => setVerifNote(e.target.value)}
                placeholder={`Review note (min ${MIN_REVIEW_NOTE_LENGTH} chars)`}
                aria-label="Income verification review note"
                required
                className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <div className="md:col-span-2 lg:col-span-4 flex justify-end">
                <button
                  type="submit"
                  disabled={verifBusy || verifNote.trim().length < MIN_REVIEW_NOTE_LENGTH}
                  className="px-4 py-2 rounded-lg bg-[var(--bkc-primary)] text-white font-semibold disabled:opacity-40 hover:bg-[var(--bkc-primary-hover)]"
                >
                  Submit for checker approval
                </button>
              </div>
            </form>
          )}

          {(incomeData?.reviews || []).length > 0 && (
            <div className="space-y-2 pt-1">
              {incomeData.reviews.map((r: any) => (
                <div key={r.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      {formatInr(Number(r.verified_monthly_income_paise) / 100)}/mo • {adminLabel(r.verification_method)}
                    </div>
                    <div className="text-slate-500">
                      Maker: {r.maker_label || r.maker_role} — {r.maker_note}
                    </div>
                    {r.checker_note && (
                      <div className="text-slate-500">
                        Checker: {r.checker_label || r.checker_role} — {r.checker_note}
                      </div>
                    )}
                  </div>
                  <AdminStatusBadge status={r.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
        <h3 className="font-bold text-slate-900 dark:text-white">Append-Only Internal Operational Notes</h3>
        <form onSubmit={handleAddNote} className="flex gap-2">
          <input
            type="text"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Record internal operational note (immutable once saved)..."
            className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800"
            required
          />
          <button type="submit" className="px-4 py-2 rounded-lg bg-[var(--bkc-primary)] text-white font-semibold hover:bg-[var(--bkc-primary-hover)]">
            Save Note
          </button>
        </form>
        {noteMsg && <p className="text-xs text-[var(--bkc-primary)] font-medium">{noteMsg}</p>}
        <div className="space-y-2">
          {(data.notes || []).map((n: any) => (
            <div key={n.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
              <div className="text-xs text-slate-500">
                By <strong>{n.author_label || n.author_role}</strong> • {formatIndiaDate(n.created_at, { withTime: true })}
              </div>
              <p className="mt-1">{n.note_text}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
