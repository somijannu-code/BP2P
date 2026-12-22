// =============================================================================
// Phase 82: GET /api/v1/onboarding/journey — the signed-in customer's own onboarding journey
// (Account → Identity → Details → Done), verified name / DOB to prefill read-only, and payout-account status.
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { authErrorResponse, requireExactRole } from '@/lib/auth/route-auth';
import { redactInternal } from '@/lib/http/safe-error';
import { onboardingJourney, workflowAvailableFor } from '@/lib/onboarding/journey';
import { defaultReportClient } from '@/lib/onboarding/workflow-submit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const participantId = String(auth.userId);
    if (!/^\d+$/.test(participantId)) throw new Error('AUTH_REQUIRED: Sign in again.');
    const db = await PostgresConnectionManager.getClient();
    const workflowAvailable = await workflowAvailableFor(db, participantId);
    const journey = await onboardingJourney(db, participantId, auth.role === 'LENDER' ? 'LENDER' : 'BORROWER', {
      workflowAvailable,
      client: defaultReportClient(),
    });
    return NextResponse.json({ success: true, journey }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const a = authErrorResponse(err);
    if (a) return a;
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, code: 'INTERNAL_ERROR', error: redactInternal(msg) }, { status: 500 });
  }
}
