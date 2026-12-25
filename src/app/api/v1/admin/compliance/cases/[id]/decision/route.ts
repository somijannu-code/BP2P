// =============================================================================
// POST /api/v1/admin/compliance/cases/[id]/decision: checker decision on a compliance case.
// Phase 59 security fix: the checker identity is derived ONLY from the verified session.
// (Previously `body.checkerUserId` was trusted, letting a maker approve their own case by
// supplying another user id, which bypassed maker-checker segregation of duties.)
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { authErrorResponse } from '@/lib/auth/route-auth';
import { inTx } from '@/lib/staff/tx';
import { assertMayActOnCase, MakerCheckerEngine, refuseSanctionsHere } from '@/lib/compliance/maker-checker';

const DECISIONS = new Set(['APPROVED', 'OVERRULED_REJECT', 'RETURNED_TO_MAKER']);

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  // Session is verified against the revocation store (a revoked checker session cannot decide).
  const auth = await RBACGuard.extractAuthVerified(req);

  if (!auth.isAuthenticated) {
    return NextResponse.json({ success: false, code: 'AUTHENTICATION_REQUIRED', error: 'Sign in required.' }, { status: 401 });
  }
  if (!auth.isChecker && !auth.isCompliance) {
    return NextResponse.json(
      { success: false, code: 'CHECKER_ROLE_REQUIRED', error: 'Only a checker or compliance officer can decide a compliance case.' },
      { status: 403 }
    );
  }

  const checkerUserId = Number(auth.authUserId || auth.userId);
  if (!Number.isInteger(checkerUserId) || checkerUserId <= 0) {
    return NextResponse.json({ success: false, code: 'AUTHENTICATION_REQUIRED', error: 'Session identity could not be resolved.' }, { status: 401 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'Request body must be JSON.' }, { status: 400 });
  }

  if (body.checkerUserId !== undefined && Number(body.checkerUserId) !== checkerUserId) {
    return NextResponse.json(
      { success: false, code: 'CHECKER_IDENTITY_MISMATCH', error: 'The checker is always the signed-in user.' },
      { status: 403 }
    );
  }

  const decision = String(body.decision || '');
  if (!DECISIONS.has(decision)) {
    return NextResponse.json({ success: false, code: 'INVALID_DECISION', error: 'decision must be APPROVED, OVERRULED_REJECT or RETURNED_TO_MAKER.' }, { status: 400 });
  }
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 2000) : '';
  // Every checker decision carries the checker's own reason (no canned note).
  if (notes.length < 10) {
    return NextResponse.json({ success: false, code: 'REASON_REQUIRED', error: 'Write the reason for your decision in your own words (at least 10 characters).' }, { status: 400 });
  }

  try {
    await assertMayActOnCase(await PostgresConnectionManager.getClient(), params.id, auth.role);
    await refuseSanctionsHere(await PostgresConnectionManager.getClient(), params.id);
    const result = await inTx((tx) => MakerCheckerEngine.executeCheckerDecision(params.id, checkerUserId, decision as any, notes, tx));
    return NextResponse.json({ success: true, message: `Checker decision '${decision}' executed successfully.`, result });
  } catch (err: any) {
    const denied = authErrorResponse(err);
    if (denied) return denied;
    const msg = String(err?.message || 'Compliance decision failed.');
    const changed = /^(CASE_CHANGED|USE_RESCREENING): (.*)$/.exec(msg);
    if (changed) return NextResponse.json({ success: false, code: changed[1], error: changed[2] }, { status: 409 });
    const selfApproval = msg.includes('Segregation of Duties');
    return NextResponse.json(
      { success: false, error: redactInternal(msg), code: selfApproval ? 'MAKER_CHECKER_SELF_APPROVAL_BLOCKED' : 'COMPLIANCE_ERROR' },
      { status: selfApproval ? 403 : 400 }
    );
  }
}
