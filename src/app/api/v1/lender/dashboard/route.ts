// =============================================================================
// Bankscart Consolidated Lender Dashboard API Route
// GET /api/v1/lender/dashboard -> Fetch unified metrics, commitments, servicing & caps
// Phase 20: Lender Portal Modernization
// Model A: Individual lender attribution & borrower privacy preserved
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { PostgresConnectionManager } from '@/db/client';
import { LenderExposureService } from '@/lib/lender-commitment/exposure-service';
import { STATUTORY_LIMITS } from '@/lib/lender-commitment/types';
import { listLenderLoans, todayIndia } from '@/lib/lender/portfolio-service';
import { computeXirrPct, computeMonthlyCashFlows, type DatedCashFlow, type RepaymentCashRow } from '@/lib/lender/returns-helper';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const db = await PostgresConnectionManager.getClient();

    // 1. Fetch Lender Profile & Exposure
    const profRes = await db.query<any>(
      `SELECT lp.declared_outside_p2p_exposure_paise, lp.active_platform_investments_paise,
              lp.unallocated_escrow_float_paise, lp.has_valid_ca_net_worth_cert,
              p.participant_type, p.status as participant_status,
              i.full_legal_name, i.pan_masked
       FROM participants p
       LEFT JOIN lender_profiles lp ON lp.participant_id = p.id
       LEFT JOIN identity_records i ON i.participant_id = p.id
       WHERE p.id = $1;`,
      [ctx.lenderId.toString()]
    );

    const prof = profRes.rows[0] || {};
    const hasCaNetWorthCert = Boolean(prof.has_valid_ca_net_worth_cert);

    // 2. Query Complete Commitment Totals (never truncated by LIMIT) & Top 10 Recent Commitments
    const comTotalsRes = await db.query<any>(
      `SELECT status, COALESCE(SUM(commitment_amount_paise), 0) as total_paise, COUNT(*)::int as cnt
       FROM lender_commitments
       WHERE lender_id = $1
       GROUP BY status;`,
      [ctx.lenderId.toString()]
    );

    let draftCommitmentsPaise = 0n;
    let pendingCommitmentsPaise = 0n;
    let confirmedCommitmentsPaise = 0n;
    let pendingConfirmationsCount = 0;

    for (const row of comTotalsRes.rows) {
      const amt = BigInt(row.total_paise || 0);
      const cnt = Number(row.cnt || 0);
      if (row.status === 'DRAFT') {
        draftCommitmentsPaise += amt;
        pendingConfirmationsCount += cnt;
      } else if (row.status === 'PENDING_CONFIRMATION') {
        pendingCommitmentsPaise += amt;
        pendingConfirmationsCount += cnt;
      } else if (row.status === 'COMMITTED') {
        confirmedCommitmentsPaise += amt;
      }
    }

    const requestedCommitmentsPaise = draftCommitmentsPaise + pendingCommitmentsPaise + confirmedCommitmentsPaise;
    const totalCommittedPaise = confirmedCommitmentsPaise;

    const comRes = await db.query<any>(
      `SELECT c.id, c.commitment_uuid as reference_number, c.marketplace_listing_id,
              c.commitment_amount_paise, c.status, c.created_at,
              c.commitment_amount_paise as allocated_amount_paise,
              m.risk_grade as borrower_risk_grade, m.purpose_category as loan_purpose,
              m.anonymized_borrower_code as borrower_code,
              m.interest_rate_bps as annual_interest_rate_bps,
              m.tenure_months as loan_tenure_months
       FROM lender_commitments c
       LEFT JOIN marketplace_listings m ON c.marketplace_listing_id = m.id
       WHERE c.lender_id = $1
       ORDER BY c.created_at DESC
       LIMIT 10;`,
      [ctx.lenderId.toString()]
    );

    // 3. Query Loan Participations & Distinguish Disbursed vs Draft, Scheduled vs Simulated Received
    const partsRes = await db.query<any>(
      `SELECT lp.id, lp.agreement_id, lp.committed_amount_paise, lp.share_bps,
              lp.monthly_emi_share_paise, lp.created_at,
              a.agreement_number, a.status as agreement_status, a.principal_amount_paise,
              a.interest_rate_bps, a.tenure_months, a.borrower_id,
              sc.current_dpd, COALESCE(sc.dpd_bucket, 'NOT_DUE') as dpd_bucket
       FROM p2p_loan_agreement_lender_participations lp
       JOIN p2p_loan_agreements a ON lp.agreement_id = a.id
       LEFT JOIN p2p_servicing_cases sc ON sc.agreement_id = a.id
       WHERE lp.lender_id = $1
         AND a.status NOT IN ('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED')
       ORDER BY lp.created_at DESC;`,
      [ctx.lenderId.toString()]
    );

    let totalDisbursedPrincipalPaise = 0n; // Escrow disbursement is NOT_INTEGRATED in pre-registration sandbox
    let readyParticipationsPrincipalPaise = 0n;
    let totalPrincipalRecoveredPaise = 0n;
    let totalInterestEarnedPaise = 0n;
    let totalInterestScheduledPaise = 0n;
    let totalOutstandingPrincipalPaise = 0n;
    let upcomingRepaymentsPaise = 0n;
    let overdueRepaymentsPaise = 0n;
    let simulatedRepaymentEventsCount = 0;

    const recentInvestments = [];
    for (const pRow of partsRes.rows) {
      const committed = BigInt(pRow.committed_amount_paise);
      const loanPrincipal = BigInt(pRow.principal_amount_paise || 0);
      const isFormedParticipation = ['ALL_PARTIES_ACCEPTED', 'PRE_DISBURSEMENT_READY'].includes(pRow.agreement_status);
      if (isFormedParticipation) {
        readyParticipationsPrincipalPaise += committed;
      }

      const schedIntRes = await db.query<any>(
        `SELECT COALESCE(SUM(scheduled_interest_paise), 0) as total_sched_interest
         FROM p2p_repayment_installments
         WHERE agreement_id = $1;`,
        [pRow.agreement_id.toString()]
      );
      const agreementSchedInt = BigInt(schedIntRes.rows[0]?.total_sched_interest || 0);
      const lenderScheduledInterest =
        loanPrincipal > 0n
          ? (agreementSchedInt * committed) / loanPrincipal
          : (agreementSchedInt * BigInt(pRow.share_bps || 0)) / 10000n;
      if (isFormedParticipation) {
        totalInterestScheduledPaise += lenderScheduledInterest;
      }

      const attrRes = await db.query<any>(
        `SELECT COALESCE(SUM(principal_share_paise), 0) as recovered_prin,
                COALESCE(SUM(interest_share_paise), 0) as earned_int,
                COUNT(*)::int as evt_count
         FROM p2p_lender_repayment_attributions
         WHERE agreement_id = $1 AND lender_id = $2 AND attribution_status = 'ATTRIBUTED';`,
        [pRow.agreement_id.toString(), ctx.lenderId.toString()]
      );

      const recoveredPrin = BigInt(attrRes.rows[0]?.recovered_prin || 0);
      const earnedInt = BigInt(attrRes.rows[0]?.earned_int || 0);
      simulatedRepaymentEventsCount += Number(attrRes.rows[0]?.evt_count || 0);

      const outstanding = isFormedParticipation
        ? (committed > recoveredPrin ? committed - recoveredPrin : 0n)
        : 0n;

      totalPrincipalRecoveredPaise += recoveredPrin;
      totalInterestEarnedPaise += earnedInt;
      totalOutstandingPrincipalPaise += outstanding;

      if (isFormedParticipation) {
        if (['SMA_0', 'SMA_1', 'SMA_2', 'DUE_TODAY', 'OVERDUE_1_7_DAYS', 'OVERDUE_8_30_DAYS', 'OVERDUE_31_60_DAYS', 'OVERDUE_61_90_DAYS', 'NPA_PROXY', 'OVERDUE_90_PLUS_DAYS'].includes(pRow.dpd_bucket)) {
          overdueRepaymentsPaise += BigInt(pRow.monthly_emi_share_paise || 0);
        } else {
          upcomingRepaymentsPaise += BigInt(pRow.monthly_emi_share_paise || 0);
        }
      }

      recentInvestments.push({
        id: pRow.id.toString(),
        agreementId: pRow.agreement_id.toString(),
        agreementNumber: pRow.agreement_number,
        borrowerCode: `Borrower #B-${pRow.borrower_id.toString().slice(-4).padStart(4, '0')}`,
        committedAmountPaise: committed.toString(),
        disbursedAmountPaise: '0',
        shareBps: pRow.share_bps,
        interestRateBps: pRow.interest_rate_bps,
        tenureMonths: pRow.tenure_months,
        monthlyEmiSharePaise: pRow.monthly_emi_share_paise.toString(),
        principalRecoveredPaise: recoveredPrin.toString(),
        interestScheduledPaise: lenderScheduledInterest.toString(),
        interestEarnedPaise: earnedInt.toString(),
        outstandingPrincipalPaise: outstanding.toString(),
        agreementStatus: pRow.agreement_status,
        currentDpd: pRow.current_dpd || 0,
        dpdBucket: pRow.dpd_bucket,
      });
    }

    // 3b. Holdings come from the lender's loan book (Phase 78): the same source as /api/v1/lender/portfolio,
    //     so paid-out (DISBURSED) loans count as active and closed or written-off loans drop out.
    const book = await listLenderLoans(db, ctx.lenderId);
    const activeAgreementIds = new Set(book.active.map((l: any) => String(l.agreementId)));
    const allBookLoans = [...book.active, ...book.closed];
    const bookDisbursedPaise = allBookLoans.reduce((t: bigint, l: any) => t + BigInt(l.principalLentPaise || 0), 0n);
    totalDisbursedPrincipalPaise = bookDisbursedPaise;
    totalOutstandingPrincipalPaise = BigInt(book.totals.outstandingPrincipalPaise || 0);
    totalPrincipalRecoveredPaise = BigInt(book.totals.principalReceivedPaise || 0);
    totalInterestEarnedPaise = BigInt(book.totals.interestReceivedPaise || 0);
    // Interest still to come on active loans: the lender's share of scheduled interest less interest already received.
    totalInterestScheduledPaise = 0n;
    upcomingRepaymentsPaise = 0n;
    overdueRepaymentsPaise = 0n;
    const bookByAgreement = new Map(book.active.map((l: any) => [String(l.agreementId), l]));
    const activeInvestmentsView: any[] = [];
    for (const inv of recentInvestments) {
      const loan: any = bookByAgreement.get(String(inv.agreementId));
      const notPaidOutYet = ['ALL_PARTIES_ACCEPTED', 'PRE_DISBURSEMENT_READY'].includes(inv.agreementStatus);
      if (loan) {
        const remaining = BigInt(inv.interestScheduledPaise) - BigInt(loan.interestReceivedPaise || 0);
        totalInterestScheduledPaise += remaining > 0n ? remaining : 0n;
        if (Number(loan.dpd) > 0) overdueRepaymentsPaise += BigInt(inv.monthlyEmiSharePaise || 0);
        else upcomingRepaymentsPaise += BigInt(inv.monthlyEmiSharePaise || 0);
        activeInvestmentsView.push({
          ...inv,
          borrowerCode: loan.borrowerCode || inv.borrowerCode,
          disbursedAmountPaise: loan.principalLentPaise,
          principalRecoveredPaise: loan.principalReceivedPaise,
          interestEarnedPaise: loan.interestReceivedPaise,
          outstandingPrincipalPaise: loan.outstandingPrincipalPaise,
          currentDpd: loan.dpd,
        });
      } else if (notPaidOutYet && !activeAgreementIds.has(String(inv.agreementId))) {
        totalInterestScheduledPaise += BigInt(inv.interestScheduledPaise);
        upcomingRepaymentsPaise += BigInt(inv.monthlyEmiSharePaise || 0);
      }
    }

    // 4. Pending Loan Agreements requiring execution
    const pendingAgrRes = await db.query<any>(
      `SELECT COUNT(*)::int as pending_count
       FROM p2p_loan_agreement_lender_participations lp
       JOIN p2p_loan_agreements a ON lp.agreement_id = a.id
       LEFT JOIN p2p_loan_agreement_acceptances acc 
              ON acc.agreement_id = a.id AND acc.participant_id = lp.lender_id
       WHERE lp.lender_id = $1 AND acc.id IS NULL AND a.status IN ('AGREEMENT_DRAFT', 'AGREEMENT_PENDING_ACCEPTANCE');`,
      [ctx.lenderId.toString()]
    );
    const pendingAgreementSignaturesCount = pendingAgrRes.rows[0]?.pending_count || 0;

    // 5. Active Marketplace Stats (never fabricate default rate when 0 active listings)
    const mktRes = await db.query<any>(
      `SELECT COUNT(*)::int as total_available,
              COALESCE(AVG(interest_rate_bps), 0)::int as avg_rate_bps
       FROM marketplace_listings
       WHERE status = 'ACTIVE' AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP);`
    );
    const marketplaceSummary = {
      totalOpportunitiesAvailable: mktRes.rows[0]?.total_available || 0,
      averageInterestRateBps: mktRes.rows[0]?.avg_rate_bps || 0,
    };

    // 6. Canonical Statutory Cap & Headroom Calculations (via LenderExposureService — Phase 22.1 Fail-Safe)
    const exposure = await LenderExposureService.calculateLenderExposure(
      ctx.lenderId,
      BigInt(ctx.authUserId),
      0n,
      undefined,
      db
    );
    const verifiedCaCert = exposure.hasValidCaNetWorthCert;
    const totalUtilizedPaise = exposure.totalCurrentP2pExposurePaise;
    const statutoryCapPaise = exposure.applicableCapPaise; // ₹10,00,000 uncertified; ₹50,00,000 Maker-Checker verified CA cert
    const remainingHeadroomPaise = exposure.remainingExposureHeadroomPaise;
    const utilizationPercentage =
      statutoryCapPaise > 0n
        ? Number((totalUtilizedPaise * 10000n) / statutoryCapPaise) / 100
        : 0;

    // 7. Actual dated cash flows -> trailing 6-month receipts & XIRR (never fabricated)
    const asOfDate = todayIndia();
    let returnsSummary = {
      annualisedReturnPct: null as number | null,
      method: 'XIRR_ACTUAL_CASH_FLOWS' as const,
      minDaysRequired: 30,
      assured: false as const,
      receivedThisMonthPaise: '0',
      receivedThisMonthPrincipalPaise: '0',
      receivedThisMonthInterestPaise: '0',
      monthlyCashFlows: computeMonthlyCashFlows([], asOfDate, 6).buckets,
    };
    try {
      const cashFlows: DatedCashFlow[] = [];
      for (const loan of allBookLoans) {
        const dDate = loan.disbursedOn ? String(loan.disbursedOn) : '';
        const amt = BigInt(loan.principalLentPaise || 0);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dDate) && amt > 0n) {
          cashFlows.push({ date: dDate, amountPaise: -amt });
        }
      }
      const attrFlowsRes = await db.query<any>(
        `SELECT created_at, principal_share_paise, interest_share_paise
         FROM p2p_lender_repayment_attributions
         WHERE lender_id = $1 AND attribution_status = 'ATTRIBUTED'
         ORDER BY created_at ASC;`,
        [ctx.lenderId.toString()]
      );
      const repaymentRows: RepaymentCashRow[] = [];
      for (const r of attrFlowsRes.rows) {
        const dt = indiaDate(r.created_at);
        if (!dt) continue;
        const p = BigInt(r.principal_share_paise || 0);
        const i = BigInt(r.interest_share_paise || 0);
        repaymentRows.push({ date: dt, principalPaise: p, interestPaise: i });
        if (p + i > 0n) cashFlows.push({ date: dt, amountPaise: p + i });
      }
      // Include settled cooling-off refunds (not stored in p2p_lender_repayment_attributions).
      // Write-off recoveries already reference attribution_id, so they are included above with no double counting.
      const coolOffFlowsRes = await db
        .query<any>(
          `SELECT paid_on, principal_paise, cost_paise
           FROM p2p_cooling_off_lender_payouts
           WHERE lender_id = $1 AND status = 'PAID' AND paid_on IS NOT NULL;`,
          [ctx.lenderId.toString()]
        )
        .catch(() => ({ rows: [] as any[] }));
      for (const r of coolOffFlowsRes.rows) {
        const dt = indiaDate(r.paid_on);
        if (!dt) continue;
        const p = BigInt(r.principal_paise || 0);
        const i = BigInt(r.cost_paise || 0);
        repaymentRows.push({ date: dt, principalPaise: p, interestPaise: i });
        if (p + i > 0n) cashFlows.push({ date: dt, amountPaise: p + i });
      }
      if (totalOutstandingPrincipalPaise > 0n) {
        cashFlows.push({ date: asOfDate, amountPaise: totalOutstandingPrincipalPaise });
      }
      const monthly = computeMonthlyCashFlows(repaymentRows, asOfDate, 6);
      returnsSummary = {
        annualisedReturnPct: computeXirrPct(cashFlows, { minSpanDays: 30 }),
        method: 'XIRR_ACTUAL_CASH_FLOWS',
        minDaysRequired: 30,
        assured: false,
        receivedThisMonthPaise: monthly.receivedThisMonthPaise.toString(),
        receivedThisMonthPrincipalPaise: monthly.receivedThisMonthPrincipalPaise.toString(),
        receivedThisMonthInterestPaise: monthly.receivedThisMonthInterestPaise.toString(),
        monthlyCashFlows: monthly.buckets,
      };
    } catch {
      // If attribution rows are unavailable in a minimal schema, leave neutral zeros & null XIRR.
    }

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        data: {
          lender: {
            lenderId: ctx.lenderId.toString(),
            fullName: prof.full_legal_name || ctx.fullName,
            email: ctx.email,
            kycStatus: ctx.kycStatus,
            accountStatus: prof.participant_status || 'ACTIVE',
            lenderType: prof.participant_type || 'INDIVIDUAL_LENDER',
            panMasked: prof.pan_masked || null,
            hasCaNetWorthCert: verifiedCaCert,
          },
          metrics: {
            requestedCommitmentsPaise: requestedCommitmentsPaise.toString(),
            draftCommitmentsPaise: draftCommitmentsPaise.toString(),
            pendingCommitmentsPaise: pendingCommitmentsPaise.toString(),
            confirmedCommitmentsPaise: confirmedCommitmentsPaise.toString(),
            totalCommittedPaise: totalCommittedPaise.toString(),
            activeInvestmentsCount: book.active.length,
            closedLoansCount: book.closed.length,
            formedParticipationsPrincipalPaise: readyParticipationsPrincipalPaise.toString(),
            disbursedPrincipalPaise: totalDisbursedPrincipalPaise.toString(),
            totalDisbursedPaise: totalDisbursedPrincipalPaise.toString(),
            principalRepaidPaise: totalPrincipalRecoveredPaise.toString(),
            totalPrincipalRecoveredPaise: totalPrincipalRecoveredPaise.toString(),
            interestScheduledPaise: totalInterestScheduledPaise.toString(),
            interestReceivedPaise: totalInterestEarnedPaise.toString(),
            totalInterestEarnedPaise: totalInterestEarnedPaise.toString(),
            simulatedPrincipalRepaidPaise: totalPrincipalRecoveredPaise.toString(),
            simulatedInterestCreditedPaise: totalInterestEarnedPaise.toString(),
            actualBankSettlementPrincipalPaise: '0',
            actualBankSettlementInterestPaise: '0',
            outstandingPrincipalPaise: totalOutstandingPrincipalPaise.toString(),
            upcomingRepaymentsPaise: upcomingRepaymentsPaise.toString(),
            overdueRepaymentsPaise: overdueRepaymentsPaise.toString(),
          },
          analyticsTruthfulness: {
            simulationMode: true,
            simulatedRepaymentEventsCount,
            actualSettlementEventsCount: 0,
            actualSettlementIntegrated: false,
            returnsGuaranteed: false,
            pendingExcludedFromRealized: true,
            scheduledSeparatedFromReceived: true,
            precisionUnit: 'INTEGER_PAISE',
          },
          limits: {
            singleBorrowerCapPaise: STATUTORY_LIMITS.MAX_SINGLE_BORROWER_PAISE.toString(), // ₹50,000 (Para 28)
            statutoryAggregateCapPaise: statutoryCapPaise.toString(),
            hasCaNetWorthCert: verifiedCaCert,
            totalUtilizedPaise: totalUtilizedPaise.toString(),
            remainingHeadroomPaise: remainingHeadroomPaise.toString(),
            utilizationPercentage,
          },
          recentCommitments: comRes.rows,
          activeInvestments: activeInvestmentsView.slice(0, 5),
          marketplaceSummary,
          pendingActions: {
            pendingAgreementSignaturesCount,
            pendingConfirmationsCount,
          },
          returns: returnsSummary,
        },
      })
    );
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}
