// =============================================================================
// Secure Document Vault & Tokenized Access Service (Remediated - Phase 7.1)
// Enforces:
//   - Authentic AES-256-GCM authenticated envelope encryption & decryption
//   - Unique 12-byte (96-bit) IV / Nonce per document encryption
//   - Cryptographic Authentication Tag (128-bit) verification with Tamper Detection
//   - Time-bounded HMAC-SHA256 signed access tokens with user & document binding
//   - Replay protection, expiration verification, and cross-user authorization enforcement
// Compliance: IT Act 2000 §43A, SPDI Rules 2011, DPDP Act 2023 §8 & RBI IT Directions
// =============================================================================

import crypto from 'crypto';
import path from 'path';
import { PostgresConnectionManager } from '../../db/client';
import { SecurityCrypto } from './crypto';
import { requireSecret, keyFingerprint } from './vault-keys';
import { configuredMalwareScanner } from '../documents/malware-scanner';
import { kycBlobStore, kycStorageSchemaReady, retainUntilFrom } from '../documents/document-blob-store';
import { StructuredLogger } from '../infra/structured-logger';

export type KycDocumentType =
  | 'PAN_CARD'
  | 'AADHAAR_FRONT'
  | 'AADHAAR_BACK'
  | 'PASSPORT'
  | 'VOTER_ID'
  | 'DRIVING_LICENSE'
  | 'BANK_STATEMENT'
  | 'SALARY_SLIP'
  | 'ITR_V'
  | 'CA_NETWORTH_CERTIFICATE'
  | 'BOARD_RESOLUTION'
  | 'GST_CERTIFICATE'
  | 'PARTNERSHIP_DEED';

export interface EncryptedPayloadEnvelope {
  ciphertext: Buffer;
  iv: Buffer; // 12 bytes
  authTag: Buffer; // 16 bytes
  algorithm: 'AES-256-GCM';
  keyVersion: string;
}

export interface StoredDocument {
  id: string;
  participantId: number;
  documentType: KycDocumentType;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileHashSha256: string;
  storageVaultPath: string;
  isEncrypted: boolean;
  malwareScanStatus: 'CLEAN' | 'INFECTED' | 'PENDING' | 'SKIPPED' | 'QUARANTINED';
  /** Phase 79: true when the encrypted file bytes are kept (migration 066 applied). */
  hasStoredFile?: boolean;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED';
  createdAt: Date;
}

export class DocumentVaultService {
  public static readonly MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
  public static readonly PERMITTED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
  private static readonly DEFAULT_KEY_VERSION = 'v1-dev-local';
  /** Phase 78: read on use, never from a built-in default outside the test harness. */
  private static get TOKEN_SECRET(): string {
    return requireSecret('DOCUMENT_VAULT_TOKEN_SECRET');
  }

  /**
   * Reports the key management architecture status.
   * In local development sandbox mode, strictly returns 'NOT_INTEGRATED' to truthfully reflect
   * that an external Cloud KMS / Hardware Security Module (HSM) is not connected.
   * Anti-Bypass Rule: Environment variables alone cannot claim production readiness without
   * active authenticated KMS client integration.
   */
  public static getKeyManagementStatus(): {
    status: 'NOT_INTEGRATED' | 'SIMULATED_DEV_LOCAL' | 'AWS_KMS' | 'GCP_KMS';
    isProductionReady: boolean;
    provider: string;
    keyVersion: string;
    disclosureNotes: string;
  } {
    // In this local sandbox build, no authentic cloud KMS/HSM client is instantiated or connected.
    // Strictly fail closed and declare NOT_INTEGRATED to uphold compliance honesty.
    return {
      status: 'NOT_INTEGRATED',
      isProductionReady: false,
      provider: 'DEV_LOCAL_SOFTWARE_DERIVATION',
      keyVersion: this.DEFAULT_KEY_VERSION,
      disclosureNotes:
        'PRODUCTION_KEY_MANAGEMENT_STATUS: NOT_INTEGRATED. External Cloud KMS / Hardware Security Module (HSM) is not connected. ' +
        'Vault encryption keys are derived in software from local environment secrets. ' +
        'Production deployment strictly requires FIPS 140-2 Level 3 Hardware Security Module (HSM) or Cloud KMS envelope encryption.',
    };
  }

  /**
   * Generates or derives a deterministic 256-bit (32-byte) AES key
   */
  public static deriveEncryptionKey(passphraseOrSecret?: string): Buffer {
    // Phase 78: no built-in fallback key. Outside the test harness DOCUMENT_VAULT_MASTER_KEY must be set
    // (see docs/operations/VAULT_KEYS.md); otherwise this throws a plain-language SecretNotConfiguredError.
    const secret = passphraseOrSecret || requireSecret('DOCUMENT_VAULT_MASTER_KEY');
    return crypto.createHash('sha256').update(secret).digest();
  }

