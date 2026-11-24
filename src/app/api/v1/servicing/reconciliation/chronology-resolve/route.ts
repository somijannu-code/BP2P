// =============================================================================
// Documented Manual Chronology Reconciliation API Route
// POST /api/v1/servicing/reconciliation/chronology-resolve
// Phase 26.1.3.1: Resolution of Historical Reconstructed Chronology Exceptions
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { RepaymentService } from '@/lib/servicing/repayment-service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = RBACGuard.extractAuth(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    RBACGuard.requireRole(auth, ['OPERATIONS_CHECKER', 'ADMIN']);

    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : 1);
    const actorRole = auth.role || 'OPERATIONS_CHECKER';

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
    return NextResponse.json(
      {
        success: false,
        code: err.message.includes(':') ? err.message.split(':')[0] : 'RECONCILIATION_FAILED',
        error: err.message,
      },
      { status: 400 }
    );
  }
}
