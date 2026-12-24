// Phase 90: POST /api/v1/admin/income-checks/[id]/decision -> checker step: confirm the income or return it.
// A different person from the maker, who has opened the same documents. Confirming runs the policy check again.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { IncomeCheckService } from '@/lib/income/income-check-service';
import { incomeErrorResponse, staffActor } from '../../http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS_CHECKER', 'UNDERWRITER']);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const body = await req.json().catch(() => ({}));
    const result = await IncomeCheckService.decide({ checkId: id, decision: body.decision, note: body.note }, staffActor(req, auth));
    return NextResponse.json({ success: true, result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return incomeErrorResponse(err);
  }
}
