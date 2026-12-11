// =============================================================================
// Pre-Disbursement Readiness Evaluation API Route
// POST /api/v1/agreements/[id]/readiness
// Phase 25: 10 Comprehensive Pre-Disbursement Readiness Gates
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { PreDisbursementReadinessService } from '@/lib/agreements/readiness-service';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    if (!auth.isOperations && !auth.isCompliance && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only Operations, Compliance, or Admin can evaluate pre-disbursement readiness.' },
        { status: 403 }
      );
    }

    const db = await PostgresConnectionManager.getClient();
    const report = await PreDisbursementReadinessService.evaluateReadiness(
      BigInt(params.id),
      BigInt(authUserId),
      db
    );

    return NextResponse.json({
      success: true,
      report: serializeWithBigInt(report),
    });
  } catch (err: any) {
    const status = err.message.includes('NOT_FOUND') ? 404 : 400;
    return NextResponse.json(
      { success: false, code: 'READINESS_EVALUATION_FAILED', error: redactInternal(err.message) },
      { status }
    );
  }
}
