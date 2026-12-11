// =============================================================================
// Servicing Notes API Route
// POST /api/v1/servicing/notes
// Phase 26: Fair Practices Code Internal Servicing Notes & Follow-Ups
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { DelinquencyService } from '@/lib/servicing/delinquency-service';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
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
