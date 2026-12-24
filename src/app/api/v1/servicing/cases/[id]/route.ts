// Phase 95: GET /api/v1/servicing/cases/[id] — one overdue case with every contact logged and how each promise turned out.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { followUpErrorResponse, NO_STORE } from '@/lib/servicing/follow-up-http';
import { caseDetail } from '@/lib/servicing/follow-ups';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);
    const { id } = await context.params;
    const db = await PostgresConnectionManager.getClient();
    return NextResponse.json({ success: true, ...(await caseDetail(db, id, resolveActorUserId(auth))) }, { headers: NO_STORE });
  } catch (err) {
    return followUpErrorResponse(err);
  }
}
