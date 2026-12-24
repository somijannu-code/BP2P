// Phase 91: files on payment-help requests and nominee claims. The same rules as complaint files (Phase 98): PDF, JPEG
// or PNG checked by content, malware scan, AES-256-GCM through the document vault, kept apart from KYC documents. Infected files are
// refused; files the scanner could not check are kept but never opened.
import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { configuredMalwareScanner } from '@/lib/documents/malware-scanner';
import { DocumentVault } from '@/lib/security/document-vault';
import { keyFingerprint, requireSecret } from '@/lib/security/vault-keys';
import type { CaseFile } from './http';
import { MAX_CASE_FILES, MAX_CASE_FILE_MB } from './file-limits';

type Db = Pick<DatabaseClient, 'query'>;
const buf = (v: any): Buffer => (Buffer.isBuffer(v) ? v : Buffer.from(v as Uint8Array));
/** Where each kind of case keeps its files: the table, the column naming the entry they came with, and the case id sealed into each file. */
const STORES = {
  HELP: { table: 'payment_help_attachments', entry: 'message_id', aad: (id: string) => Buffer.from(`payment-help:${id}`, 'utf8') },
  CLAIM: { table: 'nominee_claim_attachments', entry: 'event_id', aad: (id: string) => Buffer.from(`nominee-claim:${id}`, 'utf8') },
} as const;
type Store = keyof typeof STORES;

export interface CaseAttachment { id: string; name: string; bytes: number; blocked: boolean }

/** Checks, encrypts and stores the files of one message or history entry, inside the caller's transaction. */
export async function attachCaseFiles(tx: Db, store: Store, p: { caseId: string; entryId: string; files: CaseFile[] }): Promise<void> {
  const { table, entry, aad } = STORES[store];
  if (p.files.length > MAX_CASE_FILES) throw new Error(`VALIDATION_ERROR: Attach up to ${MAX_CASE_FILES} files at a time.`);
  for (const f of p.files) {
    const mime = f.type.toLowerCase();
    if (f.bytes.length > MAX_CASE_FILE_MB * 1024 * 1024) throw new Error(`VALIDATION_ERROR: ${f.name.slice(0, 60)} is larger than ${MAX_CASE_FILE_MB} MB. Attach a smaller copy.`);
    if (!DocumentVault.PERMITTED_MIME_TYPES.includes(mime)) throw new Error('VALIDATION_ERROR: Attach a PDF, JPEG or PNG file.');
    DocumentVault.validateFileSignature(f.bytes, mime, f.name);
    const scan = await configuredMalwareScanner().scan(f.bytes);
    if (scan.outcome === 'INFECTED') throw new Error('MALWARE_DETECTED: The file failed a malware check and was not accepted. Please upload a clean copy.');
    const secret = requireSecret('DOCUMENT_VAULT_MASTER_KEY');
    const sealed = DocumentVault.encryptPayload(f.bytes, DocumentVault.deriveEncryptionKey(secret), aad(p.caseId));
    await tx.query(
      `INSERT INTO ${table} (${entry}, file_name, mime_type, plaintext_bytes, plaintext_sha256, ciphertext, iv, auth_tag, key_label, malware_scan_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
      [p.entryId, f.name, mime, f.bytes.length, crypto.createHash('sha256').update(f.bytes).digest('hex'), sealed.ciphertext, sealed.iv, sealed.authTag, keyFingerprint(secret),
        scan.outcome === 'CLEAN' ? 'CLEAN' : scan.outcome === 'ERROR' ? 'QUARANTINED' : 'SKIPPED']);
  }
}

/** Attachments of the given messages or history entries, by entry id. */
export async function caseFilesFor(db: Db, store: Store, entryIds: string[]): Promise<Map<string, CaseAttachment[]>> {
  const out = new Map<string, CaseAttachment[]>();
  const { table, entry } = STORES[store];
  if (entryIds.length === 0) return out;
  const rows = (await db.query<any>(`SELECT id, ${entry} AS entry_id, file_name, plaintext_bytes, malware_scan_status FROM ${table} WHERE ${entry} = ANY($1::bigint[]) ORDER BY created_at, id;`, [entryIds])).rows;
  for (const r of rows) {
    const k = String(r.entry_id);
    out.set(k, [...(out.get(k) || []), { id: String(r.id), name: String(r.file_name), bytes: Number(r.plaintext_bytes), blocked: r.malware_scan_status === 'QUARANTINED' }]);
  }
  return out;
}

export interface OpenedFile { bytes: Buffer; mimeType: string; fileName: string; caseId: string }
const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function unseal(store: Store, r: any, caseId: string): OpenedFile {
  if (r.malware_scan_status === 'QUARANTINED') throw new Error('FILE_BLOCKED: This file is blocked after a malware check and cannot be opened.');
  const bytes = DocumentVault.decryptPayload({ ciphertext: buf(r.ciphertext), iv: buf(r.iv), authTag: buf(r.auth_tag) }, DocumentVault.deriveEncryptionKey(), STORES[store].aad(caseId));
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== String(r.plaintext_sha256).trim()) throw new Error('File integrity check failed');
  return { bytes, mimeType: String(r.mime_type), fileName: String(r.file_name), caseId };
}

/** Decrypts one payment-help file. `borrowerId`: only if it is on that borrower's own request and not on an internal note. */
export async function openHelpFile(db: Db, fileId: string, borrowerId?: string): Promise<OpenedFile> {
  const r = FILE_ID.test(fileId)
    ? (await db.query<any>(
        `SELECT f.*, m.request_id, m.kind, q.borrower_id FROM payment_help_attachments f JOIN payment_help_messages m ON m.id = f.message_id JOIN payment_help_requests q ON q.id = m.request_id WHERE f.id = $1;`, [fileId])).rows[0]
    : null;
  if (!r || (borrowerId !== undefined && (String(r.borrower_id) !== borrowerId || r.kind === 'INTERNAL_NOTE'))) throw new Error('NOT_FOUND: File not found.');
  return unseal('HELP', r, String(r.request_id));
}

/** Decrypts one file of the given nominee claim. */
export async function openClaimFile(db: Db, claimId: string, fileId: string): Promise<OpenedFile> {
  const r = FILE_ID.test(fileId) && /^\d{1,18}$/.test(claimId)
    ? (await db.query<any>(`SELECT f.* FROM nominee_claim_attachments f JOIN nominee_claim_events e ON e.id = f.event_id WHERE f.id = $1 AND e.claim_id = $2;`, [fileId, claimId])).rows[0]
    : null;
  if (!r) throw new Error('NOT_FOUND: File not found.');
  return unseal('CLAIM', r, claimId);
}

/** A file as a private download that the browser never guesses the type of or keeps. */
export function fileDownload(file: OpenedFile): Response {
  return new Response(new Uint8Array(file.bytes), {
    status: 200,
    headers: {
      'Content-Type': file.mimeType,
      'Content-Disposition': `attachment; filename="${file.fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'file'}"; filename*=UTF-8''${encodeURIComponent(file.fileName.replace(/[\p{Cc}\\/]/gu, '_').toWellFormed().slice(0, 120)).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
