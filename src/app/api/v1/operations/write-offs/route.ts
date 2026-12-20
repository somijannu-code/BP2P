// GET  /api/v1/operations/write-offs — loans more than 90 days past due that can be written off, and
//      write-offs proposed or done (staff, read)
// POST /api/v1/operations/write-offs — (Phase 74)
//   stage PROPOSE: { agreementId, notes }               (ADMIN, OPERATIONS, OPERATIONS_MAKER)
//   stage DECIDE:  { id, decision: APPROVE|REJECT, notes } (ADMIN, OPERATIONS_CHECKER; never the maker)
// A write-off moves no money: it records each lender's loss pro rata to the principal they lent.
// Every step needs the reviewer's own note (10+ characters).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { authErrorResponse, requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { redactInternal } from '@/lib/http/safe-error';
import { decideWriteOff, listWriteOffs, proposeWriteOff } from '@/lib/servicing/write-off-service';

export const dynamic = 'force-dynamic';

const READERS = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR'] as const;

function errorResponse(err: unknown): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || 'REQUEST_FAILED';
  const status =
    code === 'VALIDATION_ERROR' ? 400 :
    /NOT_FOUND$/.test(code) ? 404 :
    code === 'MAKER_CHECKER_VIOLATION' ? 403 :
    /^(WRITE_OFF_NOT_ELIGIBLE|WRITE_OFF_ALREADY_DONE|WRITE_OFF_ALREADY_PROPOSED|WRITE_OFF_INVALID_STATE|WRITE_OFF_PLAN_CHANGED)$/.test(code) ? 409 :
    code === 'WRITE_OFF_RECONCILIATION_FAILED' ? 422 :
    500;
  return NextResponse.json(
    { success: false, code, error: status === 500 ? 'Something went wrong. Please try again.' : redactInternal(msg) },
    { status }
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, [...READERS]);
    return NextResponse.json({ success: true, ...(await listWriteOffs()) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const b = await req.json().catch(() => ({}));
    const notes = typeof b.notes === 'string' ? b.notes : '';
    if (b.stage === 'PROPOSE') {
      requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER']);
      const r = await proposeWriteOff({ agreementId: String(b.agreementId ?? ''), makerUserId: resolveActorUserId(auth), notes });
      return NextResponse.json({ success: true, writeOff: r });
    }
    if (b.stage === 'DECIDE') {
      requireExactRole(auth, ['ADMIN', 'OPERATIONS_CHECKER']);
      const r = await decideWriteOff({ id: String(b.id ?? ''), checkerUserId: resolveActorUserId(auth), decision: b.decision, notes });
      return NextResponse.json({ success: true, writeOff: r });
    }
    throw new Error('VALIDATION_ERROR: stage must be PROPOSE or DECIDE.');
  } catch (err) {
    return errorResponse(err);
  }
}
