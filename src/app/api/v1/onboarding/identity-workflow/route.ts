// =============================================================================
// Phase 68: hosted identity verification (Deepvue Customer Onboarding workflow)
// GET  /api/v1/onboarding/identity-workflow  -> the signed-in customer's latest run (refreshed from Deepvue)
// POST /api/v1/onboarding/identity-workflow  -> start a run, or resume the open one; returns the link to continue
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { authErrorResponse, requireExactRole } from '@/lib/auth/route-auth';
import { ProviderError } from '@/lib/providers/provider-http';
import { IdentityWorkflowService } from '@/lib/kyc/identity/identity-workflow-service';
import { redactInternal } from '@/lib/http/safe-error';

export const dynamic = 'force-dynamic';

async function customer(req: NextRequest) {
  const auth = await RBACGuard.extractAuthVerified(req);
  requireExactRole(auth, ['BORROWER', 'LENDER']);
  const participantId = String(auth.userId);
  if (!/^\d+$/.test(participantId)) throw new Error('AUTH_REQUIRED: Sign in again.');
  return { auth, participantId };
}

function errorResponse(err: unknown) {
  const auth = authErrorResponse(err);
  if (auth) return auth;
  if (err instanceof ProviderError) {
    if (err.code === 'PILOT_NOT_ALLOWED' || err.code === 'WORKFLOW_NOT_CONFIGURED') {
      return NextResponse.json({ success: false, code: 'IDENTITY_WORKFLOW_UNAVAILABLE', error: redactInternal(err.message) }, { status: 409 });
    }
    if (err.subCode === 'INSUFFICIENT_BALANCE') {
      return NextResponse.json({ success: false, code: 'PROVIDER_UNAVAILABLE', error: 'PROVIDER_UNAVAILABLE: Online verification is paused. Please try again later.' }, { status: 503 });
    }
    return NextResponse.json({ success: false, code: 'PROVIDER_UNAVAILABLE', error: 'PROVIDER_UNAVAILABLE: We could not reach the verification service. Please try again in a few minutes.' }, { status: 502 });
  }
  const msg = err instanceof Error ? err.message : String(err);
  return NextResponse.json({ success: false, code: 'INTERNAL_ERROR', error: redactInternal(msg) }, { status: 500 });
}

export async function GET(req: NextRequest) {
  try {
    const { participantId } = await customer(req);
    const view = await IdentityWorkflowService.current(participantId);
    return NextResponse.json({ success: true, run: view });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { auth, participantId } = await customer(req);
    const authUserId = Number(auth.authUserId || 0);
    if (!Number.isInteger(authUserId) || authUserId <= 0) throw new Error('AUTH_REQUIRED: Sign in again.');
    const view = await IdentityWorkflowService.startOrResume({ participantId, authUserId, role: auth.role });
    return NextResponse.json({ success: true, run: view });
  } catch (err) {
    return errorResponse(err);
  }
}
