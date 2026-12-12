// =============================================================================
// Operations CA Net-Worth Certification Revocation API Route
// POST /api/v1/operations/ca-certifications/[id]/revoke
// Phase 22.1: Independent Commitment Integrity & CA Certification Audit
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { CaCertificationService } from '@/lib/compliance/ca-certification-service';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    // Revoking a verified certificate is a checker-level decision (DECIDE_CA_CERT_CHECKER).
    if (!AdminRbacService.hasPermission(auth, 'DECIDE_CA_CERT_CHECKER')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only a checker (Operations Checker, Compliance or Admin) can revoke a CA certificate.' },
        { status: 403 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const caseId = BigInt(params.id);
    const body = await req.json().catch(() => ({}));
    const reason = body.reason;

    if (!reason || reason.trim().length === 0) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'reason is required for revocation.' },
        { status: 400 }
      );
    }

    const revokedCase = await CaCertificationService.revokeCertificate({
      caseId,
      actorUserId: BigInt(authUserId),
      reason,
      ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'Bankscart-Ops',
    });

    return NextResponse.json({
      success: true,
      message: 'CA Certificate revoked successfully. Lender exposure cap immediately reverted to ₹10 Lakh uncertified limit.',
      case: serializeWithBigInt(revokedCase),
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        code: 'REVOCATION_FAILED',
        error: redactInternal(err.message) || 'Failed to revoke CA certificate.',
      },
      { status: 500 }
    );
  }
}
