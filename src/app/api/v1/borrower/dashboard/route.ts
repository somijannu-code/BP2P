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
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';
import { progressOf, requestProgress } from '@/lib/borrower/request-progress';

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
      // UX audit fix: read only columns that exist in the real schema (participants has no
      // full_name / kyc_status / phone / pan / aadhaar_last_four; those live in identity_records,
      // the KYC resolver and borrower_financial_profiles).
      `SELECT p.id, p.status, p.mobile_number AS phone,
              i.full_legal_name AS full_name, i.pan_masked AS pan, RIGHT(i.aadhaar_masked, 4) AS aadhaar_last_four,
              fp.net_monthly_income_paise AS monthly_income_paise, fp.employment_type, fp.employer_name
       FROM participants p
       LEFT JOIN identity_records i ON i.participant_id = p.id
       LEFT JOIN borrower_financial_profiles fp ON fp.participant_id = p.id
       WHERE p.id = $1
       LIMIT 1;`,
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

    // Phase 94: the request stops at "approved"; the listing, agreement and payout say where it really is.
    const recent = loanRequests.slice(0, 5);
    const progress = await requestProgress(db, ctx.borrowerId.toString(), recent.map((r) => String(r.id))).catch(() => null);
    const recentRequests = recent.map((r) => ({ ...r, progress: progress?.get(String(r.id)) ?? progressOf(r) }));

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
      // Closed, settled and written-off loans are not active; the next EMI is the earliest one still owed.
      const ENDED = ['COMPLETED', 'SETTLED', 'CANCELLED', 'WRITTEN_OFF'];
      const activeSchedules = servicingView.schedules.filter((s: any) => !ENDED.includes(String(s.status)));
      let nextInstallment: any = null;
      for (const sch of activeSchedules) {
        for (const inst of sch.installments || []) {
          if (!['SCHEDULED', 'DUE', 'PARTIALLY_PAID', 'OVERDUE'].includes(String(inst.status))) continue;
          if (!nextInstallment || String(inst.due_date) < String(nextInstallment.dueDate)) {
            nextInstallment = {
              agreementNumber: sch.agreementNumber,
              installmentNumber: inst.installment_number,
              dueDate: inst.due_date,
              amountPaise: inst.outstanding_total_paise,
              principalPaise: inst.outstanding_principal_paise,
              interestPaise: inst.outstanding_interest_paise,
              status: inst.status,
            };
          }
          break; // instalments are in order: the first owed one is this loan's next EMI
        }
      }
      servicingData = {
        activeLoansCount: activeSchedules.length,
        totalOutstandingPrincipal: servicingView.totalOutstandingPrincipalPaise.toString(),
        totalOutstandingInterest: servicingView.totalOutstandingInterestPaise.toString(),
        totalOutstanding: servicingView.totalOutstandingPaise.toString(),
        totalOverdue: servicingView.totalOverduePaise.toString(),
        maxDpd: servicingView.currentDpd,
        maxDpdBucket: servicingView.dpdBucket,
        nextInstallment,
        schedules: servicingView.schedules,
      };
    } catch {
      // If servicing tables are empty for new borrower, defaults hold
    }

    // 4. Fetch Pending Agreements
    const agRes = await db.query<any>(
      `SELECT a.id, a.agreement_number, a.status, a.borrower_accepted, NULL::date AS contractual_maturity_date, a.created_at,
              r.reference_number as loan_request_ref, r.requested_amount_paise, r.requested_tenure_months
       FROM p2p_loan_agreements a
       JOIN borrower_loan_requests r ON a.loan_request_id = r.id
       WHERE a.borrower_id = $1
       ORDER BY a.created_at DESC;`,
      [ctx.borrowerId.toString()]
    );
    const agreements = agRes.rows;
    // Agreements waiting for this borrower's acceptance (statuses per migration 044).
    const pendingAgreements = agreements.filter(
      (a) => (a.status === 'AGREEMENT_PENDING_ACCEPTANCE' || a.status === 'PARTIAL_ACCEPTANCE') && a.borrower_accepted !== true
    );

    // 5. Intelligent Contextual Next Action
    let recommendedAction: { type: string; title: string; description: string; href: string; badge: string; params?: Record<string, string | number> } = {
      type: 'APPLY_LOAN',
      title: 'Apply for a loan',
      description: 'Tell us how much you need. Lenders review your request and each decides for themselves.',
      href: '/borrower/apply',
      badge: 'Available',
    };

    if (ctx.kycStatus !== 'VERIFIED') {
      recommendedAction = {
        type: 'COMPLETE_KYC',
        title: 'Verify your identity',
        description: 'Confirm your PAN and Aadhaar so you can apply for a loan.',
        href: '/borrower/kyc',
        badge: 'Required',
      };
    } else if (pendingAgreements.length > 0) {
      recommendedAction = {
        type: 'REVIEW_AGREEMENT',
        title: `Review agreement ${pendingAgreements[0].agreement_number}`,
        params: { agreementNumber: String(pendingAgreements[0].agreement_number) },
        description: 'Your loan agreement is ready. Read it and sign to continue.',
        href: '/borrower/agreements',
        badge: 'Action Needed',
      };
    } else if (servicingData.nextInstallment) {
      recommendedAction = {
        type: 'PAY_REPAYMENT',
        title: `Next EMI due on ${formatIndiaDate(servicingData.nextInstallment.dueDate)}`,
        description: `EMI ${servicingData.nextInstallment.installmentNumber} of ${formatInrFromPaise(String(servicingData.nextInstallment.amountPaise))}`,
        // For the page to show this in the customer's language.
        params: {
          dueDate: String(servicingData.nextInstallment.dueDate),
          installmentNumber: Number(servicingData.nextInstallment.installmentNumber),
          amountPaise: String(servicingData.nextInstallment.amountPaise),
        },
        href: '/borrower/repayments',
        badge: 'Scheduled',
      };
    } else if (requestCounts.draft > 0) {
      const draftReq = loanRequests.find((r) => r.status === 'DRAFT');
      recommendedAction = {
        type: 'RESUME_DRAFT',
        title: `Finish application ${draftReq?.reference_number}`,
        params: { reference: String(draftReq?.reference_number ?? '') },
        description: 'You have a saved draft. Complete it and submit it for review.',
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
            fullName: profile.full_name || ctx.fullName,
            email: ctx.email,
            phone: profile.phone || '',
            kycStatus: ctx.kycStatus,
            profileCompletionPercent,
            employmentType: profile.employment_type || null,
            employerName: profile.employer_name || '',
            monthlyIncomePaise: profile.monthly_income_paise?.toString() || '0',
          },
          servicing: servicingData,
          applications: {
            counts: requestCounts,
            recent: recentRequests,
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
