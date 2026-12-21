// GET  /api/v1/operations/listing-extensions — open listings whose funding deadline can be extended,
//      and extensions proposed or decided (staff, read)
// POST /api/v1/operations/listing-extensions — (Phase 75)
//   stage PROPOSE: { listingId, extraDays, notes }          (ADMIN, OPERATIONS, OPERATIONS_MAKER)
//   stage DECIDE:  { id, decision: APPROVE|REJECT, notes }  (ADMIN, OPERATIONS_CHECKER; never the maker)
// At most one extension per listing, 1–14 extra days (draft policy). Every step needs the reviewer's
// own note (10+ characters).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { authErrorResponse, requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { redactInternal } from '@/lib/http/safe-error';
import { decideDeadlineExtension, listDeadlineExtensions, proposeDeadlineExtension } from '@/lib/marketplace/deadline-extension';

export const dynamic = 'force-dynamic';

const READERS = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COMPLIANCE', 'AUDITOR'] as const;

function errorResponse(err: unknown): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || 'REQUEST_FAILED';
  const status =
    code === 'VALIDATION_ERROR' ? 400 :
    /NOT_FOUND$/.test(code) ? 404 :
    code === 'MAKER_CHECKER_VIOLATION' ? 403 :
    /^(EXTENSION_NOT_ALLOWED|EXTENSION_ALREADY_USED|EXTENSION_ALREADY_PROPOSED|EXTENSION_INVALID_STATE|EXTENSION_PLAN_CHANGED)$/.test(code) ? 409 :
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
    return NextResponse.json({ success: true, ...(await listDeadlineExtensions()) });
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
      const r = await proposeDeadlineExtension({ listingId: String(b.listingId ?? ''), extraDays: b.extraDays, makerUserId: resolveActorUserId(auth), notes });
      return NextResponse.json({ success: true, extension: r });
    }
    if (b.stage === 'DECIDE') {
      requireExactRole(auth, ['ADMIN', 'OPERATIONS_CHECKER']);
      const r = await decideDeadlineExtension({ id: String(b.id ?? ''), checkerUserId: resolveActorUserId(auth), checkerRole: String((auth as any)?.role || ''), decision: b.decision, notes });
      return NextResponse.json({ success: true, extension: r });
    }
    throw new Error('VALIDATION_ERROR: stage must be PROPOSE or DECIDE.');
  } catch (err) {
    return errorResponse(err);
  }
}
