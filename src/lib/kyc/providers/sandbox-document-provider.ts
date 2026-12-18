// =============================================================================
// Bankscart Sandbox Identity & Document Verification Provider Adapter
// Phase 18: Synthetic Document Intake & Digest Verification — No Real Documents Uploaded
// Security: File Size Limits (10MB), MIME Type Whitelist, SHA-256 Digest Verification
// =============================================================================

import {
  DocumentVerificationProvider,
  DocumentVerificationRequest,
  DocumentProviderResult,
} from './types';
import { SecurityCrypto } from '@/lib/security/crypto';

export class SandboxDocumentProvider implements DocumentVerificationProvider {
  public readonly providerName = 'SANDBOX_DOCUMENT_INTEGRITY_MOCK';

  public static readonly MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
  public static readonly PERMITTED_MIME_TYPES = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
  ]);

  public async verifyDocument(req: DocumentVerificationRequest): Promise<DocumentProviderResult> {
    const timestamp = new Date().toISOString();

    // 1. Validate File Size
    if (req.fileSizeBytes <= 0 || req.fileSizeBytes > SandboxDocumentProvider.MAX_FILE_SIZE_BYTES) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-DOC-ERR-SIZE-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. File size exceeds 10MB limit.',
        timestamp,
        documentType: req.documentType,
        fileName: req.fileName,
        fileHashSha256: req.fileHashSha256,
        isAuthenticDigest: false,
        rawResponse: { errorCode: 'EXCEEDED_MAX_FILE_SIZE' },
      };
    }

    // 2. Validate MIME Type
    if (!SandboxDocumentProvider.PERMITTED_MIME_TYPES.has(req.mimeType)) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-DOC-ERR-MIME-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Disallowed MIME type.',
        timestamp,
        documentType: req.documentType,
        fileName: req.fileName,
        fileHashSha256: req.fileHashSha256,
        isAuthenticDigest: false,
        rawResponse: { errorCode: 'UNSUPPORTED_MIME_TYPE' },
      };
    }

    // 2b. Validate Path Traversal & Dangerous Filenames
    if (req.fileName.includes('..') || req.fileName.includes('/') || req.fileName.includes('\\') || /[<>:"|?*]/.test(req.fileName)) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-DOC-ERR-PATH-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Prohibited path traversal in filename.',
        timestamp,
        documentType: req.documentType,
        fileName: req.fileName,
        fileHashSha256: req.fileHashSha256,
        isAuthenticDigest: false,
        rawResponse: { errorCode: 'PATH_TRAVERSAL_DETECTED' },
      };
    }

    // 2c. Validate Aadhaar Boundary in Filename (UIDAI §29 Compliance)
    try {
      SecurityCrypto.assertNoRawAadhaar(req.fileName, 'fileName');
    } catch (aadhaarErr: any) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-DOC-ERR-AADHAAR-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Prohibited Aadhaar number detected in filename.',
        timestamp,
        documentType: req.documentType,
        fileName: req.fileName,
        fileHashSha256: req.fileHashSha256,
        isAuthenticDigest: false,
        rawResponse: { errorCode: 'AADHAAR_STORAGE_PROHIBITED', error: aadhaarErr.message },
      };
    }

    // 3. Simulated Corrupt or Malicious Document
    if (req.fileName.toLowerCase().includes('corrupt') || req.fileName.toLowerCase().includes('virus')) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-DOC-REJECT-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Malware scan or integrity check failed.',
        timestamp,
        documentType: req.documentType,
        fileName: req.fileName,
        fileHashSha256: req.fileHashSha256,
        isAuthenticDigest: false,
        rawResponse: { malwareScanStatus: 'INFECTED' },
      };
    }

    // 4. Simulated Success: Document digest accepted into secure vault
    return {
      providerName: this.providerName,
      providerReferenceId: `SIM-DOC-SUCCESS-${Date.now()}`,
      status: 'SUCCESS',
      isSimulated: true,
      disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Synthetic document registered with AES-256 envelope.',
      timestamp,
      documentType: req.documentType,
      fileName: req.fileName,
      fileHashSha256: req.fileHashSha256,
      isAuthenticDigest: true,
      rawResponse: {
        malwareScanStatus: 'SKIPPED', // the sandbox does not scan files
        envelopeEncryption: 'AES-256-GCM',
        vaultPath: req.storageVaultPath,
      },
    };
  }
}
