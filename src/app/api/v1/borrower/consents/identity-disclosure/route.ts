// /api/v1/borrower/consents/identity-disclosure — the signed-in borrower's own consent to identity
// disclosure to committed lenders (RBI NBFC-P2P Para 40(1)(i); finding F65-27).
//   GET    → status + the current server-side consent text and version
//   POST   → { accepted: true, acknowledgedVersion } grants the current version (CSRF)
//   DELETE → withdraws (CSRF); explained honestly in the response
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { IdentityDisclosureConsentService } from '@/lib/consent/identity-disclosure-consent';

export const dynamic = 'force-dynamic';

const meta = (req: NextRequest) => ({
  ip: (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || '0.0.0.0',
  userAgent: req.headers.get('user-agent') || 'unknown',
});

function fail(err: unknown) {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || 'CONSENT_ERROR';
  const status = /^(AFFIRMATIVE_ACTION_REQUIRED|CONSENT_TEXT_OUTDATED)$/.test(code) ? 400 : /^(CONSENT_PURPOSE_INACTIVE|CONSENT_VERSION_MISMATCH)$/.test(code) ? 409 : 500;
  return NextResponse.json({ success: false, code, error: status === 500 ? 'Consent could not be updated.' : msg }, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function borrower(req: NextRequest, mutate: boolean) {
  const auth = await RBACGuard.extractAuthVerified(req);
  if (mutate) RBACGuard.requireCsrfForCookieMutation(req, auth);
  requireExactRole(auth, ['BORROWER']);
  const actor = resolveActorUserId(auth);
  return { actor, participantId: await requireBorrowerParticipantId(actor) };
}

export async function GET(req: NextRequest) {
  try {
    const { participantId } = await borrower(req, false);
    return NextResponse.json({ success: true, consent: await IdentityDisclosureConsentService.status(participantId) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return fail(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { actor, participantId } = await borrower(req, true);
    const b = await req.json().catch(() => ({}));
    const r = await IdentityDisclosureConsentService.grant({ participantId, actorUserId: actor, acknowledgedVersion: b.acknowledgedVersion, accepted: b.accepted, ...meta(req) });
    return NextResponse.json({ success: true, isExisting: r.isExisting, consent: r.status }, { status: r.isExisting ? 200 : 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { actor, participantId } = await borrower(req, true);
    const r = await IdentityDisclosureConsentService.withdraw({ participantId, actorUserId: actor, ...meta(req) });
    return NextResponse.json({ success: true, isExisting: r.isExisting, consent: r.status }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return fail(err);
  }
}
