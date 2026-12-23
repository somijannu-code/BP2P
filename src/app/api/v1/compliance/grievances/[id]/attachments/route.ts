// =============================================================================
// Phase 98: Encrypted complaint / grievance file attachments
// GET  /api/v1/compliance/grievances/[id]/attachments -> list metadata (no bytes)
// POST /api/v1/compliance/grievances/[id]/attachments -> upload encrypted file (max 5 MB)
// Separate from identity KYC documents so GRO/grievance permissions stay scoped.
// =============================================================================

import crypto from 'crypto';
import path from 'path';
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { DocumentVaultService } from '@/lib/security/document-vault';
import { requireSecret, keyFingerprint } from '@/lib/security/vault-keys';
import { configuredMalwareScanner } from '@/lib/documents/malware-scanner';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { internalErrorMessage } from '@/lib/http/safe-error';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'text/plain']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOMER_ROLES = new Set(['BORROWER', 'LENDER']);

function safeFileName(raw: string): string {
  const base = path.basename(String(raw || 'attachment')).replace(/[\r\n"\\/:*?<>|]/g, '_').trim();
  return (base || 'attachment').slice(0, 120);
}

function matchesMagicBytes(buf: Buffer, mime: string): boolean {
  if (mime === 'application/pdf') return buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF';
  if (mime === 'image/jpeg') return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === 'image/png') {
    return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === 'text/plain') {
    return !buf.subarray(0, Math.min(buf.length, 4096)).includes(0);
  }
  return false;
}

async function loadAuthorizedTicket(req: NextRequest, ticketId: string, mutating: boolean) {
  const auth = await RBACGuard.extractAuthVerified(req);
  if (!auth.isAuthenticated) {
    return { ok: false as const, error: NextResponse.json({ success: false, code: 'AUTHENTICATION_REQUIRED', error: 'Sign in required.' }, { status: 401 }) };
  }
  if (mutating) {
    RBACGuard.requireCsrfForCookieMutation(req, auth);
  }
  if (!UUID_RE.test(ticketId)) {
    return { ok: false as const, error: NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'Invalid ticket ID.' }, { status: 400 }) };
  }
  const db = await PostgresConnectionManager.getClient();
  const ticket = (await db.query<any>(
    `SELECT gt.id, gt.participant_id, gt.status
     FROM grievance_tickets gt
     WHERE gt.id = $1;`,
    [ticketId]
  )).rows[0];
  if (!ticket) {
    return { ok: false as const, error: NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Complaint ticket not found.' }, { status: 404 }) };
  }
  if (CUSTOMER_ROLES.has(auth.role)) {
    if (String(ticket.participant_id) !== String(auth.userId)) {
      return { ok: false as const, error: NextResponse.json({ success: false, code: 'FORBIDDEN', error: 'You can only access your own complaint.' }, { status: 403 }) };
    }
    return { ok: true as const, auth, db, ticket, senderKind: 'CUSTOMER' as const };
  }
  const needed = mutating ? 'MANAGE_GRIEVANCES' : 'VIEW_GRIEVANCES';
  if (!AdminRbacService.hasPermission(auth, needed)) {
    return { ok: false as const, error: NextResponse.json({ success: false, code: 'FORBIDDEN_ADMIN_ACTION', error: 'Your role cannot access complaint files.' }, { status: 403 }) };
  }
  return { ok: true as const, auth, db, ticket, senderKind: 'STAFF' as const };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    const access = await loadAuthorizedTicket(req, String(params.id || '').trim(), false);
    if (!access.ok) return access.error;

    const { db, ticket } = access;
    const rows = (await db.query(
      `SELECT id, ticket_id, file_name, mime_type, plaintext_bytes, malware_scan_status,
              uploaded_by_role, uploaded_by_kind, created_at
       FROM grievance_attachments
       WHERE ticket_id = $1
       ORDER BY created_at ASC, id ASC;`,
      [ticket.id]
    )).rows;

    return NextResponse.json({
      success: true,
      attachments: rows.map((a: any) => ({
        id: String(a.id),
        ticketId: String(a.ticket_id),
        fileName: a.file_name,
        mimeType: a.mime_type,
        sizeBytes: Number(a.plaintext_bytes),
        malwareScanStatus: a.malware_scan_status,
        uploadedByRole: a.uploaded_by_role,
        uploadedByKind: a.uploaded_by_kind,
        createdAt: a.created_at,
      })),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: internalErrorMessage(err, 'Could not load attachments.') },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    const access = await loadAuthorizedTicket(req, String(params.id || '').trim(), true);
    if (!access.ok) return access.error;

    const { auth, db, ticket, senderKind } = access;
    const limited = await throttle(req, THROTTLE_RULES.documentUpload, String(auth.authUserId || auth.userId));
    if (limited) return limited;

    if (ticket.status === 'CLOSED') {
      return NextResponse.json(
        { success: false, code: 'TICKET_CLOSED', error: 'This complaint is closed and cannot receive new attachments.' },
        { status: 409 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json(
        { success: false, code: 'MISSING_FILE', error: 'Choose a file to attach.' },
        { status: 400 }
      );
    }

    const mime = String(file.type || '').trim().toLowerCase();
    if (!ALLOWED_MIMES.has(mime)) {
      return NextResponse.json(
        { success: false, code: 'UNSUPPORTED_FILE_TYPE', error: 'Allowed formats: PDF, JPG, PNG, or plain text.' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_BYTES) {
      return NextResponse.json(
        { success: false, code: 'INVALID_FILE_SIZE', error: 'File must be between 1 byte and 5 MB.' },
        { status: 400 }
      );
    }
    if (!matchesMagicBytes(buffer, mime)) {
      return NextResponse.json(
        { success: false, code: 'MIME_MISMATCH', error: 'The file content does not match its declared type.' },
        { status: 400 }
      );
    }

    const scan = await configuredMalwareScanner().scan(buffer);
    if (scan.outcome === 'INFECTED') {
      return NextResponse.json(
        { success: false, code: 'MALWARE_DETECTED', error: 'This file was blocked by the malware scanner.' },
        { status: 422 }
      );
    }
    const scanStatus = scan.outcome === 'ERROR' ? 'QUARANTINED' : scan.outcome === 'CLEAN' ? 'CLEAN' : 'SKIPPED';

    const secret = requireSecret('DOCUMENT_VAULT_MASTER_KEY');
    const key = DocumentVaultService.deriveEncryptionKey(secret);
    const aad = Buffer.from(`grievance:${ticket.id}`, 'utf8');
    const envelope = DocumentVaultService.encryptPayload(buffer, key, aad);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const cleanName = safeFileName(file.name);

    const ins = await db.query<any>(
      `INSERT INTO grievance_attachments (
         ticket_id, uploaded_by_auth_user_id, uploaded_by_role, uploaded_by_kind,
         file_name, mime_type, plaintext_bytes, plaintext_sha256,
         ciphertext, iv, auth_tag, key_label, malware_scan_status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id, ticket_id, file_name, mime_type, plaintext_bytes, malware_scan_status,
                 uploaded_by_role, uploaded_by_kind, created_at;`,
      [
        ticket.id,
        auth.authUserId || null,
        auth.role,
        senderKind,
        cleanName,
        mime,
        buffer.length,
        sha256,
        envelope.ciphertext,
        envelope.iv,
        envelope.authTag,
        keyFingerprint(secret),
        scanStatus,
      ]
    );

    StructuredLogger.audit('GRIEVANCE_ATTACHMENT_UPLOADED', String(auth.authUserId || auth.userId), `grievance:${ticket.id}`, 'SUCCESS', {
      attachmentId: String(ins.rows[0].id),
      mimeType: mime,
      sizeBytes: buffer.length,
      malwareScanStatus: scanStatus,
    });

    const a = ins.rows[0];
    return NextResponse.json(
      {
        success: true,
        attachment: {
          id: String(a.id),
          ticketId: String(a.ticket_id),
          fileName: a.file_name,
          mimeType: a.mime_type,
          sizeBytes: Number(a.plaintext_bytes),
          malwareScanStatus: a.malware_scan_status,
          uploadedByRole: a.uploaded_by_role,
          uploadedByKind: a.uploaded_by_kind,
          createdAt: a.created_at,
        },
      },
      { status: 201 }
    );
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.includes('CSRF_') || msg.includes('Authentication Required')) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json(
      { success: false, error: internalErrorMessage(err, 'Could not upload attachment.') },
      { status: 500 }
    );
  }
}
