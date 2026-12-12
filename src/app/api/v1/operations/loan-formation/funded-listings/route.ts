// =============================================================================
// GET /api/v1/operations/loan-formation/funded-listings
// Phase 70: fully committed listings that do not yet have a loan-formation evaluation, so staff can
// start loan formation. Read-only; nothing moves money.
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth.isAuthenticated) {
      return NextResponse.json({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' }, { status: 401 });
    }
    if (!auth.isOperations && auth.role !== 'ADMIN' && !AdminRbacService.hasPermission(auth, 'VIEW_LOAN_OPERATIONS')) {
      return NextResponse.json({ success: false, code: 'FORBIDDEN', error: 'Operations role required.' }, { status: 403 });
    }
    const db = await PostgresConnectionManager.getClient();
    const res = await db.query(
      `SELECT ml.id, ml.loan_request_id, ml.anonymized_borrower_code, ml.target_principal_paise,
              ml.funded_principal_paise, ml.tenure_months, ml.interest_rate_bps, ml.updated_at,
              blr.reference_number
         FROM marketplace_listings ml
         LEFT JOIN borrower_loan_requests blr ON blr.id = ml.loan_request_id
        WHERE ml.status = 'FULLY_FUNDED'
          AND NOT EXISTS (
            SELECT 1 FROM loan_formation_readiness_evaluations e
             WHERE e.marketplace_listing_id = ml.id OR (ml.loan_request_id IS NOT NULL AND e.loan_request_id = ml.loan_request_id)
          )
        ORDER BY ml.updated_at DESC
        LIMIT 50;`
    );
    const listings = res.rows.map((r: any) => ({
      listingId: String(r.id),
      loanRequestId: r.loan_request_id ? String(r.loan_request_id) : null,
      referenceNumber: r.reference_number || null,
      anonymizedBorrowerCode: r.anonymized_borrower_code,
      targetPaise: String(r.target_principal_paise),
      fundedPaise: String(r.funded_principal_paise || 0),
      tenureMonths: Number(r.tenure_months),
      interestRateBps: Number(r.interest_rate_bps),
    }));
    return NextResponse.json({ success: true, listings });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'FETCH_ERROR', error: redactInternal(err.message) || 'Failed to list funded listings.' },
      { status: 500 }
    );
  }
}
