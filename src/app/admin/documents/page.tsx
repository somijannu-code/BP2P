'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
} from '@/components/admin/AdminComponents';

export default function AdminDocumentsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/documents', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setData(j);
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, []);
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    return loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    loadRequest();
  }, [loadRequest]);

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Document Vault Restricted" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Document Vault Metadata Register"
        description="Audited inspection of encrypted KYC and financial document hashes. Cloud KMS & S3 Object Lock WORM remain NOT_INTEGRATED in sandbox."
        breadcrumbs={[{ label: 'Document Management' }]}
      />

      <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
        Key Management Status: <strong className="font-mono">{data.keyManagementStatus?.status}</strong> ({data.keyManagementStatus?.provider}) — Production Ready: {String(data.keyManagementStatus?.isProductionReady)}
      </div>

      {(data.documents || []).length === 0 ? (
        <AdminEmptyState title="No vault documents" description="Uploaded borrower and lender document metadata appears here." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Document &amp; Participant</th>
                <th className="px-4 py-3">SHA-256 Digest</th>
                <th className="px-4 py-3">Encryption / Malware</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.documents.map((d: any) => (
                <tr key={d.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold">{d.document_type} (#{d.participant_id})</div>
                    <div className="text-[11px] text-slate-500">{d.file_name} • {d.mime_type}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{String(d.file_hash_sha256).slice(0, 18)}...</td>
                  <td className="px-4 py-3">{d.encryption_algorithm} • {d.malware_scan_status}</td>
                  <td className="px-4 py-3"><AdminStatusBadge status={d.verification_status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
