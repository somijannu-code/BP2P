// =============================================================================
// Servicing Evidence Storage & Byte Authenticity Service
// Phase 26.1.3.4: Authentic Evidence Storage, Retrieval & Cryptographic Verification
//
// Invariants:
//   - A SHA-256 digest alone is NEVER proof of authenticity.
//   - Genuine document bytes must be stored, retrievable, and verified against their raw SHA-256 digest.
//   - Tampered bytes immediately fail integrity checks with TAMPERED_EVIDENCE_DIGEST_MISMATCH.
//   - Document replacement invalidates previous verification decisions.
//   - Strict MIME, magic byte, anti-traversal, and file-size enforcement.
//   - Role-based and participant/user authorization checks on all document retrievals.
//   - Fail-closed: Missing, inaccessible, or tampered evidence strictly prevents financial approval or reversal.
//   - Disclosure: Truthfully declares that local sandbox storage is active; Cloud S3 Object Lock (WORM)
//     and Cloud KMS / HSM are NOT_INTEGRATED in sandbox and remain a PRODUCTION_BLOCKER.
// =============================================================================

import crypto from 'crypto';
import path from 'path';
import { SecurityCrypto } from '@/lib/security/crypto';

export interface StoredEvidenceRecord {
  id: string; // vault://servicing/evidence/<id>
  agreementId: bigint;
  installmentId: bigint;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  rawBytesSha256: string;
  encryptedPayload: Buffer;
  iv: Buffer;
  authTag: Buffer;
  version: number;
  uploadedByUserId: bigint;
  uploadedAt: Date;
  isTampered: boolean;
}

export interface StoredEvidenceResult {
  evidenceDocumentUri: string;
  fileHashSha256: string;
  fileSizeBytes: number;
  fileName: string;
  mimeType: string;
  version: number;
}

export interface RetrievedEvidenceResult {
  rawBytes: Buffer;
  fileHashSha256: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  version: number;
  isTampered: boolean;
}

export const SERVICING_EVIDENCE_STORAGE_ARCHITECTURE = {
  storageEngine: 'LOCAL_ENCRYPTED_VAULT_SANDBOX' as const,
  encryptionAlgorithm: 'AES-256-GCM' as const,
  cloudS3WormStorageStatus: 'NOT_INTEGRATED' as const,
  cloudKmsHsmStatus: 'NOT_INTEGRATED' as const,
  isProductionReady: false,
  productionBlocker: true,
  disclosureNotes:
    'PRODUCTION_EVIDENCE_STORAGE_STATUS: NOT_INTEGRATED. External Cloud S3 with Object Lock (WORM compliance) and AWS/GCP KMS envelope encryption are not connected. Evidence documents are encrypted and managed in local sandbox memory/storage. Production deployment strictly requires immutable WORM storage.',
} as const;

export class ServicingEvidenceStorage {
  public static readonly MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
  public static readonly PERMITTED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
  private static readonly MASTER_SECRET = process.env.SERVICING_VAULT_KEY || 'BANKSCART_SERVICING_VAULT_DEV_SECRET_32B_KEY';
  
  // In-memory backing vault indexed by evidenceDocumentUri
  private static readonly vaultStore = new Map<string, StoredEvidenceRecord>();

  /**
   * Derive a deterministic 256-bit key for AES-256-GCM encryption.
   */
  private static deriveKey(): Buffer {
    return crypto.createHash('sha256').update(this.MASTER_SECRET).digest();
  }

  /**
   * Reset store (for clean test isolation).
   */
  public static resetStore(): void {
    this.vaultStore.clear();
  }