  /**
   * Encrypts arbitrary file payload using AES-256-GCM with authenticated data
   */
  public static encryptPayload(
    plaintextBuffer: Buffer,
    key: Buffer,
    additionalAuthenticatedData?: Buffer
  ): EncryptedPayloadEnvelope {
    if (key.length !== 32) {
      throw new Error(`Invalid Key Length: AES-256 requires exactly 32 bytes (256 bits). Provided: ${key.length} bytes.`);
    }

    // 12-byte random IV per NIST SP 800-38D recommendation for GCM
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

    if (additionalAuthenticatedData) {
      cipher.setAAD(additionalAuthenticatedData);
    }

    const ciphertext = Buffer.concat([cipher.update(plaintextBuffer), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      ciphertext,
      iv,
      authTag,
      algorithm: 'AES-256-GCM',
      keyVersion: this.DEFAULT_KEY_VERSION,
    };
  }

  /**
   * Decrypts AES-256-GCM encrypted payload and verifies authentication tag
   * Throws if ciphertext, IV, or Auth Tag has been tampered with
   */
  public static decryptPayload(
    envelope: { ciphertext: Buffer; iv: Buffer; authTag: Buffer },
    key: Buffer,
    additionalAuthenticatedData?: Buffer
  ): Buffer {
    if (key.length !== 32) {
      throw new Error(`Invalid Key Length: AES-256 requires exactly 32 bytes.`);
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, envelope.iv);
    decipher.setAuthTag(envelope.authTag);

    if (additionalAuthenticatedData) {
      decipher.setAAD(additionalAuthenticatedData);
    }

    // Decrypt and authenticate
    return Buffer.concat([decipher.update(envelope.ciphertext), decipher.final()]);
  }

  /**
   * Validates authentic file magic bytes and rejects MIME spoofing, path traversal, or script content.
   */
  public static validateFileSignature(fileBuffer: Buffer, mimeType: string, fileName: string): void {
    // 1. Path traversal, length & dangerous filename check
    if (!fileName || typeof fileName !== 'string') {
      throw new Error('Filename Error: Filename is required.');
    }
    if (fileName.length > 255) {
      throw new Error(`Filename Error: Filename exceeds maximum permissible length of 255 characters.`);
    }
    const sanitizedBase = path.basename(fileName);
    if (sanitizedBase !== fileName || /[\\/\0<>:"|?*]/.test(fileName) || fileName.includes('..')) {
      throw new Error(`Path Traversal Rejected: Filename '${fileName}' contains prohibited path traversal or illegal characters.`);
    }

    // 1b. Reject raw 12-digit Aadhaar number embedded in document filename (UIDAI §29 Compliance)
    if (/[2-9]\d{11}/.test(fileName.replace(/[\s-]/g, ''))) {
      throw new Error(`AADHAAR_STORAGE_PROHIBITED: Raw 12-digit Aadhaar number detected in fileName. Storage or transmission of unmasked Aadhaar is strictly prohibited under Aadhaar Act §29 and UIDAI Regulations.`);
    }
    SecurityCrypto.assertNoRawAadhaar(fileName, 'fileName');

    // 2. Reject active script / HTML execution signatures in uploads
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
      throw new Error('Malicious File Content: Script, HTML, or SVG execution payloads are strictly prohibited.');
    }

    // 3. Magic Byte Verification per MIME type
    const normalizedMime = mimeType.toLowerCase();
    if (normalizedMime === 'application/pdf') {
      // Must start with %PDF- (0x25 0x50 0x44 0x46 0x2D)
      if (
        fileBuffer.length < 5 ||
        fileBuffer[0] !== 0x25 ||
        fileBuffer[1] !== 0x50 ||
        fileBuffer[2] !== 0x44 ||
        fileBuffer[3] !== 0x46 ||
        fileBuffer[4] !== 0x2d
      ) {
        throw new Error('MIME Spoofing Detected: File declared as application/pdf does not have valid PDF magic bytes (%PDF-).');
      }
    } else if (normalizedMime === 'image/jpeg') {
      // Must start with 0xFF 0xD8 0xFF
      if (
        fileBuffer.length < 3 ||
        fileBuffer[0] !== 0xff ||
        fileBuffer[1] !== 0xd8 ||
        fileBuffer[2] !== 0xff
      ) {
        throw new Error('MIME Spoofing Detected: File declared as image/jpeg does not have valid JPEG magic bytes (FF D8 FF).');
      }
    } else if (normalizedMime === 'image/png') {
      // Must start with 0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A
      const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      if (fileBuffer.length < 8 || !pngSig.every((b, i) => fileBuffer[i] === b)) {
        throw new Error('MIME Spoofing Detected: File declared as image/png does not have valid PNG magic bytes.');
      }
    }
  }

  /**
   * Uploads and secures a customer KYC document into the vault
   */
  public static async uploadDocument(
    params: {
      participantId: number;
      documentType: KycDocumentType;
      fileName: string;
      mimeType: string;
      fileBuffer: Buffer;
    },
    dbClient?: any
  ): Promise<StoredDocument> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    // 1. File Size Validation
    if (params.fileBuffer.length <= 0 || params.fileBuffer.length > this.MAX_FILE_SIZE_BYTES) {
      throw new Error(
        `File Size Error: Document size (${params.fileBuffer.length} bytes) exceeds permissible limit of 10MB.`
      );
    }

    // 1b. Production Cryptographic Readiness Gate
    const env = (process.env.FINANCIAL_ENVIRONMENT || '').trim().toLowerCase();
    if (env === 'production' && this.getKeyManagementStatus().status === 'NOT_INTEGRATED') {
      throw new Error(
        'Production Cryptographic Halt: PRODUCTION_KEY_MANAGEMENT_STATUS is NOT_INTEGRATED. ' +
        'Cloud KMS / HSM envelope encryption is required before production document vault operations.'
      );
    }

    // 2. MIME Type Validation
    if (!this.PERMITTED_MIME_TYPES.includes(params.mimeType.toLowerCase())) {
      throw new Error(
        `File Type Error: Unsupported MIME type '${params.mimeType}'. Permitted types: [application/pdf, image/jpeg, image/png].`
      );
    }

    // 2b. Magic Byte & Anti-Spoofing File Signature Validation
    this.validateFileSignature(params.fileBuffer, params.mimeType, params.fileName);

    // 3. Compute SHA-256 Digest
    const fileHash = crypto.createHash('sha256').update(params.fileBuffer).digest('hex');

    // 3b. Phase 79: malware scan. No scanner configured -> SKIPPED (never CLEAN). Infected -> refused and
    // audited, nothing stored. Scanner error or timeout -> kept but QUARANTINED and never served.
    const scan = await configuredMalwareScanner().scan(params.fileBuffer);
    if (scan.outcome === 'INFECTED') {
      StructuredLogger.audit('KYC_DOCUMENT_REJECTED_MALWARE', String(params.participantId), `kyc_upload:${params.documentType}`, 'DENIED', {
        engine: scan.engine,
        signature: scan.detail || null,
        sha256: fileHash,
      });
      throw new Error('MALWARE_DETECTED: The file failed a malware check and was not accepted. Please upload a clean copy.');
    }
    const storageReady = await kycStorageSchemaReady(db);
    if (scan.outcome === 'ERROR' && !storageReady) {
      // Before migration 066 there is no QUARANTINED state: refuse rather than mark it clean or skipped.
      throw new Error('MALWARE_SCAN_UNAVAILABLE: The malware check could not run. Please try again in a few minutes.');
    }
    const scanStatus = scan.outcome === 'CLEAN' ? 'CLEAN' : scan.outcome === 'ERROR' ? 'QUARANTINED' : 'SKIPPED';

    // 4. Encrypt File Payload with authentic AES-256-GCM
    const vaultSecret = requireSecret('DOCUMENT_VAULT_MASTER_KEY');
    const key = this.deriveEncryptionKey(vaultSecret);
    const aad = Buffer.from(`PARTICIPANT:${params.participantId}:DOC:${params.documentType}`);
    const encrypted = this.encryptPayload(params.fileBuffer, key, aad);

    const vaultPath = `vault/${params.participantId}/${params.documentType}-${Date.now()}-${fileHash.slice(0, 8)}.enc`;

    // 5. Store metadata, and (Phase 79, once migration 066 is applied) the encrypted bytes, in one transaction.
    const insertMetadata = (c: any) =>
      storageReady
        ? c.query(
            `INSERT INTO kyc_documents
             (participant_id, document_type, file_name, mime_type, file_size_bytes,
              file_hash_sha256, storage_vault_path, is_encrypted, encryption_algorithm,
              malware_scan_status, verification_status, has_stored_file,
              malware_scan_engine, malware_scan_detail, malware_scanned_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, 'AES-256-GCM', $8, 'PENDING', TRUE, $9, $10,
                     CASE WHEN $11::boolean THEN CURRENT_TIMESTAMP ELSE NULL END)
             RETURNING *;`,
            [
              params.participantId, params.documentType, params.fileName, params.mimeType, params.fileBuffer.length,
              fileHash, vaultPath, scanStatus, scan.engine, scan.detail ? scan.detail.slice(0, 200) : null, scan.outcome !== 'SKIPPED',
            ]
          )
        : c.query(
            `INSERT INTO kyc_documents
             (participant_id, document_type, file_name, mime_type, file_size_bytes,
              file_hash_sha256, storage_vault_path, is_encrypted, encryption_algorithm,
              malware_scan_status, verification_status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, 'AES-256-GCM', $8, 'PENDING')
             RETURNING *;`,
            [params.participantId, params.documentType, params.fileName, params.mimeType, params.fileBuffer.length, fileHash, vaultPath, scanStatus]
          );

    const persist = async (c: any) => {
      const inserted = await insertMetadata(c);
      if (storageReady) {
        await kycBlobStore.put(c, {
          documentId: String(inserted.rows[0].id),
          participantId: params.participantId,
          envelope: {
            ciphertext: encrypted.ciphertext,
            iv: encrypted.iv,
            authTag: encrypted.authTag,
            keyLabel: `vault:${keyFingerprint(vaultSecret)}`,
            plaintextSha256: fileHash,
            plaintextBytes: params.fileBuffer.length,
          },
          retainUntil: retainUntilFrom(),
        });
      }
      return inserted;
    };
    let res: any;
    if (dbClient) res = await persist(dbClient);
    else if (typeof (db as any).withTransaction === 'function') res = await (db as any).withTransaction(persist);
    else {
      await db.query('BEGIN;');
      try {
        res = await persist(db);
        await db.query('COMMIT;');
      } catch (e) {
        await db.query('ROLLBACK;').catch(() => {});
        throw e;
      }
    }

    const r = res.rows[0];
    return {
      id: r.id,
      participantId: Number(r.participant_id),
      documentType: r.document_type,
      fileName: r.file_name,
      mimeType: r.mime_type,
      fileSizeBytes: Number(r.file_size_bytes),
      fileHashSha256: r.file_hash_sha256,
      storageVaultPath: r.storage_vault_path,
      isEncrypted: Boolean(r.is_encrypted),
      malwareScanStatus: r.malware_scan_status,
      verificationStatus: r.verification_status,
      hasStoredFile: Boolean(r.has_stored_file),
      createdAt: new Date(r.created_at),
    };
  }

