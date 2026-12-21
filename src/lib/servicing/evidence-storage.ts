// =============================================================================
// Servicing Evidence Storage & Byte Authenticity Service (Phase 25 Durable Upgrade)
//
// Phase 25 Architecture:
//   - Replaces ephemeral process-local in-memory Map with durable PostgreSQL-backed
//     encrypted byte storage (p2p_servicing_evidence_objects).
//   - Uses existing approved DocumentVaultService AES-256-GCM authenticated
//     encryption & configured vault/master key derivation (never stores plaintext).
//   - Binds unique 12-byte nonces + 16-byte GCM authentication tags + canonical AAD
//     (URI, agreementId, installmentId, version) to prevent ciphertext swapping.
//   - Tracks PMLA 5-year statutory retention deadline & Legal Hold enforcement.
//   - Exposes explicit ServicingEvidenceStorageAdapter interface plus fail-closed
//     CloudKmsWormEvidenceAdapterBoundary for future KMS + S3 Object Lock WORM.
// =============================================================================

import crypto from 'crypto';
import path from 'path';
import { DatabaseClient, PostgresConnectionManager } from '@/db/client';
import { DocumentVaultService } from '@/lib/security/document-vault';
import {
  LEGACY_BUILT_IN_SECRETS,
  SecretNotConfiguredError,
  isTestHarness,
  keyFingerprint,
  secretProblem,
  servicingEvidenceSecretSource,
} from '@/lib/security/vault-keys';
import { SecurityCrypto } from '@/lib/security/crypto';
import { StatutoryRetentionEngine } from '@/lib/security/retention-engine';

export interface StoredEvidenceMetadata {
  id: string;
  objectUuid: string;
  evidenceDocumentUri: string;
  agreementId: bigint;
  installmentId: bigint;
  uploadedByUserId: bigint;
  participantId: bigint | null;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileHashSha256: string;
  version: number;
  encryptionAlgorithm: 'AES-256-GCM';
  encryptionKeyVersion: string;
  storageBackend: string;
  retentionCategory: string;
  retentionUntil: Date;
  isLegalHold: boolean;
  legalHoldReason: string | null;
  legalHoldPlacedBy: bigint | null;
  legalHoldPlacedAt: Date | null;
  isTampered: boolean;
  deletedAt: Date | null;
  uploadedAt: Date;
  updatedAt: Date;
}

export interface StoredEvidenceResult {
  objectUuid: string;
  evidenceDocumentUri: string;
  fileHashSha256: string;
  fileSizeBytes: number;
  fileName: string;
  mimeType: string;
  version: number;
  retentionUntil: string;
  isLegalHold: boolean;
  storageBackend: string;
}

export interface RetrievedEvidenceResult {
  rawBytes: Buffer;
  fileHashSha256: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  version: number;
  isTampered: boolean;
  metadata: StoredEvidenceMetadata;
}

export interface WriteEvidenceInput {
  agreementId: bigint;
  installmentId: bigint;
  fileName: string;
  mimeType: string;
  rawBytes: Buffer;
  uploadedByUserId: bigint;
  participantId?: bigint | null;
  retentionMonths?: number;
}

export interface ReplaceEvidenceInput {
  evidenceDocumentUri: string;
  newRawBytes: Buffer;
  fileName: string;
  mimeType: string;
  actor: EvidenceAccessActor;
}

export interface EvidenceAccessActor {
  userId: bigint;
  role: string;
  participantId?: bigint | null;
}

export interface EvidenceIntegrityResult {
  isValid: boolean;
  digest: string;
  error?: string;
  storageBackend?: string;
}

export interface EvidenceDeletionResult {
  deleted: boolean;
  evidenceDocumentUri: string;
  deletedAt: Date;
  reason: string;
}

export interface CloudWormBoundaryConfig {
  kmsKeyArn?: string;
  kmsRegion?: string;
  s3Endpoint?: string;
  s3Bucket?: string;
  objectLockMode?: 'GOVERNANCE' | 'COMPLIANCE';
}

/**
 * Explicit adapter boundary for Servicing Evidence Storage backends
 * (Staging PostgreSQL Encrypted Vault vs future Cloud KMS + S3 Object Lock WORM).
 */
export interface ServicingEvidenceStorageAdapter {
  readonly adapterId: string;
  readonly isDurable: boolean;
  readonly cloudKmsIntegrated: boolean;
  readonly wormObjectLockIntegrated: boolean;

