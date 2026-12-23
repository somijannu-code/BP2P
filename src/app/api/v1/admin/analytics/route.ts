// GET /api/v1/admin/analytics — platform analytics (participants, origination, marketplace, servicing,
// grievances) plus the Phase 79 loan-book report. Needs VIEW_REPORTS_ANALYTICS, the same permission as the menu item.
import { NextRequest, NextResponse } from 'next/server';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { staffAnalytics } from '@/lib/reporting/staff-analytics';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_REPORTS_ANALYTICS');

    const db = await PostgresConnectionManager.getClient();

    const borrowersResP = db.query(
      `SELECT COUNT(*)::int as count FROM participants WHERE participant_type = 'BORROWER';`
    );
    const lendersResP = db.query(
      `SELECT COUNT(*)::int as count FROM participants WHERE participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER');`
    );
    const applicationsResP = db.query(
      `SELECT COUNT(*)::int as count,
              COALESCE(AVG(requested_amount_paise), 0)::bigint as avg_amount_paise
       FROM loan_applications;`
    );
    const approvedResP = db.query(
      `SELECT COUNT(*)::int as count FROM loan_applications WHERE status IN ('APPROVED', 'LISTED', 'FUNDED', 'DISBURSED');`
    );
    const listingsResP = db.query(
      `SELECT 
         COUNT(*) FILTER (WHERE status = 'ACTIVE')::int as active_listings,
         COUNT(*)::int as total_listings,
         COALESCE(SUM(funded_principal_paise), 0)::bigint as total_funded_paise,
         COALESCE(SUM(target_principal_paise), 0)::bigint as total_target_paise,
         COALESCE(
           AVG(EXTRACT(EPOCH FROM (fully_funded_at - published_at))) 
           FILTER (WHERE fully_funded_at IS NOT NULL AND published_at IS NOT NULL), 
           0
         )::int as avg_duration_sec
       FROM marketplace_listings;`
    );
    const servicingResP = db.query(
      `SELECT 
         COALESCE(SUM(current_principal_outstanding_paise), 0)::bigint as outstanding_paise,
         COUNT(*) FILTER (WHERE dpd_bucket = 'CURRENT' OR current_dpd = 0)::int as current_count,
         COUNT(*) FILTER (WHERE dpd_bucket = 'SMA_0' OR (current_dpd >= 1 AND current_dpd <= 30))::int as sma0_count,
         COUNT(*) FILTER (WHERE dpd_bucket = 'SMA_1' OR (current_dpd >= 31 AND current_dpd <= 60))::int as sma1_count,
         COUNT(*) FILTER (WHERE dpd_bucket = 'SMA_2' OR (current_dpd >= 61 AND current_dpd <= 90))::int as sma2_count,
         COUNT(*) FILTER (WHERE dpd_bucket = 'NPA_PROXY' OR current_dpd > 90)::int as npa_count,
         COUNT(*) FILTER (WHERE status = 'CLOSED')::int as closed_count
       FROM loan_servicing_accounts;`
    );
    const closedRecordsResP = db.query(
      `SELECT COUNT(*)::int as count FROM loan_closure_records;`
    );
    const repaymentsResP = db.query(
      `SELECT 
         COUNT(*) FILTER (WHERE status = 'PAID')::int as paid_count,
         COUNT(*) FILTER (WHERE status = 'OVERDUE')::int as overdue_count,
         COUNT(*) FILTER (WHERE status = 'PENDING')::int as pending_count,
         COUNT(*)::int as total_installments
       FROM repayment_schedules;`
    );
    const grievancesResP = db.query(
      `SELECT status, COUNT(*)::int as count 
       FROM grievance_tickets 
       GROUP BY status;`
    );

    // Phase 85: the counts above are independent; they run at the same time (the database is far from the app
    // server, so nine sequential round trips plus the loan-book report made this screen take 5–7 s).
    const [borrowersRes, lendersRes, applicationsRes, approvedRes, listingsRes, servicingRes, closedRecordsRes, repaymentsRes, grievancesRes, report] = await Promise.all([
      borrowersResP, lendersResP, applicationsResP, approvedResP, listingsResP, servicingResP, closedRecordsResP, repaymentsResP, grievancesResP,
      staffAnalytics(db),
    ]);

    // 5 & 6 & 8: Marketplace listings, funding conversion & duration
    const listingData = listingsRes.rows[0] || {};
    const totalTarget = Number(listingData.total_target_paise || 0);
    const totalFunded = Number(listingData.total_funded_paise || 0);
    const fundingConversionRatio = totalTarget > 0 ? (totalFunded / totalTarget) * 100 : 0;

    // 9 & 11: Active loan principal outstanding & delinquency distribution
    const servicingData = servicingRes.rows[0] || {};

    // 12: Closed loans count
    const totalClosedLoans = Math.max(
      Number(servicingData.closed_count || 0),
      Number(closedRecordsRes.rows[0]?.count || 0)
    );

    // 10: Repayment performance
    const repaymentData = repaymentsRes.rows[0] || {};
    const totalInstallmentsDue = Number(repaymentData.paid_count || 0) + Number(repaymentData.overdue_count || 0);
    const onTimeRatePercent = totalInstallmentsDue > 0 
      ? Math.round((Number(repaymentData.paid_count || 0) / totalInstallmentsDue) * 100) 
      : 100;

    // 13: Grievance tickets status breakdown
    const grievancesBreakdown: Record<string, number> = {
      OPEN: 0,
      INVESTIGATING: 0,
      RESOLVED: 0,
      ESCALATED: 0,
    };
    for (const row of grievancesRes.rows) {
      grievancesBreakdown[row.status] = Number(row.count);
    }

    // Phase 79: loan-book figures (same snapshot as the public performance page) for the Reports screen (loaded above).

    return NextResponse.json({
      success: true,
      report,
      timestamp: new Date().toISOString(),
      analytics: {
        participants: {
          totalBorrowers: Number(borrowersRes.rows[0]?.count || 0),
          totalLenders: Number(lendersRes.rows[0]?.count || 0),
        },
        origination: {
          totalApplications: Number(applicationsRes.rows[0]?.count || 0),
          approvedForListing: Number(approvedRes.rows[0]?.count || 0),
          averageRequestedAmountPaise: Number(applicationsRes.rows[0]?.avg_amount_paise || 0),
        },
        marketplace: {
          activeListings: Number(listingData.active_listings || 0),
          totalListings: Number(listingData.total_listings || 0),
          totalFundedPaise: totalFunded,
          totalTargetPaise: totalTarget,
          fundingConversionRatioPercent: Number(fundingConversionRatio.toFixed(1)),
          averageFundingDurationSeconds: Number(listingData.avg_duration_sec || 0),
        },
        servicing: {
          activePrincipalOutstandingPaise: Number(servicingData.outstanding_paise || 0),
          closedLoansCount: totalClosedLoans,
          repaymentPerformance: {
            paidCount: Number(repaymentData.paid_count || 0),
            overdueCount: Number(repaymentData.overdue_count || 0),
            pendingCount: Number(repaymentData.pending_count || 0),
            onTimeRatePercent,
          },
          delinquencyDistribution: {
            current: Number(servicingData.current_count || 0),
            sma0: Number(servicingData.sma0_count || 0),
            sma1: Number(servicingData.sma1_count || 0),
            sma2: Number(servicingData.sma2_count || 0),
            npaProxy: Number(servicingData.npa_count || 0),
          },
        },
        grievances: {
          breakdown: grievancesBreakdown,
          total: Object.values(grievancesBreakdown).reduce((a, b) => a + b, 0),
        },
      },
    });
  } catch (error: any) {
    // Authorisation errors keep their 401/403; anything else is a redacted 500.
    return AdminRbacService.handleError(error);
  }
}
