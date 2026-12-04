// =============================================================================
// Chronology Reconciliation Case Review API Route
// POST /api/v1/servicing/reconciliation/cases/[id]/review
// Phase 26.1.3.2: Maker-Checker Dual Control Case Review (Checker / Admin Only)
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { ChronologyReconciliationService } from '@/lib/servicing/chronology-reconciliation-service';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = RBACGuard.extractAuth(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    RBACGuard.requireRole(auth, ['OPERATIONS_CHECKER', 'ADMIN']);

    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : 1);
    const actorRole = auth.role || 'OPERATIONS_CHECKER';

    const body = await req.json();
    const { decision, reviewNotes, rejectionReason } = body;

    if (!decision || (decision !== 'APPROVE' && decision !== 'REJECT')) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_DECISION',
          error: "Decision must be either 'APPROVE' or 'REJECT'.",
        },
        { status: 400 }
      );
    }

    if (!reviewNotes || reviewNotes.trim().length < 5) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_REVIEW_NOTES',
          error: 'Substantive review notes of at least 5 characters are required.',
        },
        { status: 400 }
      );
    }

    const caseId = BigInt(params.id);

    const reviewedCase = await ChronologyReconciliationService.reviewCase({
      caseId,
      decision,
      reviewNotes,
      rejectionReason,
      actorUserId: BigInt(authUserId),
      actorRole,
    });

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        message: `Reconciliation case ${caseId} successfully ${decision === 'APPROVE' ? 'approved' : 'rejected'}.`,
        data: reviewedCase,
      }),
      { status: 200 }
    );
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        code: err.message.includes(':') ? err.message.split(':')[0] : 'CASE_REVIEW_FAILED',
        error: err.message,
      },
      { status: 400 }
    );
  }
}
