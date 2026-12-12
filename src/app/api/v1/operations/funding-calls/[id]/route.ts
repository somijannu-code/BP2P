// GET /api/v1/operations/funding-calls/[id] — funding call with pay-ins and event trail (Phase 65D).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { LenderPayinService } from '@/lib/funding/payin-service';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR']); // read-only for FINANCE_OPERATOR
    if (!/^\d+$/.test(id)) return NextResponse.json({ success: false, code: 'INVALID_ID' }, { status: 400 });
    const r = await LenderPayinService.getFundingCall(id);
    if (!r) return NextResponse.json({ success: false, code: 'FUNDING_CALL_NOT_FOUND' }, { status: 404 });
    return NextResponse.json(serialize({ success: true, ...r }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
