// =============================================================================
// Servicing Notes API Route
// GET  /api/v1/servicing/notes?caseId=… (list a case's notes, newest first)
// POST /api/v1/servicing/notes
// Phase 26: Fair Practices Code Internal Servicing Notes & Follow-Ups
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { DelinquencyService } from '@/lib/servicing/delinquency-service';
import { PostgresConnectionManager } from '@/db/client';
import { formatIndiaDate } from '@/lib/ui/format';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);
    const caseId = req.nextUrl.searchParams.get('caseId') || '';
    if (!/^\d{1,18}$/.test(caseId)) {
      return NextResponse.json({ success: false, code: 'INVALID_CASE_ID', error: 'caseId must be a number.' }, { status: 400 });
    }
    const db = await PostgresConnectionManager.getClient();
    const r = await db.query(
      `SELECT id, case_id, agreement_id, author_role, action_type, notes, follow_up_date, created_at
       FROM p2p_servicing_notes WHERE case_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100;`,
      [caseId]
    );
    const data = r.rows.map((n: any) => ({
      id: String(n.id),
      caseId: String(n.case_id),
      agreementId: String(n.agreement_id),
      authorRole: n.author_role,
      actionType: n.action_type,
      notes: n.notes,
      followUpDate: n.follow_up_date ? formatIndiaDate(n.follow_up_date) : null,
      createdAt: new Date(n.created_at).toISOString(),
    }));
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    const auth = authErrorResponse(error);
    if (auth) return auth;
    return NextResponse.json({ success: false, error: redactInternal(error?.message) || 'Could not load notes.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'SYSTEM']);

    const authUserId = resolveActorUserId(auth);
    const authorRole = auth.role || 'OPERATIONS';

    const body = await req.json();
    const { caseId, agreementId, actionType, notes, followUpDate } = body;

    if (!caseId || !agreementId || !actionType || !notes) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_PAYLOAD',
          error: 'caseId, agreementId, actionType, and notes are required.',
        },
        { status: 400 }
      );
    }

    const noteRecord = await DelinquencyService.addServicingNote({
      caseId: BigInt(caseId),
      agreementId: BigInt(agreementId),
      authorUserId: BigInt(authUserId),
      authorRole,
      actionType,
      notes,
      followUpDate,
    });

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        message: 'Servicing note successfully added.',
        data: noteRecord,
      }),
      { status: 201 }
    );
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return NextResponse.json(
      {
        success: false,
        code: error.message.includes(':') ? error.message.split(':')[0] : 'NOTE_CREATION_FAILED',
        error: redactInternal(error.message),
      },
      { status: 400 }
    );
  }
}
