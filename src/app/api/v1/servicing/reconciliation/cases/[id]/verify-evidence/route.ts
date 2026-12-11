// =============================================================================
// Chronology Reconciliation Case Verify Evidence API Route
// POST /api/v1/servicing/reconciliation/cases/[id]/verify-evidence
// Phase 26.1.3.3: Checker Evidence Authenticity Dual Control
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { ChronologyReconciliationService } from '@/lib/servicing/chronology-reconciliation-service';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';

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
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['OPERATIONS_CHECKER', 'ADMIN', 'COMPLIANCE']);

    const authUserId = resolveActorUserId(auth);
    const actorRole = auth.role;

    const body = await req.json();
    const { eventId, decision, verificationReason } = body;

    if (!eventId) {
      return NextResponse.json(
        {
          success: false,
          code: 'MISSING_EVENT_ID',
          error: 'eventId is required to verify evidence.',
        },
        { status: 400 }
      );
    }

    if (!decision || (decision !== 'VERIFY' && decision !== 'REJECT')) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_DECISION',
          error: "Decision must be either 'VERIFY' or 'REJECT'.",
        },
        { status: 400 }
      );
    }

    if (!verificationReason || verificationReason.trim().length < 5) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_VERIFICATION_REASON',
          error: 'Substantive verification reason of at least 5 characters is required.',
        },
        { status: 400 }
      );
    }

    const caseId = BigInt(params.id);
    const parsedEventId = BigInt(eventId);

    const verifiedEvent = await ChronologyReconciliationService.verifyEventEvidence({
      caseId,
      eventId: parsedEventId,
      decision,
      verificationReason,
      actorUserId: BigInt(authUserId),
      actorRole,
    });

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        message: `Event evidence for event ${eventId} in case ${caseId} successfully ${decision === 'VERIFY' ? 'verified' : 'rejected'}.`,
        data: verifiedEvent,
      }),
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
        code: err.message.includes(':') ? err.message.split(':')[0] : 'EVIDENCE_VERIFICATION_FAILED',
        error: redactInternal(err.message),
      },
      { status: 400 }
    );
  }
}
