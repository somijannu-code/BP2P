// =============================================================================
// Phase 25: Servicing Evidence Object Detail, Verification, Legal Hold & Retention API
// GET    /api/v1/servicing/evidence/[uuid] -> Metadata, integrity verification, or decrypted download
// PATCH  /api/v1/servicing/evidence/[uuid] -> Place or release Legal Hold (ADMIN/COMPLIANCE/OPS_CHECKER)
// DELETE /api/v1/servicing/evidence/[uuid] -> Lawful post-retention deletion (enforces Legal Hold & PMLA 5-yr)
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { PostgresConnectionManager, DatabaseClient } from '@/db/client';
import { ServicingEvidenceStorage } from '@/lib/servicing/evidence-storage';
import { authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const patchSchema = z.object({
  action: z.enum(['PLACE_LEGAL_HOLD', 'RELEASE_LEGAL_HOLD']),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters.').max(1000),
});

const deleteSchema = z.object({
  reason: z.string().trim().min(3, 'Deletion reason must be at least 3 characters.').max(1000),
});

function serializeBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

async function resolveUriByUuid(db: DatabaseClient, objectUuid: string): Promise<string | null> {
  const res = await db.query<{ evidence_document_uri: string }>(
    `SELECT evidence_document_uri FROM p2p_servicing_evidence_objects
     WHERE object_uuid = $1::uuid AND deleted_at IS NULL
     LIMIT 1;`,
    [objectUuid]
  );
  return res.rows[0]?.evidence_document_uri ?? null;
}

async function resolveActorParticipantId(db: DatabaseClient, authUserId: number): Promise<bigint | null> {
  const res = await db.query<{ participant_id: string | null }>(
    `SELECT participant_id FROM auth_users WHERE id = $1 LIMIT 1;`,
    [authUserId.toString()]
  );
  const raw = res.rows[0]?.participant_id;
  return raw ? BigInt(raw) : null;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ uuid: string }> }
) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth.isAuthenticated) {
      return NextResponse.json({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' }, { status: 401 });
    }

    const resolvedParams = await context.params;
    const objectUuid = (resolvedParams?.uuid || '').trim();
    if (!UUID_REGEX.test(objectUuid)) {
      return NextResponse.json({ success: false, code: 'INVALID_EVIDENCE_UUID', error: 'Invalid evidence object UUID.' }, { status: 400 });
    }

    const authUserId = auth.authUserId || Number(auth.userId);
    if (!authUserId || isNaN(authUserId)) {
      return NextResponse.json({ success: false, code: 'INVALID_SESSION', error: 'Invalid session identity.' }, { status: 401 });
    }

    const db = await PostgresConnectionManager.getClient();
    const uri = await resolveUriByUuid(db, objectUuid);
    if (!uri) {
      return NextResponse.json({ success: false, code: 'ERR_EVIDENCE_FILE_NOT_FOUND', error: 'Evidence object not found.' }, { status: 404 });
    }

    let participantId: bigint | null = null;
    if (auth.role === 'BORROWER' || auth.role === 'LENDER') {
      participantId = await resolveActorParticipantId(db, authUserId);
    }

    const actor = { userId: BigInt(authUserId), role: auth.role, participantId };
    const sp = req.nextUrl.searchParams;

    if (sp.get('download') === 'true') {
      const retrieved = await ServicingEvidenceStorage.retrieveEvidenceDocument(
        uri,
        actor.userId,
        actor.role,
        actor.participantId,
        db
      );

      await recordAdminAuditEvent({
        auth,
        actionType: 'SERVICING_EVIDENCE_DOWNLOADED',
        targetEntityType: 'SERVICING_EVIDENCE_OBJECT',
        targetEntityId: objectUuid,
        details: {
          objectUuid,
          evidenceDocumentUri: uri,
          fileHashSha256: retrieved.fileHashSha256,
          version: retrieved.version,
        },
        client: db,
      });

      const safeDownloadName = retrieved.fileName.replace(/["\r\n]/g, '_');
      return new NextResponse(new Uint8Array(retrieved.rawBytes), {
        status: 200,
        headers: {
          'Content-Type': retrieved.mimeType,
          'Content-Length': String(retrieved.fileSizeBytes),
          'Content-Disposition': `attachment; filename="${safeDownloadName}"`,
          'X-Content-Type-Options': 'nosniff',
          'X-Evidence-Sha256': retrieved.fileHashSha256,
          'Cache-Control': 'no-store',
        },
      });
    }

    const metadata = await ServicingEvidenceStorage.getEvidenceMetadata(uri, actor, db);

    if (sp.get('verify') === 'true') {
      const integrity = await ServicingEvidenceStorage.verifyEvidenceIntegrity(uri, metadata.fileHashSha256, db);
      return NextResponse.json(serializeBigInt({ success: true, metadata, integrity }));
    }

    return NextResponse.json(serializeBigInt({ success: true, metadata }));
  } catch (err: any) {
    {
      const denied = authErrorResponse(err);
      if (denied) return denied;
    }
    const msg = err?.message || 'Unable to retrieve servicing evidence.';
    if (msg.includes('UNAUTHORIZED_EVIDENCE_ACCESS')) {
      return NextResponse.json({ success: false, code: 'UNAUTHORIZED_EVIDENCE_ACCESS', error: redactInternal(msg) }, { status: 403 });
    }
    if (msg.includes('TAMPERED_EVIDENCE') || msg.includes('ERR_CORRUPT_EVIDENCE_OBJECT')) {
      return NextResponse.json({ success: false, code: 'TAMPERED_OR_CORRUPT_EVIDENCE', error: redactInternal(msg) }, { status: 422 });
    }
    if (msg.includes('ERR_EVIDENCE_FILE_NOT_FOUND')) {
      return NextResponse.json({ success: false, code: 'ERR_EVIDENCE_FILE_NOT_FOUND', error: redactInternal(msg) }, { status: 404 });
    }
    return NextResponse.json({ success: false, code: 'EVIDENCE_READ_FAILED', error: redactInternal(msg) }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ uuid: string }> }
) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth.isAuthenticated) {
      return NextResponse.json({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' }, { status: 401 });
    }
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const resolvedParams = await context.params;
    const objectUuid = (resolvedParams?.uuid || '').trim();
    if (!UUID_REGEX.test(objectUuid)) {
      return NextResponse.json({ success: false, code: 'INVALID_EVIDENCE_UUID', error: 'Invalid evidence object UUID.' }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: parsed.error.issues[0]?.message || 'Invalid Legal Hold request.' },
        { status: 400 }
      );
    }

    const authUserId = auth.authUserId || Number(auth.userId);
    const db = await PostgresConnectionManager.getClient();
    const uri = await resolveUriByUuid(db, objectUuid);
    if (!uri) {
      return NextResponse.json({ success: false, code: 'ERR_EVIDENCE_FILE_NOT_FOUND', error: 'Evidence object not found.' }, { status: 404 });
    }

    const holdActive = parsed.data.action === 'PLACE_LEGAL_HOLD';
    const updated = await ServicingEvidenceStorage.setLegalHold(
      uri,
      holdActive,
      parsed.data.reason,
      { userId: BigInt(authUserId), role: auth.role },
      db
    );

    await recordAdminAuditEvent({
      auth,
      actionType: holdActive ? 'SERVICING_EVIDENCE_LEGAL_HOLD_PLACED' : 'SERVICING_EVIDENCE_LEGAL_HOLD_RELEASED',
      targetEntityType: 'SERVICING_EVIDENCE_OBJECT',
      targetEntityId: objectUuid,
      details: { objectUuid, evidenceDocumentUri: uri, isLegalHold: updated.isLegalHold, reason: parsed.data.reason },
      client: db,
    });

    return NextResponse.json(serializeBigInt({ success: true, metadata: updated }));
  } catch (err: any) {
    {
      const denied = authErrorResponse(err);
      if (denied) return denied;
    }
    const msg = err?.message || 'Unable to update Legal Hold status.';
    if (msg.includes('CSRF') || msg.includes('UNAUTHORIZED_LEGAL_HOLD_MUTATION')) {
      return NextResponse.json({ success: false, code: 'UNAUTHORIZED_LEGAL_HOLD_MUTATION', error: redactInternal(msg) }, { status: 403 });
    }
    return NextResponse.json({ success: false, code: 'LEGAL_HOLD_UPDATE_FAILED', error: redactInternal(msg) }, { status: 400 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ uuid: string }> }
) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth.isAuthenticated) {
      return NextResponse.json({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' }, { status: 401 });
    }
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const resolvedParams = await context.params;
    const objectUuid = (resolvedParams?.uuid || '').trim();
    if (!UUID_REGEX.test(objectUuid)) {
      return NextResponse.json({ success: false, code: 'INVALID_EVIDENCE_UUID', error: 'Invalid evidence object UUID.' }, { status: 400 });
    }

    if (!AdminRbacService.isPrivilegedStaffRole(auth.role)) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED_EVIDENCE_DELETION', error: 'Customer deletion of regulatory evidence is prohibited.' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    const reasonFromQuery = req.nextUrl.searchParams.get('reason');
    const parsed = deleteSchema.safeParse(body || (reasonFromQuery ? { reason: reasonFromQuery } : {}));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: 'ERR_DELETION_REASON_REQUIRED', error: parsed.error.issues[0]?.message || 'Deletion reason required.' },
        { status: 400 }
      );
    }

    const authUserId = auth.authUserId || Number(auth.userId);
    const db = await PostgresConnectionManager.getClient();
    const uri = await resolveUriByUuid(db, objectUuid);
    if (!uri) {
      return NextResponse.json({ success: false, code: 'ERR_EVIDENCE_FILE_NOT_FOUND', error: 'Evidence object not found.' }, { status: 404 });
    }

    const result = await ServicingEvidenceStorage.deleteEvidenceDocument(
      uri,
      { userId: BigInt(authUserId), role: auth.role },
      parsed.data.reason,
      undefined,
      db
    );

    await recordAdminAuditEvent({
      auth,
      actionType: 'SERVICING_EVIDENCE_DELETED_POST_RETENTION',
      targetEntityType: 'SERVICING_EVIDENCE_OBJECT',
      targetEntityId: objectUuid,
      details: { objectUuid, evidenceDocumentUri: uri, reason: parsed.data.reason },
      client: db,
    });

    return NextResponse.json(serializeBigInt({ success: true, result }));
  } catch (err: any) {
    {
      const denied = authErrorResponse(err);
      if (denied) return denied;
    }
    const msg = err?.message || 'Unable to delete servicing evidence.';
    if (msg.includes('CSRF') || msg.includes('UNAUTHORIZED_EVIDENCE_DELETION')) {
      return NextResponse.json({ success: false, code: 'UNAUTHORIZED_EVIDENCE_DELETION', error: redactInternal(msg) }, { status: 403 });
    }
    if (
      msg.includes('LEGAL_HOLD_DELETION_PROHIBITED') ||
      msg.includes('STATUTORY_RETENTION_DELETION_PROHIBITED') ||
      msg.includes('ERR_EVIDENCE_REFERENCED_BY_ACTIVE_CASE')
    ) {
      const code = msg.includes(':') ? msg.split(':')[0] : 'RETENTION_OR_LEGAL_HOLD_BLOCKED';
      return NextResponse.json({ success: false, code, error: redactInternal(msg) }, { status: 409 });
    }
    if (msg.includes('ERR_EVIDENCE_FILE_NOT_FOUND')) {
      return NextResponse.json({ success: false, code: 'ERR_EVIDENCE_FILE_NOT_FOUND', error: redactInternal(msg) }, { status: 404 });
    }
    return NextResponse.json({ success: false, code: 'EVIDENCE_DELETE_FAILED', error: redactInternal(msg) }, { status: 500 });
  }
}
