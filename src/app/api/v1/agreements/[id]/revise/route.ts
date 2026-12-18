// =============================================================================
// Revise Agreement Version API Route
// POST /api/v1/agreements/[id]/revise
// Phase 25: Version Invalidation and Re-Acceptance Workflow
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { reviewNoteText, missingReviewNoteResponse } from '@/lib/http/review-note';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { LoanAgreementService } from '@/lib/agreements/agreement-service';
import { PostgresConnectionManager } from '@/db/client';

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
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only Operations Maker or Admin can revise loan agreements.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { interestRateBps, originationFeePaise, disclosuresNote } = body;
    // Phase 72: the staff member writes the revision reason; no canned default.
    const reason = reviewNoteText(body.reason);
    const reasonError = missingReviewNoteResponse(reason, 'the reason for this revision');
    if (reasonError) return reasonError;

    const db = await PostgresConnectionManager.getClient();
    const result = await LoanAgreementService.invalidateAndReviseAgreement(
      BigInt(params.id),
      {
        interestRateBps: interestRateBps ? parseInt(interestRateBps, 10) : undefined,
        originationFeePaise: originationFeePaise ? BigInt(originationFeePaise) : undefined,
        disclosuresNote,
      },
      BigInt(authUserId),
      auth.role,
      reason
    );

    return NextResponse.json({
      success: true,
      agreement: serializeWithBigInt(result.agreement),
      newVersion: serializeWithBigInt(result.newVersion),
    });
  } catch (err: any) {
    const status = err.message.includes('NOT_FOUND') ? 404 : 400;
    return NextResponse.json(
      { success: false, code: 'REVISION_FAILED', error: redactInternal(err.message) },
      { status }
    );
  }
}