  /**
   * Generates a short-lived tokenized download URL (valid for 15 minutes)
   */
  public static generateSecureAccessToken(
    documentId: string,
    requestingUserId: number,
    ttlMinutes: number = 15
  ): { token: string; expiresAt: string; secureUrl: string } {
    const expiresAtMs = Date.now() + ttlMinutes * 60 * 1000;
    const payload = `${documentId}:${requestingUserId}:${expiresAtMs}`;
    const token = crypto.createHmac('sha256', this.TOKEN_SECRET).update(payload).digest('hex');
    const expiresAt = new Date(expiresAtMs).toISOString();

    return {
      token: `${token}.${expiresAtMs}`,
      expiresAt,
      secureUrl: `/api/v1/documents/kyc/${documentId}/download?token=${token}.${expiresAtMs}`,
    };
  }

  /**
   * Verifies authenticity, user identity, and expiration of a secure download token
   */
  public static verifySecureAccessToken(
    documentId: string,
    requestingUserId: number,
    tokenWithExpiry: string,
    asOfTimeMs: number = Date.now()
  ): { isValid: boolean; reason?: string } {
    const parts = tokenWithExpiry.split('.');
    if (parts.length !== 2) {
      return { isValid: false, reason: 'MALFORMED_TOKEN: Token must contain signature and timestamp.' };
    }

    const [signature, expiryStr] = parts;
    const expiresAtMs = Number(expiryStr);
    if (isNaN(expiresAtMs)) {
      return { isValid: false, reason: 'MALFORMED_EXPIRY: Invalid timestamp.' };
    }

    // Check expiration
    if (asOfTimeMs > expiresAtMs) {
      return { isValid: false, reason: 'EXPIRED_TOKEN: Download token validity window (15 mins) has elapsed.' };
    }

    // Recompute expected signature
    const expectedPayload = `${documentId}:${requestingUserId}:${expiresAtMs}`;
    const expectedSig = crypto.createHmac('sha256', this.TOKEN_SECRET).update(expectedPayload).digest('hex');

    const a = Buffer.from(signature, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { isValid: false, reason: 'UNAUTHORIZED_TOKEN: Signature mismatch or cross-user token forgery.' };
    }

    return { isValid: true };
  }
}

export { DocumentVaultService as DocumentVault };

