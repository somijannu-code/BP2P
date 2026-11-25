// =============================================================================
// Bankscart Unified Borrower Dashboard API Route
// GET /api/v1/borrower/dashboard
// Phase 19: Borrower Portal Modernization
// Aggregates real PostgreSQL data: Profile, KYC, Loan Requests, Agreements & Servicing
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { BorrowerAuthHelper } from '@/lib/borrower/borrower-auth';
import { DashboardService } from '@/lib/servicing/dashboard-service';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);
    const db = await PostgresConnectionManager.getClient();

    // 1. Fetch Borrower Profile & KYC Details
    const profileRes = await db.query<any>(
      `SELECT p.id, p.full_name, p.kyc_status, p.status, p.phone, p.pan, p.aadhaar_last_four,
              fp.monthly_income_paise, fp.employment_type, fp.employer_name, fp.city_tier,
              fp.total_projected_p2p_exposure_paise, fp.p2p_cross_platform_verified
       FROM participants p
       LEFT JOIN borrower_financial_profiles fp ON fp.participant_id = p.id
       WHERE p.id = $1;`,
      [ctx.borrowerId.toString()]
    );
    const profile = profileRes.rows[0] || {};

    // Calculate profile completion percentage
    let completedFields = 0;
    const requiredFields = [
      profile.full_name,
      profile.phone,
      profile.pan,
      profile.aadhaar_last_four,
      profile.monthly_income_paise,
      profile.employment_type,
      profile.employer_name,
    ];
    for (const f of requiredFields) {
      if (f !== undefined && f !== null && f !== '') completedFields++;
    }
    const profileCompletionPercent = Math.round((completedFields / requiredFields.length) * 100);

    // 2. Fetch Borrower Loan Requests Summary
    const loanReqRes = await db.query<any>(
      `SELECT id, reference_number, requested_amount_paise, requested_tenure_months,
              loan_purpose, status, created_at, updated_at
       FROM borrower_loan_requests
       WHERE borrower_id = $1
       ORDER BY created_at DESC;`,
      [ctx.borrowerId.toString()]
    );
    const loanRequests = loanReqRes.rows;

    const requestCounts = {
      total: loanRequests.length,
      draft: loanRequests.filter((r) => r.status === 'DRAFT').length,
      submitted: loanRequests.filter((r) => r.status === 'SUBMITTED').length,
      underwriting: loanRequests.filter((r) => r.status === 'UNDERWRITING_REVIEW').length,
      approved: loanRequests.filter((r) => r.status === 'APPROVED_FOR_NEXT_STAGE').length,
      rejected: loanRequests.filter((r) => r.status === 'REJECTED').length,
      activeFunding: loanRequests.filter((r) => r.status === 'APPROVED_FOR_NEXT_STAGE').length,
    };

    // 3. Fetch Servicing & Repayment Overview
    let servicingData: any = {
      activeLoansCount: 0,
      totalOutstandingPrincipal: '0',
      totalOutstandingInterest: '0',
      totalOutstanding: '0',
      totalOverdue: '0',
      maxDpd: 0,
      maxDpdBucket: 'NOT_DUE',
      nextInstallment: null,
      schedules: [],
    };

    try {
      const servicingView = await DashboardService.getBorrowerDashboard(ctx.borrowerId, db);
      servicingData = {
        activeLoansCount: servicingView.schedules.length,
        totalOutstandingPrincipal: servicingView.totalOutstandingPrincipalPaise.toString(),
        totalOutstandingInterest: servicingView.totalOutstandingInterestPaise.toString(),
        totalOutstanding: servicingView.totalOutstandingPaise.toString(),
        totalOverdue: servicingView.totalOverduePaise.toString(),
        maxDpd: servicingView.currentDpd,
        maxDpdBucket: servicingView.dpdBucket,
        nextInstallment: servicingView.nextInstallment || null,
        schedules: servicingView.schedules,
      };
    } catch {
      // If servicing tables are empty for new borrower, defaults hold
    }

    // 4. Fetch Pending Agreements
    const agRes = await db.query<any>(
      `SELECT a.id, a.agreement_number, a.status, a.contractual_maturity_date, a.created_at,
              r.reference_number as loan_request_ref, r.requested_amount_paise, r.requested_tenure_months
       FROM p2p_loan_agreements a
       JOIN borrower_loan_requests r ON a.loan_request_id = r.id
       WHERE a.borrower_id = $1
       ORDER BY a.created_at DESC;`,
      [ctx.borrowerId.toString()]
    );
    const agreements = agRes.rows;
    const pendingAgreements = agreements.filter((a) => a.status === 'PUBLISHED' || a.status === 'DRAFT');

    // 5. Intelligent Contextual Next Action
    let recommendedAction = {
      type: 'APPLY_LOAN',
      title: 'Apply for a Personal Loan',
      description: 'Explore instant institutional credit matching with zero hidden charges under RBI guidelines.',
      href: '/borrower/apply',
      badge: 'Available',
    };

    if (profile.kyc_status === 'NOT_STARTED' || profile.kyc_status === 'PENDING') {
      recommendedAction = {
        type: 'COMPLETE_KYC',
        title: 'Complete Identity Verification (KYC)',
        description: 'Verify your PAN and CKYC credentials to unlock borrowing eligibility.',
        href: '/borrower/kyc',
        badge: 'Required',
      };
    } else if (pendingAgreements.length > 0) {
      recommendedAction = {
        type: 'REVIEW_AGREEMENT',
        title: `Review Agreement #${pendingAgreements[0].agreement_number}`,
        description: 'Your loan agreement is ready for affirmative review and digital signature.',
        href: '/borrower/agreements',
        badge: 'Action Needed',
      };
    } else if (servicingData.nextInstallment) {
      recommendedAction = {
        type: 'PAY_REPAYMENT',
        title: `Upcoming EMI: Due on ${servicingData.nextInstallment.due_date}`,
        description: `Installment #${servicingData.nextInstallment.installment_number} of ₹${(Number(servicingData.nextInstallment.total_installment_paise) / 100).toLocaleString('en-IN')}`,
        href: '/borrower/repayments',
        badge: 'Scheduled',
      };
    } else if (requestCounts.draft > 0) {
      const draftReq = loanRequests.find((r) => r.status === 'DRAFT');
      recommendedAction = {
        type: 'RESUME_DRAFT',
        title: `Resume Application #${draftReq?.reference_number}`,
        description: 'Complete your pending loan application wizard and submit for underwriting review.',
        href: `/borrower/apply?resumeId=${draftReq?.id}`,
        badge: 'Draft',
      };
    }

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        data: {
          borrower: {
            id: ctx.borrowerId.toString(),
            fullName: ctx.fullName,
            email: ctx.email,
            phone: profile.phone || '9876543210',
            kycStatus: ctx.kycStatus,
            profileCompletionPercent,
            employmentType: profile.employment_type || 'SALARIED',
            employerName: profile.employer_name || '',
            monthlyIncomePaise: profile.monthly_income_paise?.toString() || '0',
          },
          servicing: servicingData,
          applications: {
            counts: requestCounts,
            recent: loanRequests.slice(0, 5),
          },
          agreements: {
            total: agreements.length,
            pending: pendingAgreements.length,
            recent: agreements.slice(0, 5),
          },
          recommendedAction,
        },
      })
    );
  } catch (err: any) {
    return BorrowerAuthHelper.handleError(err);
  }
}
