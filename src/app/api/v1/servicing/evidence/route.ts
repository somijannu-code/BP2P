// =============================================================================
// Phase 25: Durable Servicing Evidence Vault API
// GET  /api/v1/servicing/evidence -> List evidence metadata (tenant & RBAC scoped)
// POST /api/v1/servicing/evidence -> Upload & AES-256-GCM encrypt servicing evidence
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { authErrorResponse } from '@/lib/auth/route-auth';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { PostgresConnectionManager, DatabaseClient } from '@/db/client';
import {
  SERVICING_EVIDENCE_STORAGE_ARCHITECTURE,
  ServicingEvidenceStorage,
} from '@/lib/servicing/evidence-storage';

export const dynamic = 'force-dynamic';

const jsonUploadSchema = z.object({
  agreementId: z.union([z.string().regex(/^\d+$/), z.number().int().positive()]),
  installmentId: z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(3).max(64),
  contentBase64: z.string().min(4),
});

function serializeBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

async function resolveActorParticipantId(db: DatabaseClient, authUserId: number): Promise<bigint | null> {
  const res = await db.query<{ participant_id: string | null }>(
    `SELECT participant_id FROM auth_users WHERE id = $1 LIMIT 1;`,
    [authUserId.toString()]
  );
  const raw = res.rows[0]?.participant_id;
  return raw ? BigInt(raw) : null;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth.isAuthenticated) {
      return NextResponse.json({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' }, { status: 401 });
    }

    const authUserId = auth.authUserId || Number(auth.userId);
    if (!authUserId || isNaN(authUserId)) {
      return NextResponse.json({ success: false, code: 'INVALID_SESSION', error: 'Invalid session identity.' }, { status: 401 });
    }

    const db = await PostgresConnectionManager.getClient();
    const isStaff = AdminRbacService.isPrivilegedStaffRole(auth.role);
    let participantId: bigint | null = null;

    if (isStaff) {
      const canView =
        AdminRbacService.hasPermission(auth, 'VIEW_SERVICING_OVERSIGHT') ||
        AdminRbacService.hasPermission(auth, 'VIEW_DOCUMENT_VAULT');
      if (!canView) {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN_PERMISSION', error: 'Role lacks servicing evidence inspection permission.' },
          { status: 403 }
        );
      }
    } else if (auth.role === 'BORROWER' || auth.role === 'LENDER') {
      participantId = await resolveActorParticipantId(db, authUserId);
      if (!participantId) {
        return NextResponse.json(
          { success: false, code: 'PARTICIPANT_NOT_ONBOARDED', error: 'Participant onboarding incomplete.' },
          { status: 409 }
        );
      }
    } else {
      return NextResponse.json({ success: false, code: 'FORBIDDEN_ROLE', error: 'Access denied.' }, { status: 403 });
    }

    const sp = req.nextUrl.searchParams;
    const rawAgreementId = sp.get('agreementId');
    const rawParticipantId = sp.get('participantId');
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '50', 10) || 50));

    const agreementId = rawAgreementId && /^\d+$/.test(rawAgreementId) ? BigInt(rawAgreementId) : undefined;
    const filterParticipantId =
      isStaff && rawParticipantId && /^\d+$/.test(rawParticipantId) ? BigInt(rawParticipantId) : undefined;

    const items = await ServicingEvidenceStorage.listEvidenceMetadata(
      { userId: BigInt(authUserId), role: auth.role, participantId },
      { agreementId, participantId: filterParticipantId, limit },
      db
    );

    return NextResponse.json(
      serializeBigInt({
        success: true,
        architecture: SERVICING_EVIDENCE_STORAGE_ARCHITECTURE,
        count: items.length,
        items,
      })
    );
  } catch (err: any) {
    {
      const denied = authErrorResponse(err);
      if (denied) return denied;
    }
    const msg = err?.message || 'Unable to list servicing evidence.';
    const status = msg.includes('UNAUTHORIZED_EVIDENCE_ACCESS') ? 403 : 500;
    return NextResponse.json({ success: false, code: 'EVIDENCE_LIST_FAILED', error: redactInternal(msg) }, { status });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth.isAuthenticated) {
      return NextResponse.json({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' }, { status: 401 });
    }
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const authUserId = auth.authUserId || Number(auth.userId);
    if (!authUserId || isNaN(authUserId)) {
      return NextResponse.json({ success: false, code: 'INVALID_SESSION', error: 'Invalid session identity.' }, { status: 401 });
    }

    const db = await PostgresConnectionManager.getClient();
    const allowedStaffRoles = new Set([
      'ADMIN',
      'OPERATIONS',
      'OPERATIONS_MAKER',
      'OPERATIONS_CHECKER',
      'FINANCE_OPERATOR',
      'COMPLIANCE',
    ]);

    let participantId: bigint | null = null;
    const isStaff = AdminRbacService.isPrivilegedStaffRole(auth.role);
    if (isStaff) {
      if (!allowedStaffRoles.has(auth.role)) {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN_ROLE', error: `Role '${auth.role}' cannot upload servicing evidence.` },
          { status: 403 }
        );
      }
    } else if (auth.role === 'BORROWER' || auth.role === 'LENDER') {
      participantId = await resolveActorParticipantId(db, authUserId);
      if (!participantId) {
        return NextResponse.json(
          { success: false, code: 'PARTICIPANT_NOT_ONBOARDED', error: 'Participant onboarding incomplete.' },
          { status: 409 }
        );
      }
    } else {
      return NextResponse.json({ success: false, code: 'FORBIDDEN_ROLE', error: 'Access denied.' }, { status: 403 });
    }

    let agreementId: bigint;
    let installmentId: bigint;
    let fileName: string;
    let mimeType: string;
    let rawBytes: Buffer;

    const contentType = (req.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;
      const agStr = String(formData.get('agreementId') || '');
      const instStr = String(formData.get('installmentId') || '0');
      if (!file || !/^\d+$/.test(agStr) || !/^\d+$/.test(instStr)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_UPLOAD_PAYLOAD', error: 'Valid file, agreementId, and installmentId are required.' },
          { status: 400 }
        );
      }
      agreementId = BigInt(agStr);
      installmentId = BigInt(instStr);
      fileName = file.name;
      mimeType = file.type || 'application/pdf';
      rawBytes = Buffer.from(await file.arrayBuffer());
    } else {
      const rawBody = await req.json().catch(() => null);
      const parsed = jsonUploadSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', error: parsed.error.issues[0]?.message || 'Invalid evidence upload payload.' },
          { status: 400 }
        );
      }
      agreementId = BigInt(parsed.data.agreementId);
      installmentId = BigInt(parsed.data.installmentId);
      fileName = parsed.data.fileName;
      mimeType = parsed.data.mimeType;
      rawBytes = Buffer.from(parsed.data.contentBase64, 'base64');
    }

    // Tenant authorization for BORROWER / LENDER uploads: verify agreement membership
    if (!isStaff && participantId !== null) {
      const authCheck =
        auth.role === 'BORROWER'
          ? await db.query<{ id: string }>(
              `SELECT id FROM p2p_loan_agreements WHERE id = $1::bigint AND borrower_id = $2::bigint LIMIT 1;`,
              [agreementId.toString(), participantId.toString()]
            )
          : await db.query<{ id: string }>(
              `SELECT id FROM p2p_loan_agreement_lender_participations WHERE agreement_id = $1::bigint AND lender_id = $2::bigint LIMIT 1;`,
              [agreementId.toString(), participantId.toString()]
            );

      if (authCheck.rows.length === 0) {
        return NextResponse.json(
          {
            success: false,
            code: 'UNAUTHORIZED_EVIDENCE_ACCESS',
            error: 'Authenticated participant is not linked to the specified loan agreement.',
          },
          { status: 403 }
        );
      }
    }

    const stored = await ServicingEvidenceStorage.uploadEvidenceDocument(
      {
        agreementId,
        installmentId,
        fileName,
        mimeType,
        rawBytes,
        uploadedByUserId: BigInt(authUserId),
        participantId,
      },
      db
    );

    await recordAdminAuditEvent({
      auth,
      actionType: 'SERVICING_EVIDENCE_UPLOADED',
      targetEntityType: 'SERVICING_EVIDENCE_OBJECT',
      targetEntityId: stored.objectUuid,
      details: {
        objectUuid: stored.objectUuid,
        evidenceDocumentUri: stored.evidenceDocumentUri,
        agreementId: agreementId.toString(),
        installmentId: installmentId.toString(),
        mimeType: stored.mimeType,
        fileSizeBytes: stored.fileSizeBytes,
        fileHashSha256: stored.fileHashSha256,
        storageBackend: stored.storageBackend,
      },
      client: db,
    });

    return NextResponse.json(serializeBigInt({ success: true, evidence: stored }), { status: 201 });
  } catch (err: any) {
    {
      const denied = authErrorResponse(err);
      if (denied) return denied;
    }
    const msg = err?.message || 'Failed to store servicing evidence.';
    if (msg.includes('CSRF')) {
      return NextResponse.json({ success: false, code: 'CSRF_INVALID', error: redactInternal(msg) }, { status: 403 });
    }
    if (
      msg.includes('ERR_EMPTY_FILE') ||
      msg.includes('ERR_FILE_TOO_LARGE') ||
      msg.includes('ERR_UNSUPPORTED_MIME_TYPE') ||
      msg.includes('ERR_MIME_SPOOFING') ||
      msg.includes('ERR_PATH_TRAVERSAL') ||
      msg.includes('ERR_MALICIOUS_CONTENT') ||
      msg.includes('ERR_FILENAME') ||
      msg.includes('AADHAAR_STORAGE_PROHIBITED')
    ) {
      const code = msg.includes(':') ? msg.split(':')[0] : 'INVALID_EVIDENCE_FILE';
      return NextResponse.json({ success: false, code, error: redactInternal(msg) }, { status: 400 });
    }
    return NextResponse.json({ success: false, code: 'EVIDENCE_UPLOAD_FAILED', error: redactInternal(msg) }, { status: 500 });
  }
}