  write(input: WriteEvidenceInput, dbClient?: DatabaseClient): Promise<StoredEvidenceMetadata>;
  read(evidenceDocumentUri: string, actor: EvidenceAccessActor, dbClient?: DatabaseClient): Promise<RetrievedEvidenceResult>;
  getMetadata(evidenceDocumentUri: string, actor: EvidenceAccessActor, dbClient?: DatabaseClient): Promise<StoredEvidenceMetadata>;
  listMetadata(
    actor: EvidenceAccessActor,
    filters?: { agreementId?: bigint; participantId?: bigint; limit?: number },
    dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata[]>;
  verifyIntegrity(evidenceDocumentUri: string, expectedSha256?: string, dbClient?: DatabaseClient): Promise<EvidenceIntegrityResult>;
  replace(input: ReplaceEvidenceInput, dbClient?: DatabaseClient): Promise<StoredEvidenceMetadata>;
  setLegalHold(
    evidenceDocumentUri: string,
    holdActive: boolean,
    reason: string,
    actor: EvidenceAccessActor,
    dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata>;
  deleteIfPermitted(
    evidenceDocumentUri: string,
    actor: EvidenceAccessActor,
    reason: string,
    options?: { asOfDate?: Date },
    dbClient?: DatabaseClient
  ): Promise<EvidenceDeletionResult>;
}

export const SERVICING_EVIDENCE_STORAGE_ARCHITECTURE = {
  storageEngine: 'POSTGRESQL_ENCRYPTED_BYTE_VAULT_STAGING' as const,
  persistenceMode: 'DURABLE_POSTGRESQL_BYTEA' as const,
  encryptionAlgorithm: 'AES-256-GCM' as const,
  cloudS3WormStorageStatus: 'NOT_INTEGRATED' as const,
  cloudKmsHsmStatus: 'NOT_INTEGRATED' as const,
  isProductionReady: false,
  productionBlocker: true,
  disclosureNotes:
    'STAGING_DURABLE_POSTGRES_ACTIVE / CLOUD_WORM_NOT_INTEGRATED: Servicing evidence documents are AES-256-GCM encrypted at rest in PostgreSQL BYTEA with PMLA 5-year retention and legal-hold guards. External Cloud S3 Object Lock (WORM) and AWS/GCP KMS HSM envelope encryption remain NOT_INTEGRATED until production cutover.',
} as const;

const STAFF_READ_ROLES = new Set([
  'ADMIN',
  'OPERATIONS',
  'OPERATIONS_CHECKER',
  'SERVICING_CHECKER',
  'COMPLIANCE',
  'AUDITOR',
]);

const STAFF_LEGAL_HOLD_ROLES = new Set(['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER']);
const STAFF_DELETE_ROLES = new Set(['ADMIN', 'COMPLIANCE']);

function toBuffer(value: unknown, label: string): Buffer {
  if (Buffer.isBuffer(value)) {
    return value;
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  if (typeof value === 'string') {
    if (value.startsWith('\\x') || value.startsWith('\\X')) {
      return Buffer.from(value.slice(2), 'hex');
    }
    return Buffer.from(value, 'hex');
  }
  throw new Error(`ERR_CORRUPT_EVIDENCE_BINARY: Invalid binary column representation for ${label}.`);
}

/** Phase 78: label stored with objects written under a known key (fingerprint, not the key). */
export const SERVICING_EVIDENCE_KEY_VERSION_PREFIX = 'v2-docvault-hmac:';

/** The AES-256 key for servicing evidence, derived from the configured secret. */
export function deriveServicingEvidenceKey(secret: string): Buffer {
  const baseKey = DocumentVaultService.deriveEncryptionKey(secret);
  return crypto.createHmac('sha256', baseKey).update('BANKSCART_SERVICING_EVIDENCE_VAULT_V1').digest();
}

export function servicingEvidenceKeyVersion(secret: string): string {
  return `${SERVICING_EVIDENCE_KEY_VERSION_PREFIX}${keyFingerprint(secret)}`;
}

export function buildEvidenceAad(
  evidenceDocumentUri: string,
  agreementId: bigint,
  installmentId: bigint,
  version: number
): Buffer {
  return Buffer.from(
    `URI:${evidenceDocumentUri}|AGREEMENT:${agreementId.toString()}|INST:${installmentId.toString()}|VER:${version}`,
    'utf8'
  );
}

function mapRowToMetadata(row: any): StoredEvidenceMetadata {
  return {
    id: String(row.id),
    objectUuid: String(row.object_uuid),
    evidenceDocumentUri: String(row.evidence_document_uri),
    agreementId: BigInt(row.agreement_id),
    installmentId: BigInt(row.installment_id),
    uploadedByUserId: BigInt(row.uploaded_by_user_id),
    participantId: row.participant_id !== null && row.participant_id !== undefined ? BigInt(row.participant_id) : null,
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
    fileSizeBytes: Number(row.file_size_bytes),
    fileHashSha256: String(row.raw_bytes_sha256),
    version: Number(row.version),
    encryptionAlgorithm: 'AES-256-GCM',
    encryptionKeyVersion: String(row.encryption_key_version),
    storageBackend: String(row.storage_backend),
    retentionCategory: String(row.retention_category),
    retentionUntil: new Date(row.retention_until),
    isLegalHold: Boolean(row.is_legal_hold),
    legalHoldReason: row.legal_hold_reason ? String(row.legal_hold_reason) : null,
    legalHoldPlacedBy:
      row.legal_hold_placed_by !== null && row.legal_hold_placed_by !== undefined
        ? BigInt(row.legal_hold_placed_by)
        : null,
    legalHoldPlacedAt: row.legal_hold_placed_at ? new Date(row.legal_hold_placed_at) : null,
    isTampered: Boolean(row.is_tampered),
    deletedAt: row.deleted_at ? new Date(row.deleted_at) : null,
    uploadedAt: new Date(row.uploaded_at),
    updatedAt: new Date(row.updated_at),
  };
}

/**
 * Durable PostgreSQL-backed Encrypted Vault Adapter for Staging.
 */
export class PostgresServicingEvidenceAdapter implements ServicingEvidenceStorageAdapter {
  public readonly adapterId = 'POSTGRESQL_ENCRYPTED_BYTE_VAULT_STAGING';
  public readonly isDurable = true;
  public readonly cloudKmsIntegrated = false;
  public readonly wormObjectLockIntegrated = false;

  /** Rows written before Phase 78 carry this label; the key behind it is not recorded. */
  public static readonly LEGACY_KEY_VERSION = 'v1-docvault-hmac';

  /**
   * Phase 78: the secret is taken from SERVICING_VAULT_KEY, then DOCUMENT_VAULT_MASTER_KEY, then
   * ENCRYPTION_MASTER_KEY (unchanged precedence). There is no built-in fallback outside the test
   * harness; a missing or placeholder value stops the operation with a plain-language error.
   */
  private resolveVaultSecret(): string {
    const source = servicingEvidenceSecretSource();
    if (!source) {
      if (isTestHarness()) return LEGACY_BUILT_IN_SECRETS.DOCUMENT_VAULT_MASTER_KEY;
      throw new SecretNotConfiguredError(
        'DOCUMENT_VAULT_MASTER_KEY',
        'no key is set for encrypted servicing evidence (SERVICING_VAULT_KEY, DOCUMENT_VAULT_MASTER_KEY or ENCRYPTION_MASTER_KEY)'
      );
    }
    if (!isTestHarness()) {
      const rule = source.variable === 'ENCRYPTION_MASTER_KEY' ? 'ENCRYPTION_MASTER_KEY' : 'DOCUMENT_VAULT_MASTER_KEY';
      const problem = secretProblem(rule, source.value);
      if (problem) throw new SecretNotConfiguredError(source.variable, problem);
    }
    return source.value;
  }

  private deriveVaultKey(): Buffer {
    return deriveServicingEvidenceKey(this.resolveVaultSecret());
  }

  /** Stored beside each object so a key change is detected instead of looking like tampering. */
  private currentKeyVersion(): string {
    return servicingEvidenceKeyVersion(this.resolveVaultSecret());
  }

  private async resolveParticipantForAgreement(
    db: DatabaseClient,
    agreementId: bigint,
    explicitParticipantId?: bigint | null
  ): Promise<bigint | null> {
    if (explicitParticipantId !== undefined && explicitParticipantId !== null) {
      return explicitParticipantId;
    }
    try {
      const res = await db.query<{ borrower_id: string | number }>(
        `SELECT borrower_id FROM p2p_loan_agreements WHERE id = $1 LIMIT 1;`,
        [agreementId.toString()]
      );
      if (res.rows.length > 0 && res.rows[0].borrower_id !== null && res.rows[0].borrower_id !== undefined) {
        return BigInt(res.rows[0].borrower_id);
      }
    } catch {
      // Isolated unit tests may use synthetic agreement IDs before agreement rows exist.
    }
    return null;
  }

  private async assertReadAuthorized(
    db: DatabaseClient,
    record: StoredEvidenceMetadata,
    actor: EvidenceAccessActor,
    evidenceDocumentUri: string
  ): Promise<void> {
    const role = (actor.role || '').trim().toUpperCase();
    if (STAFF_READ_ROLES.has(role)) {
      return;
    }

    if (role !== 'ANONYMOUS' && record.uploadedByUserId === actor.userId) {
      return;
    }

    if (actor.participantId !== undefined && actor.participantId !== null && (role === 'BORROWER' || role === 'LENDER')) {
      if (record.participantId !== null && record.participantId === actor.participantId) {
        return;
      }

      if (role === 'BORROWER') {
        const agRes = await db.query<{ id: string }>(
          `SELECT id FROM p2p_loan_agreements WHERE id = $1 AND borrower_id = $2 LIMIT 1;`,
          [record.agreementId.toString(), actor.participantId.toString()]
        );
        if (agRes.rows.length > 0) {
          return;
        }
      }

      if (role === 'LENDER') {
        const partRes = await db.query<{ id: string }>(
          `SELECT id FROM p2p_loan_agreement_lender_participations
           WHERE agreement_id = $1 AND lender_id = $2 LIMIT 1;`,
          [record.agreementId.toString(), actor.participantId.toString()]
        );
        if (partRes.rows.length > 0) {
          return;
        }
      }
    }

    throw new Error(
      `UNAUTHORIZED_EVIDENCE_ACCESS: User ${actor.userId.toString()} with role '${actor.role}' is not authorized to access evidence document '${evidenceDocumentUri}'.`
    );
  }

  private decryptAndVerifyRow(row: any): { rawBytes: Buffer; rawBytesSha256: string; metadata: StoredEvidenceMetadata } {
    const metadata = mapRowToMetadata(row);
    const encryptedPayload = toBuffer(row.encrypted_payload, 'encrypted_payload');
    const iv = toBuffer(row.encryption_iv, 'encryption_iv');
    const authTag = toBuffer(row.encryption_auth_tag, 'encryption_auth_tag');

    if (iv.length !== 12 || authTag.length !== 16 || encryptedPayload.length === 0) {
      throw new Error(
        `ERR_CORRUPT_EVIDENCE_OBJECT: Stored cryptographic envelope for '${metadata.evidenceDocumentUri}' is malformed.`
      );
    }

    const storedKeyVersion = String(row.encryption_key_version || '');
    if (storedKeyVersion.startsWith(SERVICING_EVIDENCE_KEY_VERSION_PREFIX) && storedKeyVersion !== this.currentKeyVersion()) {
      throw new Error(
        `ERR_EVIDENCE_KEY_CHANGED: '${metadata.evidenceDocumentUri}' was encrypted with a different vault key than the one now configured. ` +
          'Run the owner re-key script (docs/operations/VAULT_KEYS.md) with the previous key available.'
      );
    }
    const key = this.deriveVaultKey();
    const aad = buildEvidenceAad(
      metadata.evidenceDocumentUri,
      metadata.agreementId,
      metadata.installmentId,
      metadata.version
    );

    let decryptedBytes: Buffer;
    try {
      decryptedBytes = DocumentVaultService.decryptPayload(
        { ciphertext: encryptedPayload, iv, authTag },
        key,
        aad
      );
    } catch {
      throw new Error(
        `TAMPERED_EVIDENCE_CIPHERTEXT: Authentication tag mismatch for '${metadata.evidenceDocumentUri}'. Payload or metadata may have been tampered with.`
      );
    }

    const computedSha256 = crypto.createHash('sha256').update(decryptedBytes).digest('hex');
    const expectedDigestBuf = Buffer.from(metadata.fileHashSha256.toLowerCase(), 'utf8');
    const computedDigestBuf = Buffer.from(computedSha256.toLowerCase(), 'utf8');
    const digestsMatch =
      expectedDigestBuf.length === computedDigestBuf.length &&
      crypto.timingSafeEqual(expectedDigestBuf, computedDigestBuf);

    if (metadata.isTampered || !digestsMatch) {
      throw new Error(
        `TAMPERED_EVIDENCE_DIGEST_MISMATCH: Retrieved document bytes SHA-256 (${computedSha256}) failed verification against stored digest (${metadata.fileHashSha256}).`
      );
    }

    return {
      rawBytes: decryptedBytes,
      rawBytesSha256: computedSha256,
      metadata,
    };
  }

  public async write(input: WriteEvidenceInput, dbClient?: DatabaseClient): Promise<StoredEvidenceMetadata> {
    if (!input.rawBytes || input.rawBytes.length === 0) {
      throw new Error('ERR_EMPTY_FILE: Evidence document bytes cannot be empty.');
    }

    if (input.rawBytes.length > ServicingEvidenceStorage.MAX_FILE_SIZE_BYTES) {
      throw new Error(
        `ERR_FILE_TOO_LARGE: Document size (${input.rawBytes.length} bytes) exceeds maximum allowable limit of 10MB.`
      );
    }

    const normalizedMime = ServicingEvidenceStorage.validateFilePayload(
      input.rawBytes,
      input.mimeType,
      input.fileName
    );

    const db = dbClient || (await PostgresConnectionManager.getClient());
    const participantId = await this.resolveParticipantForAgreement(
      db,
      input.agreementId,
      input.participantId
    );

    const rawBytesSha256 = crypto.createHash('sha256').update(input.rawBytes).digest('hex');
    const docUuid = crypto.randomUUID();
    const evidenceDocumentUri = `vault://servicing/evidence/${input.agreementId.toString()}/${input.installmentId.toString()}/${docUuid}.enc`;
    const version = 1;

    const key = this.deriveVaultKey();
    const aad = buildEvidenceAad(evidenceDocumentUri, input.agreementId, input.installmentId, version);
    const encrypted = DocumentVaultService.encryptPayload(input.rawBytes, key, aad);

    const now = new Date();
    const retentionMonths =
      input.retentionMonths && input.retentionMonths >= StatutoryRetentionEngine.PMLA_RETENTION_MONTHS
        ? input.retentionMonths
        : StatutoryRetentionEngine.PMLA_RETENTION_MONTHS;
    const retentionUntil = StatutoryRetentionEngine.calculateRetentionEndDate(now, retentionMonths);

    const res = await db.query<any>(
      `INSERT INTO p2p_servicing_evidence_objects (
         object_uuid, evidence_document_uri, agreement_id, installment_id,
         uploaded_by_user_id, participant_id, file_name, mime_type,
         file_size_bytes, raw_bytes_sha256, encrypted_payload,
         encryption_iv, encryption_auth_tag, encryption_algorithm,
         encryption_key_version, version, storage_backend,
         is_tampered, retention_category, retention_until,
         is_legal_hold, uploaded_at, updated_at
       ) VALUES (
         $1::uuid, $2, $3::bigint, $4::bigint,
         $5::bigint, $6::bigint, $7, $8,
         $9::int, $10, $11::bytea,
         $12::bytea, $13::bytea, $14,
         $15, $16::int, $17,
         FALSE, 'TRANSACTION_RECORDS', $18::timestamptz,
         FALSE, $19::timestamptz, $19::timestamptz
       )
       RETURNING *;`,
      [
        docUuid,
        evidenceDocumentUri,
        input.agreementId.toString(),
        input.installmentId.toString(),
        input.uploadedByUserId.toString(),
        participantId !== null ? participantId.toString() : null,
        input.fileName,
        normalizedMime,
        input.rawBytes.length,
        rawBytesSha256,
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.authTag,
        encrypted.algorithm,
        this.currentKeyVersion(),
        version,
        this.adapterId,
        retentionUntil.toISOString(),
        now.toISOString(),
      ]
    );

    return mapRowToMetadata(res.rows[0]);
  }

  public async read(
    evidenceDocumentUri: string,
    actor: EvidenceAccessActor,
    dbClient?: DatabaseClient
  ): Promise<RetrievedEvidenceResult> {
    if (!evidenceDocumentUri) {
      throw new Error('ERR_EVIDENCE_FILE_NOT_FOUND: Evidence URI is required.');
    }
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const res = await db.query<any>(
      `SELECT * FROM p2p_servicing_evidence_objects
       WHERE evidence_document_uri = $1 AND deleted_at IS NULL
       LIMIT 1;`,
      [evidenceDocumentUri]
    );

    if (res.rows.length === 0) {
      throw new Error(
        `ERR_EVIDENCE_FILE_NOT_FOUND: Evidence document '${evidenceDocumentUri}' does not exist in storage.`
      );
    }

    const row = res.rows[0];
    const prelimMeta = mapRowToMetadata(row);
    await this.assertReadAuthorized(db, prelimMeta, actor, evidenceDocumentUri);

    const verified = this.decryptAndVerifyRow(row);
    return {
      rawBytes: verified.rawBytes,
      fileHashSha256: verified.rawBytesSha256,
      fileName: verified.metadata.fileName,
      mimeType: verified.metadata.mimeType,
      fileSizeBytes: verified.rawBytes.length,
      version: verified.metadata.version,
      isTampered: verified.metadata.isTampered,
      metadata: verified.metadata,
    };
  }

  public async getMetadata(
    evidenceDocumentUri: string,
    actor: EvidenceAccessActor,
    dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata> {
    if (!evidenceDocumentUri) {
      throw new Error('ERR_EVIDENCE_FILE_NOT_FOUND: Evidence URI is required.');
    }
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const res = await db.query<any>(
      `SELECT id, object_uuid, evidence_document_uri, agreement_id, installment_id,
              uploaded_by_user_id, participant_id, file_name, mime_type,
              file_size_bytes, raw_bytes_sha256, version, encryption_algorithm,
              encryption_key_version, storage_backend, retention_category,
              retention_until, is_legal_hold, legal_hold_reason,
              legal_hold_placed_by, legal_hold_placed_at, is_tampered,
              deleted_at, uploaded_at, updated_at
       FROM p2p_servicing_evidence_objects
       WHERE evidence_document_uri = $1 AND deleted_at IS NULL
       LIMIT 1;`,
      [evidenceDocumentUri]
    );

    if (res.rows.length === 0) {
      throw new Error(
        `ERR_EVIDENCE_FILE_NOT_FOUND: Evidence document '${evidenceDocumentUri}' does not exist in storage.`
      );
    }

    const meta = mapRowToMetadata(res.rows[0]);
    await this.assertReadAuthorized(db, meta, actor, evidenceDocumentUri);
    return meta;
  }

  public async listMetadata(
    actor: EvidenceAccessActor,
    filters?: { agreementId?: bigint; participantId?: bigint; limit?: number },
    dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata[]> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const role = (actor.role || '').trim().toUpperCase();
    const limit = Math.min(100, Math.max(1, filters?.limit ?? 50));

    const conditions: string[] = ['deleted_at IS NULL'];
    const params: any[] = [];

    if (!STAFF_READ_ROLES.has(role)) {
      if (role !== 'BORROWER' && role !== 'LENDER') {
        throw new Error(
          `UNAUTHORIZED_EVIDENCE_ACCESS: Role '${actor.role}' is not authorized to list servicing evidence.`
        );
      }
      if (actor.participantId === undefined || actor.participantId === null) {
        throw new Error(
          `UNAUTHORIZED_EVIDENCE_ACCESS: Participant context required for role '${actor.role}'.`
        );
      }
      params.push(actor.userId.toString());
      const userIdx = params.length;
      params.push(actor.participantId.toString());
      const partIdx = params.length;

      if (role === 'BORROWER') {
        conditions.push(
          `(uploaded_by_user_id = $${userIdx}::bigint OR participant_id = $${partIdx}::bigint OR EXISTS (
            SELECT 1 FROM p2p_loan_agreements a WHERE a.id = agreement_id AND a.borrower_id = $${partIdx}::bigint
          ))`
        );
      } else {
        conditions.push(
          `(uploaded_by_user_id = $${userIdx}::bigint OR participant_id = $${partIdx}::bigint OR EXISTS (
            SELECT 1 FROM p2p_loan_agreement_lender_participations lp WHERE lp.agreement_id = agreement_id AND lp.lender_id = $${partIdx}::bigint
          ))`
        );
      }
    } else if (filters?.participantId !== undefined) {
      params.push(filters.participantId.toString());
      conditions.push(`participant_id = $${params.length}::bigint`);
    }

    if (filters?.agreementId !== undefined) {
      params.push(filters.agreementId.toString());
      conditions.push(`agreement_id = $${params.length}::bigint`);
    }

    params.push(limit);
    const res = await db.query<any>(
      `SELECT id, object_uuid, evidence_document_uri, agreement_id, installment_id,
              uploaded_by_user_id, participant_id, file_name, mime_type,
              file_size_bytes, raw_bytes_sha256, version, encryption_algorithm,
              encryption_key_version, storage_backend, retention_category,
              retention_until, is_legal_hold, legal_hold_reason,
              legal_hold_placed_by, legal_hold_placed_at, is_tampered,
              deleted_at, uploaded_at, updated_at
       FROM p2p_servicing_evidence_objects
       WHERE ${conditions.join(' AND ')}
       ORDER BY uploaded_at DESC, id DESC
       LIMIT $${params.length}::int;`,
      params
    );

    return res.rows.map(mapRowToMetadata);
  }

  public async verifyIntegrity(
    evidenceDocumentUri: string,
    expectedSha256?: string,
    dbClient?: DatabaseClient
  ): Promise<EvidenceIntegrityResult> {
    if (!evidenceDocumentUri) {
      return { isValid: false, digest: '', error: 'ERR_EVIDENCE_URI_EMPTY: Evidence URI is missing.' };
    }

    const db = dbClient || (await PostgresConnectionManager.getClient());
    const res = await db.query<any>(
      `SELECT * FROM p2p_servicing_evidence_objects
       WHERE evidence_document_uri = $1 AND deleted_at IS NULL
       LIMIT 1;`,
      [evidenceDocumentUri]
    );

    if (res.rows.length === 0) {
      return {
        isValid: false,
        digest: '',
        error: `ERR_EVIDENCE_FILE_NOT_FOUND: Document '${evidenceDocumentUri}' not found in storage.`,
      };
    }

    const row = res.rows[0];
    if (Boolean(row.is_tampered)) {
      return {
        isValid: false,
        digest: '',
        storageBackend: String(row.storage_backend),
        error: `TAMPERED_EVIDENCE_DIGEST_MISMATCH: Document '${evidenceDocumentUri}' failed integrity check (tampered).`,
      };
    }

    try {
      const verified = this.decryptAndVerifyRow(row);
      if (expectedSha256 && expectedSha256.toLowerCase() !== verified.rawBytesSha256.toLowerCase()) {
        return {
          isValid: false,
          digest: verified.rawBytesSha256,
          storageBackend: verified.metadata.storageBackend,
          error: `ERR_EVIDENCE_HASH_MISMATCH: Computed digest '${verified.rawBytesSha256}' does not match expected '${expectedSha256}'.`,
        };
      }
      return {
        isValid: true,
        digest: verified.rawBytesSha256,
        storageBackend: verified.metadata.storageBackend,
      };
    } catch (err: any) {
      return {
        isValid: false,
        digest: '',
        storageBackend: String(row.storage_backend),
        error: err?.message || 'ERR_EVIDENCE_INTEGRITY_FAILED',
      };
    }
  }

  public async replace(input: ReplaceEvidenceInput, dbClient?: DatabaseClient): Promise<StoredEvidenceMetadata> {
    if (!input.newRawBytes || input.newRawBytes.length === 0) {
      throw new Error('ERR_EMPTY_FILE: Evidence document bytes cannot be empty.');
    }

    if (input.newRawBytes.length > ServicingEvidenceStorage.MAX_FILE_SIZE_BYTES) {
      throw new Error(
        `ERR_FILE_TOO_LARGE: Document size (${input.newRawBytes.length} bytes) exceeds maximum allowable limit of 10MB.`
      );
    }

    const normalizedMime = ServicingEvidenceStorage.validateFilePayload(
      input.newRawBytes,
      input.mimeType,
      input.fileName
    );

    const db = dbClient || (await PostgresConnectionManager.getClient());
    const existingRes = await db.query<any>(
      `SELECT * FROM p2p_servicing_evidence_objects
       WHERE evidence_document_uri = $1 AND deleted_at IS NULL
       LIMIT 1;`,
      [input.evidenceDocumentUri]
    );

    if (existingRes.rows.length === 0) {
      throw new Error(
        `ERR_EVIDENCE_FILE_NOT_FOUND: Cannot replace non-existent document '${input.evidenceDocumentUri}'.`
      );
    }

    const existing = mapRowToMetadata(existingRes.rows[0]);
    await this.assertReadAuthorized(db, existing, input.actor, input.evidenceDocumentUri);

    if (existing.isLegalHold) {
      throw new Error(
        `ERR_EVIDENCE_LEGAL_HOLD_ACTIVE: Cannot overwrite evidence '${input.evidenceDocumentUri}' while under Legal Hold.`
      );
    }

    const nextVersion = existing.version + 1;
    const newRawSha256 = crypto.createHash('sha256').update(input.newRawBytes).digest('hex');
    const key = this.deriveVaultKey();
    const aad = buildEvidenceAad(
      existing.evidenceDocumentUri,
      existing.agreementId,
      existing.installmentId,
      nextVersion
    );
    const encrypted = DocumentVaultService.encryptPayload(input.newRawBytes, key, aad);

    const updRes = await db.query<any>(
      `UPDATE p2p_servicing_evidence_objects
       SET file_name = $1,
           mime_type = $2,
           file_size_bytes = $3::int,
           raw_bytes_sha256 = $4,
           encrypted_payload = $5::bytea,
           encryption_iv = $6::bytea,
           encryption_auth_tag = $7::bytea,
           encryption_key_version = $8,
           version = $9::int,
           uploaded_by_user_id = $10::bigint,
           is_tampered = FALSE,
           uploaded_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE evidence_document_uri = $11 AND deleted_at IS NULL
       RETURNING *;`,
      [
        input.fileName,
        normalizedMime,
        input.newRawBytes.length,
        newRawSha256,
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.authTag,
        this.currentKeyVersion(),
        nextVersion,
        input.actor.userId.toString(),
        existing.evidenceDocumentUri,
      ]
    );

    return mapRowToMetadata(updRes.rows[0]);
  }

  public async setLegalHold(
    evidenceDocumentUri: string,
    holdActive: boolean,
    reason: string,
    actor: EvidenceAccessActor,
    dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata> {
    const role = (actor.role || '').trim().toUpperCase();
    if (!STAFF_LEGAL_HOLD_ROLES.has(role)) {
      throw new Error(
        `UNAUTHORIZED_LEGAL_HOLD_MUTATION: Role '${actor.role}' is not authorized to mutate Legal Hold status.`
      );
    }
    if (!reason || reason.trim().length < 3) {
      throw new Error('ERR_LEGAL_HOLD_REASON_REQUIRED: Legal hold reason must be at least 3 characters.');
    }

    const db = dbClient || (await PostgresConnectionManager.getClient());
    const updRes = await db.query<any>(
      `UPDATE p2p_servicing_evidence_objects
       SET is_legal_hold = $1::boolean,
           legal_hold_reason = $2,
           legal_hold_placed_by = $3::bigint,
           legal_hold_placed_at = CASE WHEN $1::boolean THEN CURRENT_TIMESTAMP ELSE legal_hold_placed_at END,
           updated_at = CURRENT_TIMESTAMP
       WHERE evidence_document_uri = $4 AND deleted_at IS NULL
       RETURNING *;`,
      [holdActive, reason.trim(), actor.userId.toString(), evidenceDocumentUri]
    );

    if (updRes.rows.length === 0) {
      throw new Error(
        `ERR_EVIDENCE_FILE_NOT_FOUND: Evidence document '${evidenceDocumentUri}' does not exist in storage.`
      );
    }

    return mapRowToMetadata(updRes.rows[0]);
  }

  public async deleteIfPermitted(
    evidenceDocumentUri: string,
    actor: EvidenceAccessActor,
    reason: string,
    options?: { asOfDate?: Date },
    dbClient?: DatabaseClient
  ): Promise<EvidenceDeletionResult> {
    const role = (actor.role || '').trim().toUpperCase();
    if (!STAFF_DELETE_ROLES.has(role)) {
      throw new Error(
        `UNAUTHORIZED_EVIDENCE_DELETION: Role '${actor.role}' is not authorized to delete servicing evidence.`
      );
    }
    if (!reason || reason.trim().length < 3) {
      throw new Error('ERR_DELETION_REASON_REQUIRED: Deletion reason must be at least 3 characters.');
    }

    const db = dbClient || (await PostgresConnectionManager.getClient());
    const existingRes = await db.query<any>(
      `SELECT * FROM p2p_servicing_evidence_objects
       WHERE evidence_document_uri = $1 AND deleted_at IS NULL
       LIMIT 1;`,
      [evidenceDocumentUri]
    );

    if (existingRes.rows.length === 0) {
      throw new Error(
        `ERR_EVIDENCE_FILE_NOT_FOUND: Evidence document '${evidenceDocumentUri}' does not exist or was already deleted.`
      );
    }

    const existing = mapRowToMetadata(existingRes.rows[0]);

    // 1. Object-level Legal Hold guard
    if (existing.isLegalHold) {
      throw new Error(
        `LEGAL_HOLD_DELETION_PROHIBITED: Evidence '${evidenceDocumentUri}' is frozen under active Legal Hold.`
      );
    }

    // 2. Participant-level Legal Hold guard in record_retention_entries
    if (existing.participantId !== null) {
      try {
        const holdRes = await db.query<{ count: string | number }>(
          `SELECT COUNT(*)::int AS count FROM record_retention_entries
           WHERE participant_id = $1::bigint AND is_legal_hold = TRUE;`,
          [existing.participantId.toString()]
        );
        if (Number(holdRes.rows[0]?.count || 0) > 0) {
          throw new Error(
            `LEGAL_HOLD_DELETION_PROHIBITED: Participant ${existing.participantId.toString()} holds an active statutory Legal Hold in record_retention_entries.`
          );
        }
      } catch (err: any) {
        if (err?.message?.includes('LEGAL_HOLD_DELETION_PROHIBITED')) {
          throw err;
        }
      }
    }

    // 3. Statutory PMLA 5-year retention deadline guard
    const effectiveNow = options?.asOfDate || new Date();
    if (effectiveNow < existing.retentionUntil) {
      throw new Error(
        `STATUTORY_RETENTION_DELETION_PROHIBITED: Evidence '${evidenceDocumentUri}' is subject to PMLA 5-year retention until ${existing.retentionUntil.toISOString()}.`
      );
    }

    // 4. Active reconciliation case dependency guard
    try {
      const refRes = await db.query<{ count: string | number }>(
        `SELECT COUNT(*)::int AS count
         FROM p2p_chronology_reconciliation_events e
         JOIN p2p_chronology_reconciliation_cases c ON c.id = e.case_id
         WHERE e.evidence_document_uri = $1
           AND c.status IN ('SUBMITTED', 'APPROVED', 'EXECUTED');`,
        [evidenceDocumentUri]
      );
      if (Number(refRes.rows[0]?.count || 0) > 0) {
        throw new Error(
          `ERR_EVIDENCE_REFERENCED_BY_ACTIVE_CASE: Evidence '${evidenceDocumentUri}' is bound to a submitted/approved/executed reconciliation case.`
        );
      }
    } catch (err: any) {
      if (err?.message?.includes('ERR_EVIDENCE_REFERENCED_BY_ACTIVE_CASE')) {
        throw err;
      }
    }

    const deletedAt = new Date();
    const updRes = await db.query<any>(
      `UPDATE p2p_servicing_evidence_objects
       SET deleted_at = $1::timestamptz,
           deleted_by_user_id = $2::bigint,
           deletion_reason = $3,
           updated_at = $1::timestamptz
       WHERE evidence_document_uri = $4
         AND deleted_at IS NULL
         AND is_legal_hold = FALSE
       RETURNING deleted_at;`,
      [deletedAt.toISOString(), actor.userId.toString(), reason.trim(), evidenceDocumentUri]
    );

    if (updRes.rows.length === 0) {
      throw new Error(
        `LEGAL_HOLD_DELETION_PROHIBITED: Deletion blocked atomically because '${evidenceDocumentUri}' was deleted or placed under Legal Hold concurrently.`
      );
    }

    return {
      deleted: true,
      evidenceDocumentUri,
      deletedAt: new Date(updRes.rows[0].deleted_at),
      reason: reason.trim(),
    };
  }
}

/**
 * Fail-closed adapter boundary reserved for Production AWS/GCP KMS envelope
 * encryption + S3 Object Lock (WORM). No cloud SDK credentials or paid resources
 * are configured in staging.
 */
export class CloudKmsWormEvidenceAdapterBoundary implements ServicingEvidenceStorageAdapter {
  public readonly adapterId = 'CLOUD_KMS_S3_WORM_UNCONFIGURED_BOUNDARY';
  public readonly isDurable = true;
  public readonly cloudKmsIntegrated = false;
  public readonly wormObjectLockIntegrated = false;

  constructor(private readonly config: CloudWormBoundaryConfig = {}) {}

  public isConfigured(): boolean {
    return Boolean(this.config.kmsKeyArn && this.config.s3Endpoint && this.config.s3Bucket);
  }

  private throwNotIntegrated(operation: string): never {
    throw new Error(
      `ERR_CLOUD_KMS_WORM_NOT_INTEGRATED: Cannot execute '${operation}' against Cloud KMS / S3 Object Lock WORM. External KMS & WORM storage are disabled in staging (no paid cloud storage or KMS credentials configured).`
    );
  }

  public async write(_input: WriteEvidenceInput, _dbClient?: DatabaseClient): Promise<StoredEvidenceMetadata> {
    this.throwNotIntegrated('write');
  }

  public async read(
    _evidenceDocumentUri: string,
    _actor: EvidenceAccessActor,
    _dbClient?: DatabaseClient
  ): Promise<RetrievedEvidenceResult> {
    this.throwNotIntegrated('read');
  }

  public async getMetadata(
    _evidenceDocumentUri: string,
    _actor: EvidenceAccessActor,
    _dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata> {
    this.throwNotIntegrated('getMetadata');
  }

  public async listMetadata(
    _actor: EvidenceAccessActor,
    _filters?: { agreementId?: bigint; participantId?: bigint; limit?: number },
    _dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata[]> {
    this.throwNotIntegrated('listMetadata');
  }

  public async verifyIntegrity(
    _evidenceDocumentUri: string,
    _expectedSha256?: string,
    _dbClient?: DatabaseClient
  ): Promise<EvidenceIntegrityResult> {
    this.throwNotIntegrated('verifyIntegrity');
  }

  public async replace(_input: ReplaceEvidenceInput, _dbClient?: DatabaseClient): Promise<StoredEvidenceMetadata> {
    this.throwNotIntegrated('replace');
  }

  public async setLegalHold(
    _evidenceDocumentUri: string,
    _holdActive: boolean,
    _reason: string,
    _actor: EvidenceAccessActor,
    _dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata> {
    this.throwNotIntegrated('setLegalHold');
  }

  public async deleteIfPermitted(
    _evidenceDocumentUri: string,
    _actor: EvidenceAccessActor,
    _reason: string,
    _options?: { asOfDate?: Date },
    _dbClient?: DatabaseClient
  ): Promise<EvidenceDeletionResult> {
    this.throwNotIntegrated('deleteIfPermitted');
  }
}

export class ServicingEvidenceStorage {
  public static readonly MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
  public static readonly PERMITTED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

  private static adapter: ServicingEvidenceStorageAdapter = new PostgresServicingEvidenceAdapter();

  public static getAdapter(): ServicingEvidenceStorageAdapter {
    return this.adapter;
  }

  public static setAdapter(adapter: ServicingEvidenceStorageAdapter): void {
    this.adapter = adapter;
  }

  public static createPostgresAdapter(): PostgresServicingEvidenceAdapter {
    return new PostgresServicingEvidenceAdapter();
  }

  public static createCloudWormBoundary(config: CloudWormBoundaryConfig = {}): CloudKmsWormEvidenceAdapterBoundary {
    return new CloudKmsWormEvidenceAdapterBoundary(config);
  }

  /**
   * Preserved as a safe no-op for durable PostgreSQL storage: callers in
   * production or tests cannot wipe persisted regulatory evidence records.
   */
  public static resetStore(): void {
    this.adapter = new PostgresServicingEvidenceAdapter();
  }

  /**
   * Validate authentic magic bytes, filename sanitization, MIME allowlist,
   * UIDAI Section 29 Aadhaar exclusion, and embedded HTML/script blocking.
   */
  public static validateFilePayload(fileBuffer: Buffer, mimeType: string, fileName: string): string {
    if (!fileName || typeof fileName !== 'string' || fileName.trim().length === 0) {
      throw new Error('ERR_FILENAME_REQUIRED: Filename is required.');
    }

    if (fileName.length > 255) {
      throw new Error(`ERR_FILENAME_TOO_LONG: Filename exceeds 255 characters.`);
    }

    const sanitizedBase = path.basename(fileName);
    if (sanitizedBase !== fileName || /[\\/\0<>:"|?*]/.test(fileName) || fileName.includes('..')) {
      throw new Error(`ERR_PATH_TRAVERSAL: Filename contains prohibited path traversal characters.`);
    }

    SecurityCrypto.assertNoRawAadhaar(fileName, 'fileName');

    const normalizedMime = (mimeType || '').split(';')[0].trim().toLowerCase();
    if (!this.PERMITTED_MIME_TYPES.includes(normalizedMime as (typeof this.PERMITTED_MIME_TYPES)[number])) {
      throw new Error(
        `ERR_UNSUPPORTED_MIME_TYPE: MIME type '${mimeType}' is not supported. Permitted types: [${this.PERMITTED_MIME_TYPES.join(', ')}].`
      );
    }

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

    if (normalizedMime === 'application/pdf') {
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
      if (fileBuffer.length < 3 || fileBuffer[0] !== 0xff || fileBuffer[1] !== 0xd8 || fileBuffer[2] !== 0xff) {
        throw new Error('ERR_MIME_SPOOFING: File declared as image/jpeg does not have valid JPEG magic bytes (FF D8 FF).');
      }
    } else if (normalizedMime === 'image/png') {
      const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      if (fileBuffer.length < 8 || !pngSig.every((b, i) => fileBuffer[i] === b)) {
        throw new Error('ERR_MIME_SPOOFING: File declared as image/png does not have valid PNG magic bytes.');
      }
    }

    return normalizedMime;
  }

  public static async uploadEvidenceDocument(
    params: {
      agreementId: bigint;
      installmentId: bigint;
      fileName: string;
      mimeType: string;
      rawBytes: Buffer;
      uploadedByUserId: bigint;
      participantId?: bigint | null;
      retentionMonths?: number;
    },
    dbClient?: DatabaseClient
  ): Promise<StoredEvidenceResult> {
    const meta = await this.adapter.write(params, dbClient);
    return {
      objectUuid: meta.objectUuid,
      evidenceDocumentUri: meta.evidenceDocumentUri,
      fileHashSha256: meta.fileHashSha256,
      fileSizeBytes: meta.fileSizeBytes,
      fileName: meta.fileName,
      mimeType: meta.mimeType,
      version: meta.version,
      retentionUntil: meta.retentionUntil.toISOString(),
      isLegalHold: meta.isLegalHold,
      storageBackend: meta.storageBackend,
    };
  }

  public static async retrieveEvidenceDocument(
    evidenceDocumentUri: string,
    requestingUserId: bigint,
    requestingRole: string,
    requestingParticipantId?: bigint | null,
    dbClient?: DatabaseClient
  ): Promise<RetrievedEvidenceResult> {
    return this.adapter.read(
      evidenceDocumentUri,
      { userId: requestingUserId, role: requestingRole, participantId: requestingParticipantId },
      dbClient
    );
  }

  public static async getEvidenceMetadata(
    evidenceDocumentUri: string,
    actor: EvidenceAccessActor,
    dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata> {
    return this.adapter.getMetadata(evidenceDocumentUri, actor, dbClient);
  }

  public static async listEvidenceMetadata(
    actor: EvidenceAccessActor,
    filters?: { agreementId?: bigint; participantId?: bigint; limit?: number },
    dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata[]> {
    return this.adapter.listMetadata(actor, filters, dbClient);
  }

  public static async verifyEvidenceIntegrity(
    evidenceDocumentUri: string,
    expectedSha256?: string,
    dbClient?: DatabaseClient
  ): Promise<EvidenceIntegrityResult> {
    return this.adapter.verifyIntegrity(evidenceDocumentUri, expectedSha256, dbClient);
  }

  public static async replaceEvidenceDocument(
    evidenceDocumentUri: string,
    newRawBytes: Buffer,
    fileName: string,
    mimeType: string,
    uploadedByUserId: bigint,
    requestingRole: string = 'OPERATIONS',
    requestingParticipantId?: bigint | null,
    dbClient?: DatabaseClient
  ): Promise<StoredEvidenceResult> {
    const meta = await this.adapter.replace(
      {
        evidenceDocumentUri,
        newRawBytes,
        fileName,
        mimeType,
        actor: {
          userId: uploadedByUserId,
          role: requestingRole,
          participantId: requestingParticipantId,
        },
      },
      dbClient
    );
    return {
      objectUuid: meta.objectUuid,
      evidenceDocumentUri: meta.evidenceDocumentUri,
      fileHashSha256: meta.fileHashSha256,
      fileSizeBytes: meta.fileSizeBytes,
      fileName: meta.fileName,
      mimeType: meta.mimeType,
      version: meta.version,
      retentionUntil: meta.retentionUntil.toISOString(),
      isLegalHold: meta.isLegalHold,
      storageBackend: meta.storageBackend,
    };
  }

  public static async setLegalHold(
    evidenceDocumentUri: string,
    holdActive: boolean,
    reason: string,
    actor: EvidenceAccessActor,
    dbClient?: DatabaseClient
  ): Promise<StoredEvidenceMetadata> {
    return this.adapter.setLegalHold(evidenceDocumentUri, holdActive, reason, actor, dbClient);
  }

  public static async deleteEvidenceDocument(
    evidenceDocumentUri: string,
    actor: EvidenceAccessActor,
    reason: string,
    options?: { asOfDate?: Date },
    dbClient?: DatabaseClient
  ): Promise<EvidenceDeletionResult> {
    return this.adapter.deleteIfPermitted(evidenceDocumentUri, actor, reason, options, dbClient);
  }

  /**
   * Mutates persisted encrypted bytes in DB solely to verify tamper-detection paths in tests.
   * Refuses execution when APP_ENV === 'production'.
   */
  public static async simulateTampering(evidenceDocumentUri: string, dbClient?: DatabaseClient): Promise<void> {
    const appEnv = (process.env.APP_ENV || '').trim().toLowerCase();
    if (appEnv === 'production') {
      throw new Error('ERR_TAMPER_SIMULATION_FORBIDDEN_IN_PRODUCTION');
    }

    const db = dbClient || (await PostgresConnectionManager.getClient());
    const res = await db.query<{ encrypted_payload: unknown }>(
      `SELECT encrypted_payload FROM p2p_servicing_evidence_objects WHERE evidence_document_uri = $1 LIMIT 1;`,
      [evidenceDocumentUri]
    );
    if (res.rows.length === 0) return;

    const mutated = Buffer.from(toBuffer(res.rows[0].encrypted_payload, 'encrypted_payload'));
    mutated[0] ^= 0xff;

    await db.query(
      `UPDATE p2p_servicing_evidence_objects
       SET is_tampered = TRUE,
           encrypted_payload = $1::bytea,
           updated_at = CURRENT_TIMESTAMP
       WHERE evidence_document_uri = $2;`,
      [mutated, evidenceDocumentUri]
    );
  }
}
