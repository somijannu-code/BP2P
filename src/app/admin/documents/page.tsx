'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  adminLabel
} from '@/components/admin/AdminComponents';
import { OpenKycFileButton } from '@/components/documents/OpenKycFileButton';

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
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Documents"
        description="Records of uploaded identity and financial documents (file fingerprints only). Locked long-term storage is not connected in the sandbox."
        breadcrumbs={[{ label: 'Documents' }]}
      />

      <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
        Encryption keys: <strong>{adminLabel(data.keyManagementStatus?.status)}</strong> ({adminLabel(data.keyManagementStatus?.provider)}). Ready for live use: {data.keyManagementStatus?.isProductionReady ? 'yes' : 'no'}
      </div>

      {(data.documents || []).length === 0 ? (
        <AdminEmptyState title="No documents yet" description="Uploaded borrower and lender document metadata appears here." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Document &amp; participant</th>
                <th className="px-4 py-3">SHA-256 digest</th>
                <th className="px-4 py-3">Encryption / malware</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">File</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.documents.map((d: any) => (
                <tr key={d.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold">{d.document_type} (#{d.participant_id})</div>
                    <div className="text-xs text-slate-500">{d.file_name} • {d.mime_type}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">{String(d.file_hash_sha256).slice(0, 18)}...</td>
                  <td className="px-4 py-3">{d.encryption_algorithm} • {({ CLEAN: 'Virus scan clean', INFECTED: 'Virus found', PENDING: 'Virus scan pending', SKIPPED: 'Not virus-scanned' } as Record<string, string>)[d.malware_scan_status] || d.malware_scan_status}</td>
                  <td className="px-4 py-3"><AdminStatusBadge status={d.verification_status} /></td>
                  <td className="px-4 py-3 text-right">
                    <OpenKycFileButton documentId={d.id} hasStoredFile={Boolean(d.has_stored_file)} scanStatus={d.malware_scan_status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