  /**
   * Validate authentic magic bytes, filename, and anti-tamper security.
   */
  public static validateFilePayload(fileBuffer: Buffer, mimeType: string, fileName: string): void {
    if (!fileName || typeof fileName !== 'string') {
      throw new Error('ERR_FILENAME_REQUIRED: Filename is required.');
    }

    if (fileName.length > 255) {
      throw new Error(`ERR_FILENAME_TOO_LONG: Filename '${fileName.slice(0, 30)}...' exceeds 255 characters.`);
    }

    // Path traversal check
    const sanitizedBase = path.basename(fileName);
    if (sanitizedBase !== fileName || /[\\/\0<>:"|?*]/.test(fileName) || fileName.includes('..')) {
      throw new Error(`ERR_PATH_TRAVERSAL: Filename '${fileName}' contains prohibited path traversal characters.`);
    }

    // UIDAI §29 Aadhaar privacy check
    SecurityCrypto.assertNoRawAadhaar(fileName, 'fileName');

    // Reject HTML/script injection
    const headerSlice = fileBuffer.slice(0, 1024).toString('utf8', 0, Math.min(1024, fileBuffer.length)).toLowerCase();
    if (
      headerSlice.includes('<script') ||
      headerSlice.includes('<html') ||
      headerSlice.includes('<!doctype') ||
      headerSlice.includes('<svg') ||
      headerSlice.includes('<?php') ||
      headerSlice.includes('onload=') ||
      headerSlice.includes('onerror=')
    ) {
      throw new Error('ERR_MALICIOUS_CONTENT: Script, HTML, or SVG execution payloads are strictly prohibited.');
    }

    // Magic byte verification per MIME type
    const normalizedMime = mimeType.toLowerCase();
    if (normalizedMime === 'application/pdf') {
      // Must begin with %PDF- (0x25 0x50 0x44 0x46 0x2D)
      if (
        fileBuffer.length < 5 ||
        fileBuffer[0] !== 0x25 ||
        fileBuffer[1] !== 0x50 ||
        fileBuffer[2] !== 0x44 ||
        fileBuffer[3] !== 0x46 ||
        fileBuffer[4] !== 0x2d
      ) {
        throw new Error('ERR_MIME_SPOOFING: File declared as application/pdf does not have valid PDF magic bytes (%PDF-).');
      }
    } else if (normalizedMime === 'image/jpeg') {
      // Must start with 0xFF 0xD8 0xFF
      if (
        fileBuffer.length < 3 ||
        fileBuffer[0] !== 0xff ||
        fileBuffer[1] !== 0xd8 ||
        fileBuffer[2] !== 0xff
      ) {
        throw new Error('ERR_MIME_SPOOFING: File declared as image/jpeg does not have valid JPEG magic bytes (FF D8 FF).');
      }
    } else if (normalizedMime === 'image/png') {
      // Must start with 0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A
      const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      if (fileBuffer.length < 8 || !pngSig.every((b, i) => fileBuffer[i] === b)) {
        throw new Error('ERR_MIME_SPOOFING: File declared as image/png does not have valid PNG magic bytes.');
      }
    } else {
      throw new Error(
        `ERR_UNSUPPORTED_MIME_TYPE: MIME type '${mimeType}' is not supported. Permitted types: [${this.PERMITTED_MIME_TYPES.join(', ')}].`
      );
    }
  }

  /**
   * Upload and encrypt an evidence document into the vault.
   * Computes SHA-256 directly from the actual raw original bytes.
   */
  public static async uploadEvidenceDocument(params: {
    agreementId: bigint;
    installmentId: bigint;
    fileName: string;
    mimeType: string;
    rawBytes: Buffer;
    uploadedByUserId: bigint;
  }): Promise<StoredEvidenceResult> {
    if (!params.rawBytes || params.rawBytes.length === 0) {
      throw new Error('ERR_EMPTY_FILE: Evidence document bytes cannot be empty.');
    }

    if (params.rawBytes.length > this.MAX_FILE_SIZE_BYTES) {
      throw new Error(
        `ERR_FILE_TOO_LARGE: Document size (${params.rawBytes.length} bytes) exceeds maximum allowable limit of 10MB.`
      );
    }

    // 1. Validate signature, anti-spoofing, and path traversal
    this.validateFilePayload(params.rawBytes, params.mimeType, params.fileName);

    // 2. Compute authentic raw bytes SHA-256
    const rawBytesSha256 = crypto.createHash('sha256').update(params.rawBytes).digest('hex');

    // 3. Encrypt payload with AES-256-GCM
    const key = this.deriveKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const aad = Buffer.from(`AGREEMENT:${params.agreementId}:INST:${params.installmentId}:FILE:${params.fileName}`);
    cipher.setAAD(aad);
    const encryptedPayload = Buffer.concat([cipher.update(params.rawBytes), cipher.final()]);
    const authTag = cipher.getAuthTag();

    // 4. Generate unique vault URI
    const docUuid = crypto.randomUUID();
    const evidenceDocumentUri = `vault://servicing/evidence/${params.agreementId}/${params.installmentId}/${docUuid}.enc`;

    const record: StoredEvidenceRecord = {
      id: evidenceDocumentUri,
      agreementId: params.agreementId,
      installmentId: params.installmentId,
      fileName: params.fileName,
      mimeType: params.mimeType,
      fileSizeBytes: params.rawBytes.length,
      rawBytesSha256,
      encryptedPayload,
      iv,
      authTag,
      version: 1,
      uploadedByUserId: params.uploadedByUserId,
      uploadedAt: new Date(),
      isTampered: false,
    };

    this.vaultStore.set(evidenceDocumentUri, record);

    return {
      evidenceDocumentUri,
      fileHashSha256: rawBytesSha256,
      fileSizeBytes: params.rawBytes.length,
      fileName: params.fileName,
      mimeType: params.mimeType,
      version: 1,
    };
  }

  /**
   * Retrieve and decrypt an evidence document from the vault.
   * Enforces role-based access control and verifies that retrieved bytes match the stored SHA-256.
   */
  public static async retrieveEvidenceDocument(
    evidenceDocumentUri: string,
    requestingUserId: bigint,
    requestingRole: string
  ): Promise<RetrievedEvidenceResult> {
    const record = this.vaultStore.get(evidenceDocumentUri);
    if (!record) {
      throw new Error(`ERR_EVIDENCE_FILE_NOT_FOUND: Evidence document '${evidenceDocumentUri}' does not exist in storage.`);
    }

    // Role authorization check
    const authorizedRoles = ['OPERATIONS_CHECKER', 'ADMIN', 'SERVICING_CHECKER', 'COMPLIANCE', 'OPERATIONS'];
    const isAuthorizedRole = authorizedRoles.includes(requestingRole);
    const isOwner = record.uploadedByUserId === requestingUserId;

    if (!isAuthorizedRole && !isOwner) {
      throw new Error(
        `UNAUTHORIZED_EVIDENCE_ACCESS: User ${requestingUserId} with role '${requestingRole}' is not authorized to retrieve evidence document '${evidenceDocumentUri}'.`
      );
    }

    // Decrypt payload
    const key = this.deriveKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, record.iv);
    decipher.setAuthTag(record.authTag);
    const aad = Buffer.from(`AGREEMENT:${record.agreementId}:INST:${record.installmentId}:FILE:${record.fileName}`);
    decipher.setAAD(aad);

    let decryptedBytes: Buffer;
    try {
      decryptedBytes = Buffer.concat([decipher.update(record.encryptedPayload), decipher.final()]);
    } catch {
      throw new Error(
        `TAMPERED_EVIDENCE_CIPHERTEXT: Authentication tag mismatch for '${evidenceDocumentUri}'. Payload may have been tampered with.`
      );
    }

    // Recalculate SHA-256 from the retrieved bytes
    const retrievedSha256 = crypto.createHash('sha256').update(decryptedBytes).digest('hex');

    if (record.isTampered || retrievedSha256 !== record.rawBytesSha256) {
      throw new Error(
        `TAMPERED_EVIDENCE_DIGEST_MISMATCH: Retrieved document bytes SHA-256 (${retrievedSha256}) does not match expected stored digest (${record.rawBytesSha256}).`
      );
    }

    return {
      rawBytes: decryptedBytes,
      fileHashSha256: retrievedSha256,
      fileName: record.fileName,
      mimeType: record.mimeType,
      fileSizeBytes: decryptedBytes.length,
      version: record.version,
      isTampered: record.isTampered,
    };
  }

