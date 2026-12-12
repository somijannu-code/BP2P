// GET /api/v1/operations/disbursements/[id] — disbursement with lender debits and event trail (Phase 65C).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { DisbursementService } from '@/lib/disbursement/disbursement-service';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR']); // read-only for FINANCE_OPERATOR
    if (!/^\d+$/.test(id)) return NextResponse.json({ success: false, code: 'INVALID_ID' }, { status: 400 });
    const r = await DisbursementService.get(id);
    if (!r) return NextResponse.json({ success: false, code: 'DISBURSEMENT_NOT_FOUND' }, { status: 404 });
    return NextResponse.json(serialize({ success: true, ...r }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
