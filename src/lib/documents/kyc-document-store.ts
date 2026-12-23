// =============================================================================
// KYC document file storage and access (Phase 79).
// Uploads are encrypted by the document vault (AES-256-GCM) and the ciphertext is kept
// through a DocumentBlobStore. Today the only backend is the database table
// kyc_document_blobs; an object-store backend can implement the same interface later.
//
// Access: the customer who uploaded the file, or staff in KYC_DOCUMENT_STAFF_ROLES.
// A download needs the caller's session AND a short-lived signed link issued to that
// same user. Every link issued and every download, granted or refused, is logged in
// kyc_document_access_log. Infected or quarantined files are never served.
// =============================================================================

import crypto from 'crypto';
import { DocumentVault } from '@/lib/security/document-vault';
import { StructuredLogger } from '@/lib/infra/structured-logger';

import type { Db } from '@/lib/documents/document-blob-store';
import { kycBlobStore, kycStorageSchemaReady, type DocumentBlobStore } from '@/lib/documents/document-blob-store';

/** Staff who may open customers' KYC files (aligned with admin-rbac VIEW_BORROWER_DOCUMENTS).
 * Everyone else may open only their own. OPERATIONS_MAKER remains excluded (P21-AUD-01). */
export const KYC_DOCUMENT_STAFF_ROLES = ['ADMIN', 'COMPLIANCE', 'KYC_OFFICER', 'UNDERWRITER', 'OPERATIONS_CHECKER'] as const;
const CUSTOMER_ROLES = ['BORROWER', 'LENDER'];

export interface DocumentActor {
  userId: number;
  role: string;
  participantId: string | null;
}

export class KycDocumentAccessError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) {
    super(message);
    this.name = 'KycDocumentAccessError';
  }
}

export const LEGACY_NOT_STORED_MESSAGE = 'File not stored (uploaded before 21 Dec)';

function canAccess(actor: DocumentActor, ownerParticipantId: string): boolean {
  if ((KYC_DOCUMENT_STAFF_ROLES as readonly string[]).includes(actor.role)) return true;
  return CUSTOMER_ROLES.includes(actor.role) && Boolean(actor.participantId) && String(actor.participantId) === String(ownerParticipantId);
}