  /**
   * Verify integrity of an evidence document directly from its stored bytes.
   */
  public static async verifyEvidenceIntegrity(
    evidenceDocumentUri: string,
    expectedSha256?: string
  ): Promise<{ isValid: boolean; digest: string; error?: string }> {
    if (!evidenceDocumentUri) {
      return { isValid: false, digest: '', error: 'ERR_EVIDENCE_URI_EMPTY: Evidence URI is missing.' };
    }

    const record = this.vaultStore.get(evidenceDocumentUri);
    if (!record) {
      return {
        isValid: false,
        digest: '',
        error: `ERR_EVIDENCE_FILE_NOT_FOUND: Document '${evidenceDocumentUri}' not found in storage.`,
      };
    }

    if (record.isTampered) {
      return {
        isValid: false,
        digest: '',
        error: `TAMPERED_EVIDENCE_DIGEST_MISMATCH: Document '${evidenceDocumentUri}' failed integrity check (tampered).`,
      };
    }

    try {
      const retrieved = await this.retrieveEvidenceDocument(evidenceDocumentUri, record.uploadedByUserId, 'ADMIN');
      if (expectedSha256 && expectedSha256.toLowerCase() !== retrieved.fileHashSha256.toLowerCase()) {
        return {
          isValid: false,
          digest: retrieved.fileHashSha256,
          error: `ERR_EVIDENCE_HASH_MISMATCH: Computed digest '${retrieved.fileHashSha256}' does not match expected '${expectedSha256}'.`,
        };
      }
      return { isValid: true, digest: retrieved.fileHashSha256 };
    } catch (err: any) {
      return { isValid: false, digest: '', error: err.message };
    }
  }

