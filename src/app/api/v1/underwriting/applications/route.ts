// =============================================================================
// Bankscart Underwriting Applications API Route
// GET  /api/v1/underwriting/applications -> List applications (applicant or reviewer)
// POST /api/v1/underwriting/applications -> Submit application & trigger assessment
// Phase 19: Borrower Underwriting, Credit Assessment & Rule Engine Foundation
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
import { internalErrorMessage, redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { parsePositivePaise } from '@/lib/financial/parse-paise';
import { RBACGuard } from '@/lib/auth/rbac';
import { UnderwritingService } from '@/lib/underwriting/service';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to list applications.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const filterStatus = searchParams.get('status') as any;
    const filterUserId = searchParams.get('userId');

    // Privileged roles can view any or all applications; borrowers can view only their own
    let targetAuthUserId: number | undefined = authUserId;
    if (auth.isOperations || auth.role === 'ADMIN') {
      targetAuthUserId = filterUserId ? parseInt(filterUserId, 10) : undefined;
    }

    const applications = await UnderwritingService.listApplications({
      authUserId: targetAuthUserId,
      status: filterStatus || undefined,
    });

    return NextResponse.json({
      success: true,
      applications: serializeWithBigInt(applications),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err, 'Failed to list applications.') },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to submit application.' },
        { status: 401 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));

    if (!body.requestedAmountPaise) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'requestedAmountPaise is required.' },
        { status: 400 }
      );
    }

    if (!body.requestedTenureMonths) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'requestedTenureMonths is required.' },
        { status: 400 }
      );
    }

    if (!body.loanPurpose || typeof body.loanPurpose !== 'string' || body.loanPurpose.trim().length === 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'loanPurpose is required.' },
        { status: 400 }
      );
    }

    const requestedAmountPaise = parsePositivePaise(body.requestedAmountPaise);
    if (requestedAmountPaise === null) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'requestedAmountPaise must be a positive whole integer.' },
        { status: 400 }
      );
    }
    const requestedTenureMonths = parseInt(body.requestedTenureMonths, 10);

    const result = await UnderwritingService.createApplication({
      authUserId,
      requestedAmountPaise,
      requestedTenureMonths,
      loanPurpose: body.loanPurpose.trim(),
      policyVersionId: body.policyVersionId,
    });

    return NextResponse.json({
      success: true,
      message: 'Underwriting application submitted and assessed successfully.',
      application: serializeWithBigInt(result.application),
      assessment: serializeWithBigInt(result.assessment),
    });
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    const msg = err.message || 'Failed to submit application';
    const isClientError =
      msg.includes('Validation Error') ||
      msg.includes('Statutory Limit Breach') ||
      msg.includes('PROFILE_REQUIRED');
    return NextResponse.json(
      { success: false, code: isClientError ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR', error: redactInternal(msg) },
      { status: isClientError ? 400 : 500 }
    );
  }
}
