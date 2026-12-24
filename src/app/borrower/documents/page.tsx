'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart borrower documents
// Phase 19: Complete Borrower Portal Modernization
// Enforces AES-256-GCM Envelope Encryption & SHA-256 Digest Verification
// =============================================================================

import { formatIndiaDate, statusLabel } from '@/lib/ui/format';
import { OpenKycFileButton } from '@/components/documents/OpenKycFileButton';
import React, { useState, useEffect } from 'react';
import {
  BorrowerPageHeader,
  DocumentUploadField,
  FormSection,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  ShieldCheck,
  Lock,
  FileText,
  Download,
  Calendar,
  CheckCircle2,
  RefreshCw,
  FolderLock,
  FileCheck,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

interface VaultDocument {
  id: string | number;
  documentType: string;
  originalFilename?: string;
  fileSizeBytes?: number;
  sha256Hash?: string;
  verificationStatus?: string;
  createdAt: string;
  hasStoredFile?: boolean;
  malwareScanStatus?: string;
}

export default function BorrowerDocumentsPage() {
  const { tp } = useI18n();
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDocumentsRequest = () => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/borrower/documents', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to retrieve vaulted documents.');
      }
      // The API returns database column names; map them to the fields this page shows.
      setDocuments((data.documents || []).map((d: any) => ({
        id: d.id,
        documentType: String(d.document_type ?? d.documentType ?? ''),
        originalFilename: d.file_name ?? d.originalFilename,
        fileSizeBytes: d.file_size_bytes != null ? Number(d.file_size_bytes) : d.fileSizeBytes,
        sha256Hash: d.file_hash_sha256 ?? d.sha256Hash,
        verificationStatus: d.verification_status ?? d.verificationStatus,
        createdAt: d.created_at ?? d.createdAt,
        hasStoredFile: Boolean(d.has_stored_file ?? d.hasStoredFile),
        malwareScanStatus: d.malware_scan_status ?? d.malwareScanStatus,
      })));
    })
      .catch((err: any) => {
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

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={tp('Documents')}
        description={tp('Upload and see the documents you have shared with us. Every file is stored encrypted.')}
        actions={
          <button type="button"
            onClick={fetchDocuments}
            disabled={loading}
            aria-label={tp('Refresh')}
            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[var(--bkc-primary)]' : ''}`} />
          </button>
        }
      />

      {error && <ErrorState title={tp('We couldn\'t load your documents')} message={error} onRetry={fetchDocuments} />}


      {/* Upload New Document Box */}
      <FormSection
        title={tp('Upload a document')}
        description={tp('PDF, PNG or JPG. Choose the type, then the file.')}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <DocumentUploadField
            label={tp('1. Identity / PAN Card')}
            documentType="PAN_CARD"
            description={tp("A clear photo or scan of your PAN card")}
            onUploadSuccess={fetchDocuments}
          />
          <DocumentUploadField
            label={tp('2. Address / Aadhaar')}
            documentType="AADHAAR_FRONT"
            description={tp('Front and back, or your DigiLocker e-Aadhaar')}
            onUploadSuccess={fetchDocuments}
          />
          <DocumentUploadField
            label={tp('3. Bank Statement (PDF)')}
            documentType="BANK_STATEMENT"
            description={tp('Your latest 3 to 6 months of bank statements')}
            onUploadSuccess={fetchDocuments}
          />
          <DocumentUploadField
            label={tp('4. Income Proof / Salary Slips')}
            documentType="SALARY_SLIP"
            description={tp('Your latest salary slips or ITR-V')}
            onUploadSuccess={fetchDocuments}
          />
        </div>
      </FormSection>

      {/* Vaulted Documents Listing */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
        <h4 className="text-xs font-bold text-slate-500 flex items-center gap-2">
          <FileCheck className="w-4 h-4 text-[var(--bkc-primary)]" />
          <span>Your documents ({documents.length})</span>
        </h4>

        {loading ? (
          <div aria-busy="true" className="p-8 text-center text-slate-500 text-xs">
            <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[var(--bkc-primary)] mb-2" />
            <span>{tp('Scanning vault indexes...')}</span>
          </div>
        ) : documents.length === 0 ? (
          <div className="p-8 text-center text-[var(--bkc-muted)] text-xs">
            <FileText className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <span>{tp('No documents currently vaulted. Use the upload fields above to store verification files.')}</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-brand-100 dark:bg-brand-950/60 text-[var(--bkc-primary)] dark:text-brand-400">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white block">
                      {doc.documentType.replace(/_/g, ' ')}
                    </span>
                    <span className="text-xs text-[var(--bkc-muted)] block">
                      {doc.originalFilename || `doc_${doc.id}.enc`} {tp('• Uploaded')}{' '}
                      {formatIndiaDate(doc.createdAt)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                    <Lock className="w-3 h-3" />
                    {tp('Encrypted')}
                  </span>
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {statusLabel(doc.verificationStatus || 'PENDING')}
                  </span>
                  <OpenKycFileButton documentId={doc.id} hasStoredFile={doc.hasStoredFile} scanStatus={doc.malwareScanStatus} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
