// =============================================================================
// Documented Manual Chronology Reconciliation API Route
// POST /api/v1/servicing/reconciliation/chronology-resolve
// Phase 26.1.3.1: Resolution of Historical Reconstructed Chronology Exceptions
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { RepaymentService } from '@/lib/servicing/repayment-service';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['OPERATIONS_CHECKER', 'ADMIN']);

    const authUserId = resolveActorUserId(auth);
    const actorRole = auth.role;

    const body = await req.json();
    const { installmentId, settlementProofReference, verifiedSequence, resolutionNotes } = body;

    if (!installmentId || !settlementProofReference || !resolutionNotes) {
      return NextResponse.json(
        {
          success: false,
          code: 'MISSING_REQUIRED_FIELDS',
          error: 'installmentId, settlementProofReference, and resolutionNotes are required.',
        },
        { status: 400 }
      );
    }

    await RepaymentService.resolveChronologyException({
      installmentId: BigInt(installmentId),
      settlementProofReference,
      verifiedSequence: verifiedSequence
        ? verifiedSequence.map((v: any) => ({
            paymentEventId: BigInt(v.paymentEventId),
            sequenceNumber: Number(v.sequenceNumber),
          }))
        : undefined,
      resolutionNotes,
      actorUserId: BigInt(authUserId),
      actorRole,
    });

    return NextResponse.json(
      {
        success: true,
        message: `Historical payment chronology for installment ${installmentId} successfully resolved and marked as MANUALLY_RECONCILED.`,
      },
      { status: 200 }
    );
  } catch (err: any) {
    {
      const denied = authErrorResponse(err);
      if (denied) return denied;
    }
    return NextResponse.json(
      {
        success: false,
        code: err.message.includes(':') ? err.message.split(':')[0] : 'RECONCILIATION_FAILED',
        error: redactInternal(err.message),
      },
      { status: 400 }
    );
  }
}
