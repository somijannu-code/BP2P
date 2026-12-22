// =============================================================================
// Phase 80: POST /api/v1/admin/identity-workflow-runs/recheck-pan
// Staff "Re-check PAN" for a customer whose online (DigiLocker workflow) verification could not
// verify the PAN. KYC officers, compliance and admin only (RECOMMEND_KYC_CASE + exact role), CSRF,
// a typed reason (10+ characters), rate-limited, audit-logged. PAN is never returned or logged in full.
// Body: { participantId: string, reason: string, pan?: string }  (pan only when none is on file)
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { redactInternal } from '@/lib/http/safe-error';
import { ProviderError } from '@/lib/providers/provider-http';
import { IdentityWorkflowService } from '@/lib/kyc/identity/identity-workflow-service';
import { PAN_RECHECK_ROLES, WorkflowKycProcessor } from '@/lib/kyc/identity/workflow-kyc-processor';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'RECOMMEND_KYC_CASE');
    if (!(PAN_RECHECK_ROLES as readonly string[]).includes(String(auth.role))) {
      return NextResponse.json({ success: false, code: 'FORBIDDEN', error: 'Only KYC officers, compliance or admin can re-check a PAN.' }, { status: 403 });
    }
    const body = await req.json().catch(() => ({}));
    const participantId = String(body?.participantId ?? '').trim();
    const staffUserId = Number(auth.authUserId || auth.userId);
    const result = await WorkflowKycProcessor.recheckPan(
      { participantId, staffUserId, staffRole: String(auth.role), reason: String(body?.reason ?? ''), pan: typeof body?.pan === 'string' ? body.pan : undefined },
      { client: IdentityWorkflowService.client() }
    );
    return NextResponse.json({ success: true, result });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('VALIDATION_ERROR')) {
      return NextResponse.json({ success: false, code: 'VALIDATION_ERROR', error: redactInternal(msg.replace(/^VALIDATION_ERROR:\s*/, '')) }, { status: 400 });
    }
    if (msg.startsWith('RATE_LIMITED')) {
      return NextResponse.json({ success: false, code: 'RATE_LIMITED', error: 'Too many PAN re-checks. Try again later.' }, { status: 429 });
    }
    if (err instanceof ProviderError) {
      return NextResponse.json({ success: false, code: 'PROVIDER_UNAVAILABLE', error: 'The verification service could not be reached. Try again later.' }, { status: 502 });
    }
    return AdminRbacService.handleError(err);
  }
}
