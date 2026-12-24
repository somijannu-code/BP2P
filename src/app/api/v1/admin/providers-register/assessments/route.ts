// Phase 93: yearly provider self-assessment, by two people (ADMIN, COMPLIANCE).
// POST — { providerId, year, pricingKeptInHouse, answers, findings } to submit, or { assessmentId, approve, reason } to decide.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { staffActor } from '@/lib/staff/tx';
import { decideAssessment, submitAssessment } from '@/lib/compliance/provider-register';
import { NO_STORE, registerErrorResponse } from '@/lib/compliance/registers-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    const actor = staffActor(req, auth);
    const b = await req.json().catch(() => ({}));
    if (b?.assessmentId) await decideAssessment(actor, String(b.assessmentId), b);
    else await submitAssessment(actor, String(b?.providerId || ''), b);
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}
