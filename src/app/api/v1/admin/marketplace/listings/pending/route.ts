// =============================================================================
// Bankscart Admin Marketplace Pending Review Queue API Route
// GET /api/v1/admin/marketplace/listings/pending
// Lists all listings awaiting Maker/Checker review
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { MarketplaceService } from '@/lib/marketplace/service';
import { PostgresConnectionManager } from '@/db/client';
import { IdentityDisclosureConsentService } from '@/lib/consent/identity-disclosure-consent';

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

    if (!auth.isAuthenticated) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only Operations and Admin roles may access the pending listings queue.' },
        { status: 403 }
      );
    }

    const pending = await MarketplaceService.getPendingReviewListings();

    // Approved loan requests that have no listing yet, with the borrower's identity-disclosure
    // consent status (a listing cannot be created without it).
    const db = await PostgresConnectionManager.getClient();
    const readyRes = await db.query(
      `SELECT lr.id, lr.reference_number, lr.requested_amount_paise, lr.requested_tenure_months, lr.loan_purpose,
              lr.updated_at, COALESCE(lr.borrower_id, u.participant_id) AS borrower_participant_id
       FROM borrower_loan_requests lr
       LEFT JOIN auth_users u ON u.id = lr.auth_user_id
       LEFT JOIN marketplace_listings m ON m.loan_request_id = lr.id
       WHERE lr.status = 'APPROVED_FOR_NEXT_STAGE' AND m.id IS NULL
       ORDER BY lr.updated_at DESC
       LIMIT 50;`
    );
    const readyToList = await Promise.all(
      readyRes.rows.map(async (r: any) => {
        const consent = r.borrower_participant_id
          ? await IdentityDisclosureConsentService.status(String(r.borrower_participant_id)).catch(() => null)
          : null;
        return {
          loanRequestId: String(r.id),
          reference: r.reference_number,
          amountPaise: String(r.requested_amount_paise),
          tenureMonths: Number(r.requested_tenure_months),
          purpose: r.loan_purpose,
          approvedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
          disclosureConsentGiven: consent?.status === 'GRANTED' && consent.textMatchesRecord === true,
        };
      })
    );

    return NextResponse.json({
      success: true,
      count: pending.length,
      listings: serializeWithBigInt(pending),
      readyToList,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: redactInternal(err.message) || 'Failed to fetch pending listings' },
      { status: 500 }
    );
  }
}
