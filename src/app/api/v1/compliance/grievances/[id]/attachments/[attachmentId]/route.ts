// =============================================================================
// Phase 98: Decrypt and download a single grievance attachment.
// GET /api/v1/compliance/grievances/[id]/attachments/[attachmentId]
// Strictly enforces ticket owner OR VIEW_GRIEVANCES, blocks INFECTED/QUARANTINED
// with HTTP 423, verifies AAD + SHA-256 integrity, and serves with nosniff/no-store.
// =============================================================================

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { DocumentVaultService } from '@/lib/security/document-vault';
import { requireSecret } from '@/lib/security/vault-keys';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { fileDownload } from '@/lib/cases/files';
import { internalErrorMessage } from '@/lib/http/safe-error';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOMER_ROLES = new Set(['BORROWER', 'LENDER']);
const toBuf = (v: any): Buffer => (Buffer.isBuffer(v) ? v : Buffer.from(v as Uint8Array));

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string; attachmentId: string }> }
) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth.isAuthenticated) {
      return NextResponse.json({ success: false, code: 'AUTHENTICATION_REQUIRED', error: 'Sign in required.' }, { status: 401 });
    }
    const ticketId = String(params.id || '').trim();
    const attachmentId = String(params.attachmentId || '').trim();
    if (!UUID_RE.test(ticketId) || !UUID_RE.test(attachmentId)) {
      return NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'Invalid ticket or attachment ID.' }, { status: 400 });
    }

    const db = await PostgresConnectionManager.getClient();
    const ticket = (await db.query<any>(
      `SELECT id, participant_id FROM grievance_tickets WHERE id = $1;`,
      [ticketId]
    )).rows[0];
    if (!ticket) {
      return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Complaint ticket not found.' }, { status: 404 });
    }

    if (CUSTOMER_ROLES.has(auth.role)) {
      if (String(ticket.participant_id) !== String(auth.userId)) {
        return NextResponse.json({ success: false, code: 'FORBIDDEN', error: 'You can only access your own complaint.' }, { status: 403 });
      }
    } else if (!AdminRbacService.hasPermission(auth, 'VIEW_GRIEVANCES')) {
      return NextResponse.json({ success: false, code: 'FORBIDDEN_ADMIN_ACTION', error: 'Your role cannot access complaint files.' }, { status: 403 });
    }

    const row = (await db.query<any>(
      `SELECT id, ticket_id, file_name, mime_type, plaintext_sha256,
              ciphertext, iv, auth_tag, malware_scan_status
       FROM grievance_attachments
       WHERE id = $1 AND ticket_id = $2;`,
      [attachmentId, ticket.id]
    )).rows[0];

    if (!row) {
      return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Attachment not found.' }, { status: 404 });
    }
    if (row.malware_scan_status === 'INFECTED' || row.malware_scan_status === 'QUARANTINED') {
      return NextResponse.json(
        { success: false, code: 'FILE_BLOCKED', error: 'This file is blocked after a malware check and cannot be opened.' },
        { status: 423 }
      );
    }

    const key = DocumentVaultService.deriveEncryptionKey(requireSecret('DOCUMENT_VAULT_MASTER_KEY'));
    const aad = Buffer.from(`grievance:${ticket.id}`, 'utf8');
    const plaintext = DocumentVaultService.decryptPayload(
      { ciphertext: toBuf(row.ciphertext), iv: toBuf(row.iv), authTag: toBuf(row.auth_tag) },
      key,
      aad
    );
    const actualSha = crypto.createHash('sha256').update(plaintext).digest('hex');
    if (actualSha !== String(row.plaintext_sha256).trim()) {
      return NextResponse.json(
        { success: false, code: 'INTEGRITY_CHECK_FAILED', error: 'File integrity check failed.' },
        { status: 500 }
      );
    }

    if (!CUSTOMER_ROLES.has(auth.role)) {
      await recordAdminAuditEvent({ auth, client: db, actionType: 'GRIEVANCE_FILE_OPENED', targetEntityType: 'GRIEVANCE', targetEntityId: String(ticket.id), details: { attachmentId } });
    }
    return fileDownload({ caseId: String(ticket.id), fileName: String(row.file_name || 'attachment'), mimeType: String(row.mime_type || 'application/octet-stream'), bytes: plaintext });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: internalErrorMessage(err, 'Could not download attachment.') },
      { status: 500 }
    );
  }
}