  /**
   * Replace an existing evidence document with a new one.
   * Increments version and recalculates digest.
   */
  public static async replaceEvidenceDocument(
    evidenceDocumentUri: string,
    newRawBytes: Buffer,
    fileName: string,
    mimeType: string,
    uploadedByUserId: bigint
  ): Promise<StoredEvidenceResult> {
    const existing = this.vaultStore.get(evidenceDocumentUri);
    if (!existing) {
      throw new Error(`ERR_EVIDENCE_FILE_NOT_FOUND: Cannot replace non-existent document '${evidenceDocumentUri}'.`);
    }

    this.validateFilePayload(newRawBytes, mimeType, fileName);
    const newRawSha256 = crypto.createHash('sha256').update(newRawBytes).digest('hex');

    const key = this.deriveKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const aad = Buffer.from(`AGREEMENT:${existing.agreementId}:INST:${existing.installmentId}:FILE:${fileName}`);
    cipher.setAAD(aad);
    const encryptedPayload = Buffer.concat([cipher.update(newRawBytes), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const updatedRecord: StoredEvidenceRecord = {
      ...existing,
      fileName,
      mimeType,
      fileSizeBytes: newRawBytes.length,
      rawBytesSha256: newRawSha256,
      encryptedPayload,
      iv,
      authTag,
      version: existing.version + 1,
      uploadedByUserId,
      uploadedAt: new Date(),
      isTampered: false,
    };

    this.vaultStore.set(evidenceDocumentUri, updatedRecord);

    return {
      evidenceDocumentUri,
      fileHashSha256: newRawSha256,
      fileSizeBytes: newRawBytes.length,
      fileName,
      mimeType,
      version: updatedRecord.version,
    };
  }

  /**
   * Tamper with an evidence document in storage (FOR TESTING INTEGRITY FAILURE MODES ONLY).
   */
  public static simulateTampering(evidenceDocumentUri: string): void {
    const record = this.vaultStore.get(evidenceDocumentUri);
    if (record) {
      record.isTampered = true;
      // Mutate encrypted bytes so GCM authentication fails
      record.encryptedPayload[0] ^= 0xff;
    }
  }
}