async function logAccess(db: Db, p: { documentId: string; participantId: string | null; actor: DocumentActor; action: 'LINK_ISSUED' | 'DOWNLOAD'; outcome: 'GRANTED' | 'DENIED'; reason?: string }) {
  try {
    await db.query(
      `INSERT INTO kyc_document_access_log (document_id, participant_id, accessed_by_user_id, accessor_role, action, outcome, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7);`,
      [p.documentId, p.participantId, p.actor.userId || null, p.actor.role, p.action, p.outcome, p.reason ? p.reason.slice(0, 200) : null]
    );
  } catch {
    // Logging must not be skipped silently: fall back to the structured audit log.
  }
  StructuredLogger.audit(`KYC_DOCUMENT_${p.action}`, String(p.actor.userId || ''), `kyc_document:${p.documentId}`, p.outcome === 'GRANTED' ? 'SUCCESS' : 'DENIED', {
    role: p.actor.role,
    reason: p.reason || null,
  });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadDocument(db: Db, documentId: string) {
  if (!UUID_RE.test(documentId)) return null;
  return (await db.query(
    `SELECT id, participant_id, document_type, file_name, mime_type, file_hash_sha256, malware_scan_status, has_stored_file
       FROM kyc_documents WHERE id = $1;`,
    [documentId]
  )).rows[0] || null;
}

/** Checks everything that must hold before a file can be served. Logs and throws on refusal. */
async function authorise(db: Db, documentId: string, actor: DocumentActor, action: 'LINK_ISSUED' | 'DOWNLOAD') {
  if (!(await kycStorageSchemaReady(db))) {
    throw new KycDocumentAccessError('DOCUMENT_STORAGE_NOT_READY', 503, 'Document storage is not set up yet (migration 066).');
  }
  const doc = await loadDocument(db, documentId);
  const deny = async (code: string, status: number, message: string, owner: string | null) => {
    await logAccess(db, { documentId: UUID_RE.test(documentId) ? documentId : '00000000-0000-0000-0000-000000000000', participantId: owner, actor, action, outcome: 'DENIED', reason: code });
    throw new KycDocumentAccessError(code, status, message);
  };
  // Not found and not yours look the same, so document ids can't be probed.
  if (!doc || !canAccess(actor, String(doc.participant_id))) return deny('NOT_FOUND', 404, 'Document not found.', doc ? String(doc.participant_id) : null);
  if (!doc.has_stored_file) return deny('FILE_NOT_STORED', 410, LEGACY_NOT_STORED_MESSAGE, String(doc.participant_id));
  if (doc.malware_scan_status === 'INFECTED' || doc.malware_scan_status === 'QUARANTINED') {
    return deny('FILE_BLOCKED', 423, 'This file is blocked after a malware check and cannot be opened.', String(doc.participant_id));
  }
  return doc;
}

/** Issues a link valid for a few minutes, bound to this user. */
export async function issueKycDocumentLink(db: Db, documentId: string, actor: DocumentActor, ttlMinutes = 5) {
  const doc = await authorise(db, documentId, actor, 'LINK_ISSUED');
  const t = DocumentVault.generateSecureAccessToken(String(doc.id), actor.userId, ttlMinutes);
  await logAccess(db, { documentId: String(doc.id), participantId: String(doc.participant_id), actor, action: 'LINK_ISSUED', outcome: 'GRANTED' });
  return { url: t.secureUrl, expiresAt: t.expiresAt };
}

/** Verifies the link, decrypts the file and checks its hash. */
export async function downloadKycDocument(db: Db, documentId: string, actor: DocumentActor, token: string, store: DocumentBlobStore = kycBlobStore) {
  const verdict = DocumentVault.verifySecureAccessToken(documentId, actor.userId, String(token || ''));
  if (!verdict.isValid) {
    await logAccess(db, { documentId: UUID_RE.test(documentId) ? documentId : '00000000-0000-0000-0000-000000000000', participantId: null, actor, action: 'DOWNLOAD', outcome: 'DENIED', reason: 'LINK_INVALID_OR_EXPIRED' });
    throw new KycDocumentAccessError('LINK_INVALID_OR_EXPIRED', 403, 'This download link is not valid any more. Open the document again from your documents page.');
  }
  const doc = await authorise(db, documentId, actor, 'DOWNLOAD');
  const blob = await store.get(db, String(doc.id));
  if (!blob || blob.purged || blob.ciphertext.length === 0) {
    await logAccess(db, { documentId: String(doc.id), participantId: String(doc.participant_id), actor, action: 'DOWNLOAD', outcome: 'DENIED', reason: 'FILE_NOT_STORED' });
    throw new KycDocumentAccessError('FILE_NOT_STORED', 410, LEGACY_NOT_STORED_MESSAGE);
  }
  const aad = Buffer.from(`PARTICIPANT:${doc.participant_id}:DOC:${doc.document_type}`);
  let plain: Buffer;
  try {
    plain = DocumentVault.decryptPayload({ ciphertext: blob.ciphertext, iv: blob.iv, authTag: blob.authTag }, DocumentVault.deriveEncryptionKey(), aad);
  } catch {
    await logAccess(db, { documentId: String(doc.id), participantId: String(doc.participant_id), actor, action: 'DOWNLOAD', outcome: 'DENIED', reason: 'DECRYPT_FAILED' });
    throw new KycDocumentAccessError('DOCUMENT_UNREADABLE', 500, 'The stored file could not be opened. Operations has been alerted.');
  }
  const hash = crypto.createHash('sha256').update(plain).digest('hex');
  if (hash !== blob.plaintextSha256 || hash !== doc.file_hash_sha256) {
    await logAccess(db, { documentId: String(doc.id), participantId: String(doc.participant_id), actor, action: 'DOWNLOAD', outcome: 'DENIED', reason: 'HASH_MISMATCH' });
    throw new KycDocumentAccessError('DOCUMENT_UNREADABLE', 500, 'The stored file failed its integrity check. Operations has been alerted.');
  }
  await logAccess(db, { documentId: String(doc.id), participantId: String(doc.participant_id), actor, action: 'DOWNLOAD', outcome: 'GRANTED' });
  return { bytes: plain, mimeType: String(doc.mime_type), fileName: String(doc.file_name) };
}
