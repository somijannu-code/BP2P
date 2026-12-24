// =============================================================================
// Bankscart Lender Commitment Confirmation API Route
// POST /api/v1/lender/commitments/[id]/confirm
// Phase 22: Model A Manual Marketplace & Affirmative Lender Consent
// Regulatory Baseline: RBI NBFC-P2P Master Directions 2025 (Paragraphs 26, 28, 34, 46)
// Scope Boundary: TOTAL FINANCIAL ISOLATION (Zero real loans, zero escrow movements)
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { LenderCommitmentService } from '@/lib/lender-commitment/service';
import { PostgresConnectionManager } from '@/db/client';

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
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to confirm commitment.' },
        { status: 401 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const commitmentId = BigInt(params.id);
    const body = await req.json().catch(() => ({}));

    const affirmativeBorrowerSelectionConsent = Boolean(
      body.affirmativeBorrowerSelectionConsent ?? body.affirmativeConsent
    );
    const statutoryRiskDisclosureAcknowledged = Boolean(
      body.statutoryRiskDisclosureAcknowledged ?? body.riskDisclosureAcknowledged
    );
    const singleBorrowerCapAcknowledged = Boolean(
      body.singleBorrowerCapAcknowledged ?? body.singleBorrowerCap
    );
    const aggregateExposureCapAcknowledged = Boolean(
      body.aggregateExposureCapAcknowledged ?? body.aggregateExposureCap
    );
    const idempotencyKey = body.idempotencyKey || req.headers.get('x-idempotency-key') || undefined;

    const db = await PostgresConnectionManager.getClient();
    const userRes = await db.query(
      `SELECT participant_id FROM auth_users WHERE id = $1;`,
      [authUserId]
    );
    // A commitment always belongs to a lender participant: never fall back to the login id.
    if (auth.role !== 'LENDER' || !userRes.rows[0]?.participant_id) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only a signed-in lender account can do this.' },
        { status: 403 }
      );
    }
    const lenderId = BigInt(userRes.rows[0].participant_id);

    const confirmedCommitment = await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId,
      lenderId,
      authUserId: BigInt(authUserId),
      affirmativeBorrowerSelectionConsent,
      statutoryRiskDisclosureAcknowledged,
      singleBorrowerCapAcknowledged,
      aggregateExposureCapAcknowledged,
      idempotencyKey,
    });

    return NextResponse.json({
      success: true,
      message: 'Sandbox commitment confirmed successfully with affirmative statutory consent.',
      data: serializeWithBigInt(confirmedCommitment),
      commitment: serializeWithBigInt(confirmedCommitment),
      financialIsolationNotice:
        'Sandbox commitment record created. No money has been transferred, reserved, deposited, or disbursed. This is not a production loan or real-money investment.',
    });
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    const isConsentError =
      err.message?.includes('Model A Mandate') ||
      err.message?.includes('Mandatory Risk Disclosure') ||
      err.message?.includes('Statutory Mandate') ||
      err.message?.includes('statutory consent');

    const isLimitError =
      err.message?.includes('cap breach') ||
      err.message?.includes('exceeds') ||
      err.message?.includes('capacity exceeded') ||
      err.message?.includes('no longer active');

    const isForbidden = err.message?.includes('Unauthorized');

    let status = 500;
    let code = 'CONFIRMATION_FAILED';

    if (isConsentError || isLimitError) {
      status = 400;
      code = isConsentError ? 'CONSENT_REQUIRED' : 'LIMIT_BREACH';
    } else if (isForbidden) {
      status = 403;
      code = 'FORBIDDEN';
    }

    return NextResponse.json(
      {
        success: false,
        code,
        error: redactInternal(err.message) || 'Failed to confirm investment commitment.',
      },
      { status }
    );
  }
}
