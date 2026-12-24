// =============================================================================
// Phase 73: what a lender sees about a listing before choosing to fund it.
// - Borrower profile in BANDS only (income, obligations, FOIR, employment type and length, city
//   tier): never a name, PAN, phone, employer, address or exact income. Identity disclosure after
//   commitment stays with the existing borrower-identity route.
// - Funding history: how many lenders have committed and how much, never who.
// - Fees shown up front (borrower fee and lender fee, and when each is charged).
// - The lender's own exposure and limit headroom, for information only. Model A: nothing here
//   suggests, ranks or allocates; the lender decides each loan.
// =============================================================================

import { LoanPricingService } from '@/lib/pricing/pricing';
import { LENDER_FEE_SCHEDULE } from '@/lib/lender/portfolio-service';
import { LenderExposureService } from '@/lib/lender-commitment/exposure-service';
import { STATUTORY_LIMITS } from '@/lib/lender-commitment/types';
import { indiaDate } from '@/lib/time/india-date';
import { incomeDisclosureBasis } from '@/lib/marketplace/taxonomy';
import { penalChargeDisclosure } from '@/lib/pricing/servicing-policy';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

const ACTIVE_COMMITMENT = ['PENDING_CONFIRMATION', 'COMMITTED', 'CLOSED'];

export function foirBand(bps: number | null | undefined): string | null {
  if (bps === null || bps === undefined || !Number.isFinite(Number(bps))) return null;
  const p = Number(bps) / 100;
  if (p < 30) return 'Below 30%';
  if (p < 40) return '30% to 40%';
  if (p < 50) return '40% to 50%';
  return '50% or more';
}

export function obligationsBand(paise: bigint | null): string | null {
  if (paise === null) return null;
  if (paise <= 0n) return 'No existing EMIs';
  if (paise <= 1_000_000n) return 'Up to ₹10,000 a month';
  if (paise <= 2_500_000n) return '₹10,000 to ₹25,000 a month';
  return 'Above ₹25,000 a month';
}

export function employmentLengthBand(months: number | null | undefined): string | null {
  if (months === null || months === undefined) return null;
  if (months < 12) return 'Under 1 year';
  if (months < 36) return '1 to 3 years';
  if (months < 60) return '3 to 5 years';
  return '5 years or more';
}

const EMPLOYMENT_LABEL: Record<string, string> = {
  SALARIED: 'Salaried',
  SELF_EMPLOYED: 'Self-employed',
  SELF_EMPLOYED_PROFESSIONAL: 'Self-employed professional',
  BUSINESS_OWNER: 'Business owner',
  FREELANCER: 'Freelancer',
  OTHER: 'Other',
};

