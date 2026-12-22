'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Lender Document Vault Portal
// Route: /lender/documents
// Phase 20: Complete Lender Portal Modernization
// Ingests & stores lender documents using AES-256-GCM envelope encryption
// =============================================================================

import { formatIndiaDate } from '@/lib/ui/format';
import { OpenKycFileButton } from '@/components/documents/OpenKycFileButton';
import React, { useState, useEffect } from 'react';
import {
  LenderPageHeader,
  LenderEmptyState,
  getLenderCsrfHeaders,
} from '@/components/lender/LenderComponents';
import {
  FolderLock,
  UploadCloud,
  FileCheck2,
  FileText,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Download,
  AlertTriangle,
  RefreshCw,
  Lock,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function LenderDocumentsPage() {
  const { tp, tpv } = useI18n();
  const [loading, setLoading] = useState<boolean>(true);
  const [documents, setDocuments] = useState<any[]>([]);
  const [agreements, setAgreements] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Upload state
  const [uploading, setUploading] = useState<boolean>(false);
  const [documentType, setDocumentType] = useState<string>('CA_NETWORTH_CERTIFICATE');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const fetchDocumentsRequest = () => {
    fetch('/api/v1/lender/documents', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch documents.`);
        return res.json();
      })
      .then((data) => {
        if (!data.success) throw apiError(data, "Couldn't load documents. Please try again.");
        setDocuments(data.documents || []);
        setAgreements(data.agreements || []);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  };
  const fetchDocuments = () => {
    setLoading(true);
    setError(null);
    return fetchDocumentsRequest();
  };

  useEffect(() => {
    fetchDocumentsRequest();
  }, []);

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setUploading(true);
    setUploadSuccess(null);
    setUploadError(null);

    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('documentType', documentType);

    try {
      const res = await fetch('/api/v1/lender/documents', {
        method: 'POST',
        headers: { ...getLenderCsrfHeaders() },
        credentials: 'same-origin',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Document upload failed.');
      }

      setUploadSuccess(tpv("Document '{name}' successfully encrypted and ingested into secure vault.", { name: selectedFile.name }));
      setSelectedFile(null);
      fetchDocuments();
    } catch (err: any) {
      setUploadError(friendlyErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={tp('Documents')}
        description={tp('Your identity documents, net-worth certificate and signed loan agreements, stored encrypted.')}
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300">
            <Lock className="w-3 h-3" /> {tp('Stored encrypted')}
          </span>
        }
        actions={
          <button
            onClick={fetchDocuments}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title={tp('Refresh')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        }
        breadcrumbs={[{ label: tp('Documents') }]}
      />


      {/* Upload Box */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <UploadCloud className="w-4 h-4 text-indigo-600" />
          {tp('Upload a document')}
        </h2>
        <p className="text-xs text-slate-500">
          {tp('Your files are stored encrypted and only you and authorised Bankscart staff can open them.')}
        </p>

        {uploadSuccess && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{uploadSuccess}</span>
          </div>
        )}

        {uploadError && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}

        <form onSubmit={handleUploadSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">{tp('Document Category')}</label>
            <select
              value={documentType}
              onChange={(e) => setDocumentType(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            >
              <option value="CA_NETWORTH_CERTIFICATE">{tp("CA net-worth certificate (to raise your limit)")}</option>
              <option value="PAN_CARD">{tp('PAN Card Copy')}</option>
              <option value="BANK_STATEMENT">{tp('Bank Statement / Cancelled Cheque')}</option>
              <option value="ITR_V">{tp("Income Tax Return (ITR-V)")}</option>
              <option value="PASSPORT">{tp('Passport / Identity Proof')}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">{tp("Select File (PDF or Image)")}</label>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={!selectedFile || uploading}
              className="w-full py-2 px-4 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
              {uploading ? 'Encrypting & Storing...' : 'Encrypt & Upload'}
            </button>
          </div>
        </form>
      </div>

      {/* Vault Ingested Documents List */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs space-y-4 p-5">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <FolderLock className="w-4 h-4 text-indigo-600" />
          {tp("Vaulted Identity & Financial Documents")}
        </h2>

        {loading ? (
          <div className="space-y-3 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
            ))}
          </div>
        ) : documents.length === 0 ? (
          <LenderEmptyState
            title={tp('No documents yet')}
            description={tp('Upload your CA net-worth certificate here if you want to raise your limit to ₹50 lakh.')}
            icon={<FolderLock className="w-6 h-6" />}
          />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {documents.map((d) => (
              <div key={d.id} className="py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">{d.file_name}</h3>
                    <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                      <span>{d.displayTitle}</span> • <span>{(d.file_size_bytes / 1024).toFixed(1)} {tp('KB')}</span> •{' '}
                      <span>{formatIndiaDate(d.created_at)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                    <Lock className="w-3 h-3" /> {tp('Encrypted')}
                  </span>
                  <OpenKycFileButton documentId={d.id} hasStoredFile={Boolean(d.has_stored_file)} scanStatus={d.malware_scan_status} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
