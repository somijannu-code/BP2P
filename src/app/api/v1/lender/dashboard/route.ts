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

    // 2. Query Commitments Summary & Recent Commitments
    const comRes = await db.query<any>(
      `SELECT c.id, c.commitment_uuid as reference_number, c.marketplace_listing_id,
              c.commitment_amount_paise, c.status, c.created_at,
              c.commitment_amount_paise as allocated_amount_paise,
              m.risk_grade as borrower_risk_grade, m.purpose_category as loan_purpose,
              m.interest_rate_bps as annual_interest_rate_bps,
              m.tenure_months as loan_tenure_months
       FROM lender_commitments c
       LEFT JOIN marketplace_listings m ON c.marketplace_listing_id = m.id
       WHERE c.lender_id = $1
       ORDER BY c.created_at DESC
       LIMIT 10;`,
      [ctx.lenderId.toString()]
    );

    let totalCommittedPaise = 0n;
    let inFlightPaise = 0n;
    let pendingConfirmationsCount = 0;

    for (const c of comRes.rows) {
      const amt = BigInt(c.commitment_amount_paise || 0);
      if (['COMMITTED', 'CONFIRMED_PENDING_MATCH', 'ACCEPTED_ALLOCATED', 'AGREEMENT_DRAFTED', 'EXECUTED_SETTLED'].includes(c.status)) {
        totalCommittedPaise += amt;
      }
      if (['DRAFT', 'PENDING_CONFIRMATION', 'DRAFT_PENDING_CONFIRMATION', 'CONFIRMED_PENDING_MATCH'].includes(c.status)) {
        inFlightPaise += amt;
      }
      if (['DRAFT', 'PENDING_CONFIRMATION', 'DRAFT_PENDING_CONFIRMATION'].includes(c.status)) {
        pendingConfirmationsCount++;
      }
    }

    // 3. Query Active Loan Participations & Recovery Attributions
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
       ORDER BY lp.created_at DESC;`,
      [ctx.lenderId.toString()]
    );

    let totalPrincipalRecoveredPaise = 0n;
    let totalInterestEarnedPaise = 0n;
    let totalOutstandingPrincipalPaise = 0n;
    let upcomingRepaymentsPaise = 0n;
    let overdueRepaymentsPaise = 0n;

    const recentInvestments = [];
    for (const pRow of partsRes.rows) {
      const committed = BigInt(pRow.committed_amount_paise);
      
      const attrRes = await db.query<any>(
        `SELECT COALESCE(SUM(principal_share_paise), 0) as recovered_prin,
                COALESCE(SUM(interest_share_paise), 0) as earned_int
         FROM p2p_lender_repayment_attributions
         WHERE agreement_id = $1 AND lender_id = $2 AND attribution_status = 'ATTRIBUTED';`,
        [pRow.agreement_id.toString(), ctx.lenderId.toString()]
      );

      const recoveredPrin = BigInt(attrRes.rows[0]?.recovered_prin || 0);
      const earnedInt = BigInt(attrRes.rows[0]?.earned_int || 0);
      const outstanding = committed > recoveredPrin ? committed - recoveredPrin : 0n;

      totalPrincipalRecoveredPaise += recoveredPrin;
      totalInterestEarnedPaise += earnedInt;
      totalOutstandingPrincipalPaise += outstanding;

      if (['SMA_0', 'SMA_1', 'SMA_2', 'DUE_TODAY', 'OVERDUE_1_7_DAYS', 'OVERDUE_8_30_DAYS', 'OVERDUE_31_60_DAYS', 'OVERDUE_61_90_DAYS', 'NPA_PROXY', 'OVERDUE_90_PLUS_DAYS'].includes(pRow.dpd_bucket)) {
        overdueRepaymentsPaise += BigInt(pRow.monthly_emi_share_paise || 0);
      } else {
        upcomingRepaymentsPaise += BigInt(pRow.monthly_emi_share_paise || 0);
      }

      recentInvestments.push({
        id: pRow.id.toString(),
        agreementNumber: pRow.agreement_number,
        borrowerCode: `Borrower #B-${pRow.borrower_id.toString().slice(-4).padStart(4, '0')}`,
        committedAmountPaise: committed.toString(),
        shareBps: pRow.share_bps,
        interestRateBps: pRow.interest_rate_bps,
        tenureMonths: pRow.tenure_months,
        monthlyEmiSharePaise: pRow.monthly_emi_share_paise.toString(),
        principalRecoveredPaise: recoveredPrin.toString(),
        interestEarnedPaise: earnedInt.toString(),
        outstandingPrincipalPaise: outstanding.toString(),
        agreementStatus: pRow.agreement_status,
        currentDpd: pRow.current_dpd || 0,
        dpdBucket: pRow.dpd_bucket,
      });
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

    // 5. Active Marketplace Stats
    const mktRes = await db.query<any>(
      `SELECT COUNT(*)::int as total_available,
              COALESCE(AVG(interest_rate_bps), 1350)::int as avg_rate_bps
       FROM marketplace_listings
       WHERE status = 'ACTIVE' AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP);`
    );
    const marketplaceSummary = {
      totalOpportunitiesAvailable: mktRes.rows[0]?.total_available || 0,
      averageInterestRateBps: mktRes.rows[0]?.avg_rate_bps || 1350,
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
            panMasked: prof.pan_masked || 'ABCDE****F',
            hasCaNetWorthCert: verifiedCaCert,
          },
          metrics: {
            totalCommittedPaise: totalCommittedPaise.toString(),
            activeInvestmentsCount: partsRes.rows.length,
            totalDisbursedPaise: totalCommittedPaise.toString(),
            totalPrincipalRecoveredPaise: totalPrincipalRecoveredPaise.toString(),
            totalInterestEarnedPaise: totalInterestEarnedPaise.toString(),
            outstandingPrincipalPaise: totalOutstandingPrincipalPaise.toString(),
            upcomingRepaymentsPaise: upcomingRepaymentsPaise.toString(),
            overdueRepaymentsPaise: overdueRepaymentsPaise.toString(),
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
          activeInvestments: recentInvestments.slice(0, 5),
          marketplaceSummary,
          pendingActions: {
            pendingAgreementSignaturesCount,
            pendingConfirmationsCount,
          },
        },
      })
    );
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}