export async function getListingInsights(db: Db, listingId: string, viewer?: { lenderId: bigint; authUserId: bigint } | null) {
  const l = (await db.query(`SELECT * FROM marketplace_listings WHERE id = $1;`, [String(listingId)])).rows[0];
  if (!l || !['ACTIVE', 'FUNDING_IN_PROGRESS', 'FULLY_FUNDED'].includes(l.status)) return null;

  // ---- Borrower profile, in bands ----
  const ua = l.underwriting_assessment_id
    ? (await db.query(`SELECT existing_monthly_debt_obligations_paise, post_loan_dti_ratio_bps, dti_ratio_bps FROM underwriting_assessments WHERE id = $1;`,
        [String(l.underwriting_assessment_id)])).rows[0]
    : null;
  const fp = l.auth_user_id
    ? (await db.query(`SELECT employment_type, employment_duration_months FROM borrower_financial_profiles WHERE auth_user_id = $1;`, [String(l.auth_user_id)])).rows[0]
    : null;
  const assessed = !!ua && l.internal_score !== null && l.internal_score !== undefined;
  const borrowerProfile = {
    assessed,
    platformScore: assessed ? Number(l.internal_score) : null,
    riskGrade: assessed ? l.risk_grade || null : null,
    scoreLabel: 'Bankscart internal assessment, not a credit bureau score',
    incomeBand: assessed ? l.borrower_income_bracket || null : null,
    /** Phase 90: 'DECLARED' or 'DOCUMENTS_CHECKED', fixed when the loan was listed. */
    incomeBasis: assessed ? incomeDisclosureBasis(l) : null,
    existingObligationsBand: ua ? obligationsBand(ua.existing_monthly_debt_obligations_paise === null ? null : BigInt(ua.existing_monthly_debt_obligations_paise)) : null,
    foirAfterThisLoanBand: ua ? foirBand(ua.post_loan_dti_ratio_bps ?? ua.dti_ratio_bps) : null,
    employmentType: fp ? EMPLOYMENT_LABEL[fp.employment_type] || 'Other' : null,
    employmentLength: fp ? employmentLengthBand(Number(fp.employment_duration_months)) : null,
    cityTier: l.borrower_city_tier || null,
    purpose: l.purpose_category || null,
  };

  // ---- Funding history: amounts and dates, never who ----
  const commits = (await db.query(
    `SELECT commitment_amount_paise, committed_at, created_at, lender_id FROM lender_commitments
      WHERE marketplace_listing_id = $1 AND status = ANY($2::text[]) ORDER BY COALESCE(committed_at, created_at);`,
    [String(l.id), ACTIVE_COMMITMENT])).rows;
  const target = BigInt(l.target_principal_paise);
  const committed = commits.reduce((t, c) => t + BigInt(c.commitment_amount_paise), 0n);
  const fundingHistory = {
    lendersCommitted: new Set(commits.map((c) => String(c.lender_id))).size,
    committedPaise: committed.toString(),
    targetPaise: target.toString(),
    remainingPaise: (target > committed ? target - committed : 0n).toString(),
    fundedPct: target > 0n ? Math.min(100, Number((committed * 10000n) / target) / 100) : 0,
    entries: commits.map((c) => ({ date: indiaDate(c.committed_at || c.created_at), amountPaise: String(c.commitment_amount_paise) })),
    /** Phase 74: funding closes on this India date; unfunded listings then expire and commitments lapse. */
    fundingClosesOn: l.expires_at ? indiaDate(l.expires_at) : null,
  };

  // ---- Fees, ab initio ----
  const pricing = LoanPricingService.calculatePricing(target, Number(l.interest_rate_bps), Number(l.tenure_months));
  const feeBps = LoanPricingService.DEFAULT_PLATFORM_FEE_BPS;
  const fees = {
    policyVersion: LENDER_FEE_SCHEDULE.version,
    policyStatus: LENDER_FEE_SCHEDULE.status,
    lender: {
      feeBps: LENDER_FEE_SCHEDULE.lenderFeeBps,
      amountText: 'None',
      when: 'Not applicable',
      description: LENDER_FEE_SCHEDULE.description,
    },
    borrower: {
      feeBps,
      gstPct: 18,
      amountPaise: pricing.upfrontPlatformFeePaise.toString(),
      when: 'Deducted from the loan amount when it is paid out to the borrower. It does not reduce what the borrower repays to lenders.',
    },
    /** Phase 74: late-payment (penal) charge the borrower would pay; draft until Board-approved. */
    borrowerLatePayment: penalChargeDisclosure(),
    notes: [
      'Returns are not assured. You may lose part or all of the money you lend.',
      'There is no assured liquidity: your money comes back only as the borrower repays.',
    ],
  };

  // ---- The viewer's own exposure (information only) ----
  let yourExposure: any = null;
  if (viewer) {
    const own = (await db.query(
      `SELECT c.commitment_amount_paise, ml.risk_grade, ml.borrower_id, c.marketplace_listing_id FROM lender_commitments c
         JOIN marketplace_listings ml ON ml.id = c.marketplace_listing_id
        WHERE c.lender_id = $1 AND c.status = ANY($2::text[]);`, [String(viewer.lenderId), ACTIVE_COMMITMENT])).rows;
    const byGrade = new Map<string, bigint>();
    let total = 0n;
    let toThisBorrower = 0n;
    let onThisListing = 0n;
    for (const r of own) {
      const a = BigInt(r.commitment_amount_paise);
      total += a;
      const g = r.risk_grade || 'Not graded';
      byGrade.set(g, (byGrade.get(g) || 0n) + a);
      if (l.borrower_id && String(r.borrower_id) === String(l.borrower_id)) toThisBorrower += a;
      if (String(r.marketplace_listing_id) === String(l.id)) onThisListing += a;
    }
    let aggregate: any = null;
    try {
      const e = await LenderExposureService.calculateLenderExposure(viewer.lenderId, viewer.authUserId, 0n, undefined, db as any);
      aggregate = { capPaise: e.applicableCapPaise.toString(), usedPaise: e.totalCurrentP2pExposurePaise.toString(), headroomPaise: e.remainingExposureHeadroomPaise.toString() };
    } catch { aggregate = null; }
    const perBorrowerCap = STATUTORY_LIMITS.MAX_SINGLE_BORROWER_PAISE;
    yourExposure = {
      informationOnly: 'For your information only. Bankscart does not suggest or choose loans for you.',
      onThisLoanPaise: onThisListing.toString(),
      toThisBorrowerPaise: toThisBorrower.toString(),
      perBorrowerCapPaise: perBorrowerCap.toString(),
      perBorrowerHeadroomPaise: (perBorrowerCap > toThisBorrower ? perBorrowerCap - toThisBorrower : 0n).toString(),
      aggregate,
      openCommitmentsPaise: total.toString(),
      byGrade: [...byGrade.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([grade, amt]) => ({
        grade, amountPaise: amt.toString(), sharePct: total > 0n ? Number((amt * 10000n) / total) / 100 : 0,
      })),
    };
  }

  return { listingId: String(l.id), borrowerProfile, fundingHistory, fees, yourExposure };
}
