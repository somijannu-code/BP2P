// =============================================================================
// Storage backend for encrypted document bytes (Phase 79).
// DocumentBlobStore is the interface; DatabaseBlobStore keeps ciphertext in
// kyc_document_blobs (migration 066). An object-store backend can replace it later
// without changing callers. Only ciphertext, IV, auth tag and a key label are stored.
// =============================================================================

export type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export interface StoredBlobEnvelope {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
  keyLabel: string;
  plaintextSha256: string;
  plaintextBytes: number;
}

export interface DocumentBlobStore {
  readonly backend: 'DATABASE';
  put(db: Db, p: { documentId: string; participantId: string | number; envelope: StoredBlobEnvelope; retainUntil: string }): Promise<void>;
  get(db: Db, documentId: string): Promise<(StoredBlobEnvelope & { participantId: string; purged: boolean }) | null>;
  purge(db: Db, documentId: string): Promise<boolean>;
}

const toBuf = (v: any): Buffer => (Buffer.isBuffer(v) ? v : Buffer.from(v as Uint8Array));

/** Stores the encrypted bytes in kyc_document_blobs (migration 066). */
export class DatabaseBlobStore implements DocumentBlobStore {
  readonly backend = 'DATABASE' as const;

  async put(db: Db, p: { documentId: string; participantId: string | number; envelope: StoredBlobEnvelope; retainUntil: string }): Promise<void> {
    const e = p.envelope;
    await db.query(
      `INSERT INTO kyc_document_blobs
         (document_id, participant_id, storage_backend, ciphertext, iv, auth_tag, key_label, plaintext_sha256, plaintext_bytes, retain_until)
       VALUES ($1, $2, 'DATABASE', $3, $4, $5, $6, $7, $8, $9::date);`,
      [p.documentId, String(p.participantId), e.ciphertext, e.iv, e.authTag, e.keyLabel, e.plaintextSha256, e.plaintextBytes, p.retainUntil]
    );
  }

  async get(db: Db, documentId: string) {
    const r = (await db.query(
      `SELECT participant_id, ciphertext, iv, auth_tag, key_label, plaintext_sha256, plaintext_bytes, purged_at
         FROM kyc_document_blobs WHERE document_id = $1;`,
      [documentId]
    )).rows[0];
    if (!r) return null;
    return {
      participantId: String(r.participant_id),
      ciphertext: r.ciphertext ? toBuf(r.ciphertext) : Buffer.alloc(0),
      iv: toBuf(r.iv),
      authTag: toBuf(r.auth_tag),
      keyLabel: r.key_label,
      plaintextSha256: r.plaintext_sha256,
      plaintextBytes: Number(r.plaintext_bytes),
      purged: Boolean(r.purged_at),
    };
  }

  async purge(db: Db, documentId: string): Promise<boolean> {
    const r = await db.query(
      `UPDATE kyc_document_blobs SET ciphertext = NULL, purged_at = CURRENT_TIMESTAMP
        WHERE document_id = $1 AND purged_at IS NULL AND retain_until < CURRENT_DATE RETURNING document_id;`,
      [documentId]
    );
    return r.rows.length > 0;
  }
}

export const kycBlobStore: DocumentBlobStore = new DatabaseBlobStore();

/**
 * Minimum retention for stored KYC files: 5 years from upload. PMLA record-keeping runs at least
 * five years after the business relationship ends, so purging also needs the relationship end date;
 * purge() only removes rows already past retain_until. Draft value pending the Board's retention policy.
 */
export const KYC_FILE_RETENTION_YEARS = 5;

export function retainUntilFrom(uploadedOn: Date = new Date()): string {
  const ist = new Date(uploadedOn.getTime() + 330 * 60 * 1000);
  return `${ist.getUTCFullYear() + KYC_FILE_RETENTION_YEARS}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
}

let schemaReady: boolean | null = null;
/** True once migration 066 is applied. Cached per process after the first positive answer. */
export async function kycStorageSchemaReady(db: Db): Promise<boolean> {
  if (schemaReady) return true;
  try {
    const r = (await db.query(`SELECT to_regclass('public.kyc_document_blobs') IS NOT NULL AS ok;`)).rows[0];
    schemaReady = Boolean(r?.ok);
  } catch {
    schemaReady = false;
  }
  return schemaReady;
}
export function resetKycStorageSchemaCacheForTests(): void {
  schemaReady = null;
}

