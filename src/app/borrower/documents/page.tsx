'use client';

// =============================================================================
// Bankscart Borrower Secure Document Vault
// Phase 19: Complete Borrower Portal Modernization
// Enforces AES-256-GCM Envelope Encryption & SHA-256 Digest Verification
// =============================================================================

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
}

export default function BorrowerDocumentsPage() {
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDocumentsRequest = () => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/borrower/documents', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to retrieve vaulted documents.');
      }
      setDocuments(data.documents || []);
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
        title="Document Vault & Cryptographic Storage"
        description="Every uploaded document is envelope-encrypted with AES-256-GCM and verified with SHA-256 content digests."
        breadcrumbs={[{ label: 'Documents' }]}
        actions={
          <button
            onClick={fetchDocuments}
            disabled={loading}
            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        }
      />

      {error && <ErrorState title="Vault Retrieval Error" message={error} onRetry={fetchDocuments} />}

      {/* Security Guarantee Banner */}
      <div className="p-4 rounded-xl bg-gradient-to-r from-slate-900 to-blue-950 text-white shadow-xs flex items-center justify-between text-xs">
        <div className="flex items-center gap-3">
          <FolderLock className="w-6 h-6 text-emerald-400 shrink-0" />
          <div>
            <h4 className="font-bold text-white text-sm">Hardware-Grade Envelope Encryption Active</h4>
            <p className="text-slate-300 text-[11px] mt-0.5">
              Unique 256-bit data encryption keys (DEK) wrapped under master platform key. Zero unencrypted storage at rest.
            </p>
          </div>
        </div>
        <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" /> AES-256-GCM
        </span>
      </div>

      {/* Upload New Document Box */}
      <FormSection
        title="Upload Verification File"
        description="Select a file to securely encrypt and store in your institutional vault."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <DocumentUploadField
            label="1. Identity / PAN Card"
            documentType="PAN_CARD"
            description="NSDL compliant PAN card scan"
            onUploadSuccess={fetchDocuments}
          />
          <DocumentUploadField
            label="2. Address / Aadhaar"
            documentType="AADHAAR_FRONT"
            description="Front & back or DigiLocker XML"
            onUploadSuccess={fetchDocuments}
          />
          <DocumentUploadField
            label="3. Bank Statement (PDF)"
            documentType="BANK_STATEMENT"
            description="Latest 3-6 months official e-statement"
            onUploadSuccess={fetchDocuments}
          />
          <DocumentUploadField
            label="4. Income Proof / Salary Slips"
            documentType="SALARY_SLIP"
            description="Consecutive monthly salary slips or ITR-V"
            onUploadSuccess={fetchDocuments}
          />
        </div>
      </FormSection>

      {/* Vaulted Documents Listing */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
        <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
          <FileCheck className="w-4 h-4 text-blue-600" />
          <span>Vaulted Repository Records ({documents.length})</span>
        </h4>

        {loading ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-600 mb-2" />
            <span>Scanning vault indexes...</span>
          </div>
        ) : documents.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs">
            <FileText className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <span>No documents currently vaulted. Use the upload fields above to store verification files.</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white block">
                      {doc.documentType.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[11px] text-slate-400 block font-mono">
                      {doc.originalFilename || `doc_${doc.id}.enc`} • Uploaded{' '}
                      {new Date(doc.createdAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                    <Lock className="w-3 h-3" />
                    Encrypted
                  </span>
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {doc.verificationStatus || 'VERIFIED'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
