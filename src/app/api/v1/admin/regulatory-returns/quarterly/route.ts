// GET /api/v1/admin/regulatory-returns/quarterly?quarterEnd=YYYY-MM-DD — Phase 88: the quarterly statements to
// the RBI Regional Office (NBFC-P2P Directions 2025, para 75): loans, escrow funds, complaints. Counts and amounts
// only. Sandbox figures are simulated and marked not for filing. Nothing is sent to the RBI from here.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, authErrorResponse } from '@/lib/auth/route-auth';
import { PostgresConnectionManager } from '@/db/client';
import { redactInternal } from '@/lib/http/safe-error';
import { buildQuarterlyReturn, quarterEndOf } from '@/lib/reporting/rbi-quarterly-return';
import { istBusinessDate } from '@/lib/servicing/date-utils';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR']);
    const asked = (req.nextUrl.searchParams.get('quarterEnd') || '').trim();
    const quarterEnd = asked || quarterEndOf(istBusinessDate());
    const db = await PostgresConnectionManager.getClient();
    const report = await buildQuarterlyReturn(db, quarterEnd);
    return NextResponse.json({ success: true, return: report }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const denied = authErrorResponse(err);
    if (denied) return denied;
    const msg = err instanceof Error ? err.message : String(err);
    if (/^VALIDATION_ERROR:/.test(msg)) {
      return NextResponse.json({ success: false, code: 'VALIDATION_ERROR', error: redactInternal(msg.replace(/^VALIDATION_ERROR:\s*/, '')) }, { status: 400 });
    }
    return NextResponse.json({ success: false, code: 'QUARTERLY_RETURN_ERROR', error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
