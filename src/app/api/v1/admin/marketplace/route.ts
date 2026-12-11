import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);

    const db = await PostgresConnectionManager.getClient();

    // 1. Loans approved for listing (not yet published)
    const approvedLoansQuery = `
      SELECT 
        l.id,
        l.application_id,
        l.borrower_id,
        l.principal_amount_paise,
        l.interest_rate_bps,
        l.tenure_months,
        l.status,
        l.created_at,
        la.loan_purpose,
        ue.assigned_risk_grade AS risk_grade,
        ue.total_credit_score AS score,
        bp.employment_type
      FROM loans l
      JOIN loan_applications la ON l.application_id = la.id
      LEFT JOIN underwriting_evaluations ue ON la.id = ue.application_id
      LEFT JOIN borrower_profiles bp ON l.borrower_id = bp.participant_id
      LEFT JOIN marketplace_listings ml ON l.id = ml.loan_id
      WHERE l.status = 'APPROVED_FOR_LISTING' AND ml.id IS NULL
      ORDER BY l.created_at DESC
      LIMIT 50;
    `;
    const approvedRes = await db.query(approvedLoansQuery);
    const approvedLoans = approvedRes.rows.map((r: any) => ({
      loanId: r.id.toString(),
      applicationId: r.application_id.toString(),
      borrowerId: r.borrower_id.toString(),
      principalPaise: r.principal_amount_paise.toString(),
      principalAmount: Number(r.principal_amount_paise) / 100,
      interestRateBps: r.interest_rate_bps,
      interestRatePercent: r.interest_rate_bps / 100,
      tenureMonths: r.tenure_months,
      status: r.status,
      purpose: r.loan_purpose,
      riskGrade: r.risk_grade || null, // F65-28: never default a grade
      score: r.score,
      employmentType: r.employment_type,
      createdAt: r.created_at,
    }));

    // 2. Existing marketplace listings
    const listingsQuery = `
      SELECT 
        ml.id,
        ml.loan_id,
        ml.application_id,
        ml.anonymized_borrower_code,
        ml.risk_grade,
        ml.interest_rate_bps,
        ml.tenure_months,
        ml.target_principal_paise,
        ml.funded_principal_paise,
        ml.remaining_principal_paise,
        ml.status,
        ml.published_at,
        ml.expires_at,
        la.loan_purpose
      FROM marketplace_listings ml
      JOIN loan_applications la ON ml.application_id = la.id
      ORDER BY ml.published_at DESC
      LIMIT 100;
    `;
    const listingsRes = await db.query(listingsQuery);
    const listings = listingsRes.rows.map((r: any) => ({
      id: r.id.toString(),
      loanId: r.loan_id.toString(),
      applicationId: r.application_id.toString(),
      anonymizedBorrowerId: r.anonymized_borrower_code,
      riskGrade: r.risk_grade,
      interestRatePercent: r.interest_rate_bps / 100,
      tenureMonths: r.tenure_months,
      targetPrincipalAmount: Number(r.target_principal_paise) / 100,
      fundedPrincipalAmount: Number(r.funded_principal_paise) / 100,
      remainingPrincipalAmount: Number(r.remaining_principal_paise) / 100,
      status: r.status,
      purpose: r.loan_purpose,
      publishedAt: r.published_at,
      expiresAt: r.expires_at,
    }));

    return NextResponse.json({
      success: true,
      approvedLoans,
      listings,
    });
  } catch (err: any) {
    if (err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') || err.message?.includes('Unauthorized')) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message), approvedLoans: [], listings: [] }, { status: 500 });
  }
}
