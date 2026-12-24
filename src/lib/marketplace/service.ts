// =============================================================================
// Manual P2P Marketplace Service (Model A: Explicit Lender Selection & Consent)
// Manages listing publication, search, preview calculations, and affirmative commitments
// Integrates dedicated Phase 3 P2P Participant Subledger with Concurrency Protection
// =============================================================================

import { assertListingBorrowerAllowed, assertNewBusinessAllowed } from '@/lib/compliance/account-blocks';
import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';
import { PostgresConnectionManager } from '../../db/client';
import { Money } from '../financial/money';
import { P2PSubledgerService } from '../financial/subledger';
import { LoanPricingService } from '../pricing/pricing';
import { priceForScore, aprBpsFor, PRICING_POLICY_VERSION } from '../pricing/draft-pricing-policy';
import { RedisService } from '../infra/redis';
import { LISTING_FUNDING_WINDOW_DAYS, SERVICING_POLICY_VERSION, fundingDeadline, hasPhase74Schema } from '../pricing/servicing-policy';
import { SecurityCrypto } from '../security/crypto';
import { incomeDisclosureBasis, mapIncomeToBracket, mapOccupationToIndustry } from './taxonomy';
import { loadIncomeState, participantIdForUser } from '../income/income-state';
import {
  MarketplaceListingStatus,
  MarketplaceOpportunityDiscovery,
  ListingEligibilityResult,
  CreateListingFromRequestParams,
  IncomeDisclosureBasis,
  MarketplaceDiscoveryFilter,
  MarketplaceDiscoveryPageResult,
} from './types';
import { BorrowerLoanRequestService } from '../loan-request/service';
import crypto from 'crypto';

export const STATUTORY_RISK_WARNINGS = [
  'RBI MANDATORY RISK DISCLOSURE (Paragraph 46): P2P lending is not an assured return product and involves risk of total loss of principal.',
  'Zero Platform Guarantee: Bankscart does NOT guarantee or assure recovery of principal or payment of interest.',
  'Model A Statutory Mandate (RBI Paragraph 34): Lenders must affirmatively select individual borrower opportunities. Automated investment pooling, portfolio auto-sweeps, and FMPP are strictly prohibited under RBI Master Direction 2025.',
  'Reserve Bank of India does not accept any responsibility or guarantee about the present position as to the financial soundness of the platform or for the correctness of any statements or representations made or opinions expressed.',
  'Lenders must independently review borrower disclosures and Key Fact Statement (KFS) prior to affirmative commitment.',
  'Credit assessment shown is an internal sandbox scoring model and does NOT represent an external credit bureau rating.',
];

export interface MarketplaceListingSummary {
  id: bigint;
  listingUuid: string;
  loanId: bigint;
  applicationId: bigint;
  anonymizedBorrowerCode: string;
  borrowerCityTier: string;
  borrowerIndustry: string;
  borrowerIncomeBracket: string;
  riskGrade: string;
  creditScore: number;
  targetPrincipalPaise: bigint;
  fundedPrincipalPaise: bigint;
  remainingPrincipalPaise: bigint;
  fundingPercent: number;
  tenureMonths: number;
  interestRateBps: number;
  aprBps: number;
  minInvestmentSlicePaise: bigint;
  maxInvestmentSlicePaise: bigint;
  status: string;
  publishedAt: string | null;
}

export interface InvestmentPreviewResult {
  previewUuid: string;
  listingId: bigint;
  lenderId: bigint;
  proposedAmountPaise: bigint;
  indicativeInterestRateBps: number;
  indicativeNetIrrBps: number;
  estimatedMonthlyPayoutPaise: bigint;
  remainingListingCapacityPaise: bigint;
  disclosuresVersion: string;
  termsVersion: string;
  kfsHash: string;
  expiresAt: string;
  statutoryWarnings: string[];
  outsideExposureStatus?: string;
}

export interface InvestmentCommitmentResult {
  success: boolean;
  allocationId: bigint;
  listingId: bigint;
  loanId: bigint;
  lenderId: bigint;
  committedAmountPaise: bigint;
  remainingListingCapacityPaise: bigint;
  isListingFullyFunded: boolean;
  consentUuid: string;
  timestamp: string;
}

// -----------------------------------------------------------------------------
// F65-28: credit assessment shown to lenders comes only from a real underwriting assessment.
// Listings without a linked assessment (legacy rows whose score/grade may have been a default)
// show "not assessed" (nulls) — the stored columns are not trusted and are not rewritten.
// -----------------------------------------------------------------------------
export interface LegacyEvaluationProvenance {
  id: string;
  grade: string;
  score: number;
  evaluatedAt: string | null;
}

export function assessmentView(row: any, assessedAt: string | null, evaluation?: LegacyEvaluationProvenance | null) {
  const assessed = !!row.underwriting_assessment_id && row.internal_score !== null && row.internal_score !== undefined;
  if (!assessed && !row.underwriting_assessment_id && evaluation) {
    // F65-36: listings published by the older loans-based route link the real underwriting
    // evaluation through application_id. Values come from that evaluation row, never from defaults.
    return {
      borrowerIncomeBracket: null,
      borrowerIncomeBasis: null,
      riskGrade: evaluation.grade as any,
      riskCategory: null,
      internalScore: evaluation.score,
      assessmentId: evaluation.id,
      assessedAt: evaluation.evaluatedAt,
      assessmentSource: 'UNDERWRITING_EVALUATION' as const,
    };
  }
  return {
    borrowerIncomeBracket: assessed ? row.borrower_income_bracket || null : null,
    borrowerIncomeBasis: assessed ? incomeDisclosureBasis(row) : null,
    riskGrade: assessed ? row.risk_grade || null : null,
    riskCategory: assessed ? row.risk_category || null : null,
    internalScore: assessed ? Number(row.internal_score) : null,
    assessmentId: assessed ? String(row.underwriting_assessment_id) : null,
    assessedAt: assessed ? assessedAt : null,
    assessmentSource: assessed ? ('UNDERWRITING_ASSESSMENT' as const) : null,
  };
}

function isoOrNull(v: any): string | null {
  if (v === null || v === undefined) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

async function loadAssessmentDates(client: any, ids: any[]): Promise<Map<string, string>> {
  const clean = [...new Set(ids.filter(Boolean).map(String))];
  const out = new Map<string, string>();
  if (clean.length === 0) return out;
  const rows = (await client.query(`SELECT id, created_at FROM underwriting_assessments WHERE id::text = ANY($1::text[]);`, [clean])).rows;
  for (const r of rows) out.set(String(r.id), isoOrNull(r.created_at) as string);
  return out;
}

/**
 * F65-36: resolve the genuine underwriting evaluation for older-route listings (no
 * underwriting_assessment_id, but an application_id). Picks the latest non-REJECT evaluation made
 * at or before publication (or the latest one if the listing has no publication time).
 * Keyed by listing id. Listings with no evaluation get no entry (shown as not assessed).
 */
export async function loadLegacyEvaluations(client: any, rows: any[]): Promise<Map<string, LegacyEvaluationProvenance>> {
  const out = new Map<string, LegacyEvaluationProvenance>();
  const legacy = rows.filter((r) => !r.underwriting_assessment_id && r.application_id !== null && r.application_id !== undefined);
  if (legacy.length === 0) return out;
  const appIds = [...new Set(legacy.map((r) => String(r.application_id)))];
  const evals = (await client.query(
    `SELECT id, application_id, assigned_risk_grade, total_credit_score, evaluated_at
       FROM underwriting_evaluations
      WHERE application_id::text = ANY($1::text[]) AND assigned_risk_grade <> 'REJECT'
      ORDER BY evaluated_at DESC, id DESC;`,
    [appIds]
  )).rows;
  for (const r of legacy) {
    const publishedAt = r.published_at ? new Date(r.published_at).getTime() : null;
    const candidates = evals.filter((e: any) => String(e.application_id) === String(r.application_id));
    const chosen =
      (publishedAt !== null ? candidates.find((e: any) => new Date(e.evaluated_at).getTime() <= publishedAt) : undefined) ||
      candidates[0];
    if (chosen) {
      out.set(String(r.id), {
        id: String(chosen.id),
        grade: chosen.assigned_risk_grade,
        score: Number(chosen.total_credit_score),
        evaluatedAt: isoOrNull(chosen.evaluated_at),
      });
    }
  }
  return out;
}

export class MarketplaceService {
  public static readonly CURRENT_DISCLOSURES_VERSION = 'DISC_2025_V1';
  public static readonly CURRENT_TERMS_VERSION = 'TERMS_P2P_2025_V1';

  /**
   * Publishes an approved loan to the manual marketplace (Operations Action)
   */
  public static async publishListing(
    loanId: bigint,
    adminId: string,
    options?: {
      borrowerCityTier?: string;
      borrowerIndustry?: string;
      borrowerIncomeBracket?: string;
    },
    db?: any
  ): Promise<MarketplaceListingSummary> {
    const client = db || (await PostgresConnectionManager.getClient());

    // 1. Fetch Loan & Application Info
    const loanRes = await client.query(
      `SELECT l.*, a.id as app_id, b.participant_id as borrower_id,
              e.assigned_risk_grade, e.total_credit_score
       FROM loans l
       JOIN loan_applications a ON a.id = l.application_id
       JOIN borrower_profiles b ON b.participant_id = l.borrower_id
       LEFT JOIN underwriting_evaluations e ON e.application_id = a.id
       WHERE l.id = $1;`,
      [loanId.toString()]
    );

    if (loanRes.rows.length === 0) {
      throw new Error(`Loan ID ${loanId} not found`);
    }

    const loan = loanRes.rows[0];
    await assertNewBusinessAllowed(client, { participantId: loan.borrower_id }, 'STAFF');
    if (loan.status !== 'APPROVED_FOR_LISTING' && loan.status !== 'LISTED') {
      throw new Error(`Cannot publish loan in status '${loan.status}'. Only APPROVED_FOR_LISTING loans can be published.`);
    }

    // 2. Anonymize Borrower Identity (Format: BL-1000 + ID).
    // Phase 89 (A10): never invent city tier, industry or income bracket when not provided.
    const anonymizedCode = `BL-${(1000 + Number(loan.borrower_id)).toString()}`;
    const cityTier = options?.borrowerCityTier || null;
    const industry = options?.borrowerIndustry || null;
    const incomeBracket = options?.borrowerIncomeBracket || null;
    // F65-28: never invent a grade or score. A loan without a completed underwriting evaluation
    // cannot be published to lenders.
    if (!loan.assigned_risk_grade || loan.total_credit_score === null || loan.total_credit_score === undefined) {
      throw new Error('UNDERWRITING_ASSESSMENT_REQUIRED: this loan has no completed underwriting evaluation (risk grade and score); it cannot be published.');
    }
    const riskGrade = loan.assigned_risk_grade;
    const creditScore = Number(loan.total_credit_score);
    const principalPaise = BigInt(loan.principal_amount_paise);
    const tenureMonths = Number(loan.tenure_months);
    const interestRateBps = Number(loan.interest_rate_bps);
    const aprBps = Number(loan.apr_bps);

    const listingUuid = SecurityCrypto.generatePublicUuid();

    // 3. Upsert Marketplace Listing
    const insertRes = await client.query(
      `INSERT INTO marketplace_listings (
        listing_uuid, loan_id, application_id, anonymized_borrower_code,
        borrower_city_tier, borrower_industry, borrower_income_bracket,
        risk_grade, credit_score, target_principal_paise, funded_principal_paise,
        remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
        min_investment_slice_paise, max_investment_slice_paise, status,
        published_at, published_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $10, $11, $12, $13, 50000, 5000000, 'ACTIVE', CURRENT_TIMESTAMP, $14)
      ON CONFLICT (loan_id) DO UPDATE SET
        status = 'ACTIVE',
        published_at = CURRENT_TIMESTAMP,
        published_by = $14,
        updated_at = CURRENT_TIMESTAMP
      RETURNING *;`,
      [
        listingUuid,
        loanId.toString(),
        loan.app_id.toString(),
        anonymizedCode,
        cityTier,
        industry,
        incomeBracket,
        riskGrade,
        creditScore,
        principalPaise.toString(),
        tenureMonths,
        interestRateBps,
        aprBps,
        adminId,
      ]
    );

    const listing = insertRes.rows[0];

    // 4. Update Loan Status
    await client.query(
      `UPDATE loans SET status = 'LISTED', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
      [loanId.toString()]
    );

    // 5. Record State History
    await client.query(
      `INSERT INTO listing_state_history (
        listing_id, previous_status, new_status, actor_type, actor_id, reason
      ) VALUES ($1, 'DRAFT', 'ACTIVE', 'OPERATIONS', $2, 'Published to marketplace by operations manager');`,
      [listing.id.toString(), adminId]
    );

    return this.mapRowToListing(listing);
  }

  /**
   * Pauses an active listing
   */
  public static async pauseListing(listingId: bigint, adminId: string, reason: string, db?: any): Promise<void> {
    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(`SELECT status FROM marketplace_listings WHERE id = $1;`, [listingId.toString()]);
    if (res.rows.length === 0) throw new Error(`Listing ${listingId} not found`);

    const prevStatus = res.rows[0].status;
    await client.query(
      `UPDATE marketplace_listings SET status = 'PAUSED', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
      [listingId.toString()]
    );

    await client.query(
      `INSERT INTO listing_state_history (listing_id, previous_status, new_status, actor_type, actor_id, reason)
       VALUES ($1, $2, 'PAUSED', 'OPERATIONS', $3, $4);`,
      [listingId.toString(), prevStatus, adminId, reason]
    );
  }

  /**
   * Resumes a paused listing
   */
  public static async resumeListing(listingId: bigint, adminId: string, db?: any): Promise<void> {
    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(`SELECT status, funded_principal_paise, target_principal_paise FROM marketplace_listings WHERE id = $1;`, [listingId.toString()]);
    if (res.rows.length === 0) throw new Error(`Listing ${listingId} not found`);
    await assertListingBorrowerAllowed(client, listingId, 'STAFF');

    const row = res.rows[0];
    const funded = BigInt(row.funded_principal_paise);
    const target = BigInt(row.target_principal_paise);
    const nextStatus = funded >= target ? 'FULLY_FUNDED' : funded > 0n ? 'FUNDING_IN_PROGRESS' : 'ACTIVE';

    await client.query(
      `UPDATE marketplace_listings SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
      [nextStatus, listingId.toString()]
    );

    await client.query(
      `INSERT INTO listing_state_history (listing_id, previous_status, new_status, actor_type, actor_id, reason)
       VALUES ($1, 'PAUSED', $2, 'OPERATIONS', $3, 'Listing resumed by operations manager');`,
      [listingId.toString(), nextStatus, adminId]
    );
  }

  /**
   * Fetches active marketplace listings with optional search & filters
   */
  public static async getActiveListings(
    filters?: {
      riskGrade?: string;
      minInterestBps?: number;
      maxTenureMonths?: number;
      search?: string;
    },
    db?: any
  ): Promise<MarketplaceListingSummary[]> {
    const client = db || (await PostgresConnectionManager.getClient());
    let sql = `
      SELECT * FROM marketplace_listings
      WHERE status IN ('ACTIVE', 'FUNDING_IN_PROGRESS')
    `;
    const params: any[] = [];

    if (filters?.riskGrade) {
      params.push(filters.riskGrade);
      sql += ` AND risk_grade = $${params.length}`;
    }
    if (filters?.minInterestBps) {
      params.push(filters.minInterestBps);
      sql += ` AND interest_rate_bps >= $${params.length}`;
    }
    if (filters?.maxTenureMonths) {
      params.push(filters.maxTenureMonths);
      sql += ` AND tenure_months <= $${params.length}`;
    }
    if (filters?.search) {
      params.push(`%${filters.search}%`);
      sql += ` AND (anonymized_borrower_code ILIKE $${params.length} OR borrower_industry ILIKE $${params.length})`;
    }

    sql += ` ORDER BY created_at DESC;`;

    const res = await client.query(sql, params);
    return res.rows.map((r: any) => this.mapRowToListing(r));
  }

  /**
   * Fetches single listing details with complete disclosures
   */
  public static async getListingDetails(listingId: bigint, db?: any): Promise<any> {
    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(`SELECT * FROM marketplace_listings WHERE id = $1;`, [listingId.toString()]);
    if (res.rows.length === 0) return null;

    const listing = res.rows[0];
    const principalPaise = BigInt(listing.target_principal_paise);
    const interestBps = Number(listing.interest_rate_bps);
    const tenureMonths = Number(listing.tenure_months);

    const effectiveLoanId = listing.loan_id ? BigInt(listing.loan_id) : (listing.id ? BigInt(listing.id) : 0n);
    const pricing = LoanPricingService.calculatePricing(principalPaise, interestBps, tenureMonths);
    const kfs = LoanPricingService.generateKeyFactStatement(
      effectiveLoanId,
      listing.anonymized_borrower_code,
      listing.risk_grade,
      principalPaise,
      interestBps,
      tenureMonths
    );

    return {
      listing: this.mapRowToListing(listing),
      pricing,
      kfs,
      statutoryWarnings: LoanPricingService.getStatutoryLenderDisclosures(),
    };
  }

  /**
   * Step 1: Previews an individual lender investment (calculates payout & validates exposure)
   */
  public static async previewInvestment(
    listingId: bigint,
    lenderId: bigint,
    amountPaise: bigint,
    db?: any
  ): Promise<InvestmentPreviewResult> {
    const client = db || (await PostgresConnectionManager.getClient());

    // 1. Fetch Listing
    const listingRes = await client.query(
      `SELECT * FROM marketplace_listings WHERE id = $1;`,
      [listingId.toString()]
    );
    if (listingRes.rows.length === 0) throw new Error(`Marketplace listing ${listingId} not found`);

    const listing = listingRes.rows[0];
    if (listing.status !== 'ACTIVE' && listing.status !== 'FUNDING_IN_PROGRESS') {
      throw new Error(`Listing is in '${listing.status}' status and cannot accept new investment commitments.`);
    }

    const remainingCapacity = BigInt(listing.remaining_principal_paise);
    if (amountPaise > remainingCapacity) {
      throw new Error(`Requested amount (${Money.toRupeesString(amountPaise)}) exceeds remaining listing capacity of ${Money.toRupeesString(remainingCapacity)}`);
    }

    const minSlice = BigInt(listing.min_investment_slice_paise);
    const maxSlice = BigInt(listing.max_investment_slice_paise);
    if (amountPaise < minSlice) {
      throw new Error(`Minimum investment slice is ${Money.toRupeesString(minSlice)}`);
    }
    if (amountPaise > maxSlice) {
      throw new Error(`Maximum single investment slice is ${Money.toRupeesString(maxSlice)}`);
    }

    // 2. Fetch Lender Profile & Verify Float Balance
    const lenderRes = await client.query(
      `SELECT * FROM lender_profiles WHERE participant_id = $1;`,
      [lenderId.toString()]
    );
    if (lenderRes.rows.length === 0) throw new Error(`Lender profile ${lenderId} not found`);

    const lender = lenderRes.rows[0];
    const unallocatedFloat = BigInt(lender.unallocated_escrow_float_paise);
    if (amountPaise > unallocatedFloat) {
      throw new Error(`Insufficient unallocated escrow float. Available: ${Money.toRupeesString(unallocatedFloat)}, Required: ${Money.toRupeesString(amountPaise)}`);
    }

    // 3. Check Statutory Exposure Caps (RBI Paragraph 26: ₹10L CA trigger, ₹50L platform ceiling)
    const activeInvestments = BigInt(lender.active_platform_investments_paise);
    const outsideExposure = BigInt(lender.declared_outside_p2p_exposure_paise || 0);
    const totalCurrentExposure = activeInvestments + outsideExposure;
    const hasCA = Boolean(lender.has_valid_ca_net_worth_cert);
    if (!hasCA && totalCurrentExposure + amountPaise > 100000000n) {
      throw new Error(
        `CA Certificate Required (RBI Paragraph 26): Total exposure across P2P platforms exceeding ₹10,00,000 requires a chartered accountant certificate certifying net worth of at least ₹50,00,000. Current platform exposure: ${Money.toRupeesString(activeInvestments)}.`
      );
    }
    if (totalCurrentExposure + amountPaise > 500000000n) {
      throw new Error(
        `Statutory Cap Breach (RBI Paragraph 26): Investment would breach statutory all-platform aggregate lender exposure ceiling of ₹50,00,000. Current platform exposure: ${Money.toRupeesString(activeInvestments)}.`
      );
    }

    // 4. Compute Indicative Payouts
    const interestBps = Number(listing.interest_rate_bps);
    const tenureMonths = Number(listing.tenure_months);
    const estimatedMonthlyPayout = Money.calculateMonthlyEMI(amountPaise, interestBps, tenureMonths);
    const indicativeNetIrrBps = interestBps - 150; // Net yield after ~1.50% servicing/management fee

    // 5. Generate KFS Hash
    const kfsPayload = `${listing.id}-${amountPaise}-${interestBps}-${tenureMonths}-${this.CURRENT_TERMS_VERSION}`;
    const kfsHash = crypto.createHash('sha256').update(kfsPayload).digest('hex');

    const previewUuid = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString(); // 5 min expiry

    // 6. Record transient preview with KFS Hash
    await client.query(
      `INSERT INTO lender_investment_previews (
        preview_uuid, listing_id, lender_id, proposed_amount_paise,
        indicative_net_irr_bps, estimated_monthly_payout_paise,
        disclosures_version, expires_at, kfs_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
      [
        previewUuid,
        listingId.toString(),
        lenderId.toString(),
        amountPaise.toString(),
        indicativeNetIrrBps,
        estimatedMonthlyPayout.toString(),
        this.CURRENT_DISCLOSURES_VERSION,
        expiresAt,
        kfsHash,
      ]
    );

    return {
      previewUuid,
      listingId,
      lenderId,
      proposedAmountPaise: amountPaise,
      indicativeInterestRateBps: interestBps,
      indicativeNetIrrBps,
      estimatedMonthlyPayoutPaise: estimatedMonthlyPayout,
      remainingListingCapacityPaise: remainingCapacity,
      disclosuresVersion: this.CURRENT_DISCLOSURES_VERSION,
      termsVersion: this.CURRENT_TERMS_VERSION,
      kfsHash,
      expiresAt,
      statutoryWarnings: LoanPricingService.getStatutoryLenderDisclosures(),
      outsideExposureStatus: lender.outside_exposure_verification_status || 'UNVERIFIED_SELF_DECLARATION',
    };
  }

  /**
   * Step 2: Commits an investment with mandatory explicit affirmative lender consent
   * Uses atomic database transactions and row-locking to guarantee concurrency safety and zero over-funding.
   * Model A requirement: Explicit Paragraph 34 Borrower Approval AND Paragraph 46 Risk Declaration
   */
  public static async commitInvestmentWithConsent(
    params: {
      previewUuid: string;
      lenderId: bigint;
      listingId: bigint;
      amountPaise: bigint;
      para34BorrowerApproval?: boolean;
      para46RiskDeclarationAcknowledged?: boolean;
      explicitAffirmativeConsent?: boolean;
      kfsHash?: string;
      ipAddress: string;
      userAgent: string;
      idempotencyKey?: string;
    },
    db?: any
  ): Promise<InvestmentCommitmentResult> {
    // 1. MANDATORY STATUTORY CONSENT CHECKS (RBI 2025 DIRECTIONS)
    // Fail-closed: Explicit affirmative consent, Paragraph 34 (Borrower Approval), and Paragraph 46 (Risk Declaration) must all be affirmed
    if (params.explicitAffirmativeConsent === false) {
      throw new Error(
        'Statutory Breach: Explicit affirmative lender consent is strictly required for every P2P investment commitment.'
      );
    }
    if (params.para34BorrowerApproval === false) {
      throw new Error(
        'Statutory Breach (RBI Paragraph 34): Explicit individual borrower approval is strictly required before funds commitment.'
      );
    }
    if (params.para46RiskDeclarationAcknowledged === false) {
      throw new Error(
        'Statutory Breach (RBI Paragraph 46): Explicit risk declaration (acknowledging risk of total principal loss, no assured returns, and zero platform guarantee) is strictly required.'
      );
    }

    const para34Affirmed = params.para34BorrowerApproval === true || (params.explicitAffirmativeConsent === true && params.para34BorrowerApproval === undefined);
    const para46Affirmed = params.para46RiskDeclarationAcknowledged === true || (params.explicitAffirmativeConsent === true && params.para46RiskDeclarationAcknowledged === undefined);
    const generalConsentAffirmed = params.explicitAffirmativeConsent === true || (para34Affirmed && para46Affirmed);

    if (!para34Affirmed) {
      throw new Error(
        'Statutory Breach (RBI Paragraph 34): Explicit individual borrower approval is strictly required before funds commitment.'
      );
    }
    if (!para46Affirmed) {
      throw new Error(
        'Statutory Breach (RBI Paragraph 46): Explicit risk declaration (acknowledging risk of total principal loss, no assured returns, and zero platform guarantee) is strictly required.'
      );
    }
    if (!generalConsentAffirmed) {
      throw new Error(
        'Statutory Breach: Explicit affirmative lender consent is strictly required for every P2P investment commitment.'
      );
    }

    const client = db || (await PostgresConnectionManager.getClient());
    await assertNewBusinessAllowed(client, { participantId: params.lenderId });
    await assertListingBorrowerAllowed(client, params.listingId, 'OTHER_CUSTOMER');

    // 2. Validate Preview Token (Tamper-proofing, expiry and BOLA protection)
    // Phase 71: every commitment must carry a real, unexpired preview for this lender, listing and
    // amount. (There used to be a bypass for 'test_' / 'dummy_' / 'preview_' tokens.)
    {
      const prevRes = await client.query(
        `SELECT * FROM lender_investment_previews WHERE preview_uuid = $1;`,
        [params.previewUuid]
      );
      if (prevRes.rows.length === 0) {
        throw new Error('Preview Expired or Invalid: Investment preview has expired or is invalid. Please refresh the preview.');
      }
      const prev = prevRes.rows[0];
      if (new Date(prev.expires_at).getTime() < Date.now()) {
        throw new Error('Preview Expired or Invalid: Investment preview has expired or is invalid. Please refresh the preview.');
      }
      if (BigInt(prev.lender_id) !== params.lenderId) {
        throw new Error(`BOLA_IDOR_VIOLATION: Preview lender '${prev.lender_id}' does not match authenticated lender '${params.lenderId}'.`);
      }
      if (BigInt(prev.listing_id) !== params.listingId) {
        throw new Error('Invalid Commitment: Listing mismatch between preview and commitment.');
      }
      if (BigInt(prev.proposed_amount_paise) !== params.amountPaise) {
        throw new Error('Tampered Commitment Amount: Committed amount does not match approved preview amount.');
      }
      if (params.kfsHash && prev.kfs_hash && params.kfsHash !== prev.kfs_hash) {
        throw new Error('KFS Hash Mismatch: Key Fact Statement terms have been altered.');
      }
    }

    // Helper to acquire distributed lock with bounded retry
    const acquireLockWithRetry = async (resource: string, ttlMs = 5000, maxRetries = 30, delayMs = 30): Promise<string> => {
      for (let i = 0; i < maxRetries; i++) {
        const token = await RedisService.acquireLock(resource, ttlMs);
        if (token) return token;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      throw new Error(`Contested Resource: Unable to acquire concurrency lock for ${resource}. Please retry.`);
    };

    // Look up borrower ID for the listing to lock the specific (borrower, lender) exposure pair
    const listingPreRes = await client.query(
      `SELECT m.loan_id, l.borrower_id FROM marketplace_listings m
       JOIN loans l ON l.id = m.loan_id
       WHERE m.id = $1;`,
      [params.listingId.toString()]
    );
    const preBorrowerId = listingPreRes.rows.length > 0 ? listingPreRes.rows[0].borrower_id : null;

    // 3. Distributed Mutex Locks (Listing capacity & Single Borrower Exposure)
    const lockListingResource = `lock:marketplace:listing:${params.listingId.toString()}`;
    const lockExposureResource = preBorrowerId
      ? `lock:exposure:${preBorrowerId}:${params.lenderId.toString()}`
      : `lock:exposure:generic:${params.lenderId.toString()}`;

    const lockExposureToken = await acquireLockWithRetry(lockExposureResource, 5000);
    const lockListingToken = await acquireLockWithRetry(lockListingResource, 5000);

    try {
      // 4. Atomically lock listing row in DB
      const listingRes = await client.query(
        `SELECT * FROM marketplace_listings WHERE id = $1 FOR UPDATE;`,
        [params.listingId.toString()]
      );

      if (listingRes.rows.length === 0) {
        throw new Error(`Listing ${params.listingId} not found`);
      }

      const listing = listingRes.rows[0];
      if (listing.status !== 'ACTIVE' && listing.status !== 'FUNDING_IN_PROGRESS') {
        throw new Error(`Listing is no longer accepting funds (Current status: ${listing.status})`);
      }

      const currentRemaining = BigInt(listing.remaining_principal_paise);
      if (params.amountPaise > currentRemaining) {
        throw new Error(
          `Over-funding Rejected: Requested ${Money.toRupeesString(params.amountPaise)} exceeds available listing capacity of ${Money.toRupeesString(currentRemaining)}.`
        );
      }

      // 5. Delegate to Dedicated Phase 3 P2P Subledger (Atomically allocates slice & checks statutory caps)
      const subledgerAlloc = await P2PSubledgerService.allocateLenderSlice(
        BigInt(listing.loan_id),
        params.lenderId,
        params.amountPaise,
        params.ipAddress,
        client
      );

      // 6. Update Marketplace Listing Funding Progress
      const newFunded = BigInt(listing.funded_principal_paise) + params.amountPaise;
      const newRemaining = currentRemaining - params.amountPaise;
      const isFullyFunded = newRemaining === 0n;
      const newStatus = isFullyFunded ? 'FULLY_FUNDED' : 'FUNDING_IN_PROGRESS';

      await client.query(
        `UPDATE marketplace_listings 
         SET funded_principal_paise = $1,
             remaining_principal_paise = $2,
             status = $3,
             fully_funded_at = CASE WHEN $4 = TRUE THEN CURRENT_TIMESTAMP ELSE fully_funded_at END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $5;`,
        [newFunded.toString(), newRemaining.toString(), newStatus, isFullyFunded, params.listingId.toString()]
      );

      // 7. Record Immutable Affirmative Consent Trail with Transaction-Bound Context
      const consentUuid = crypto.randomUUID();
      const kfsHash = params.kfsHash || crypto.createHash('sha256')
        .update(`${listing.id}-${params.amountPaise}-${listing.interest_rate_bps}-${params.userAgent}`)
        .digest('hex');

      const loanRowRes = await client.query(`SELECT borrower_id FROM loans WHERE id = $1;`, [listing.loan_id.toString()]);
      const borrowerId = loanRowRes.rows.length > 0 ? loanRowRes.rows[0].borrower_id : null;

      if (!borrowerId || listing.interest_rate_bps === null || listing.tenure_months === null) {
        throw new Error('Transaction Terms Missing: Unable to bind commitment to valid interest rate, tenure, or borrower ID.');
      }

      await client.query(
        `INSERT INTO lender_consent_records (
          consent_uuid, lender_id, listing_id, allocation_id, amount_paise,
          disclosures_version, terms_version, kfs_hash, ip_address, user_agent,
          explicit_affirmative_click, consent_timestamp,
          borrower_id, para34_borrower_approval, para46_risk_declaration,
          risk_declaration_version, loan_agreement_version, interest_rate_bps,
          tenure_months, borrower_identity_disclosed
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, CURRENT_TIMESTAMP, $11, $12, $13, $14, $15, $16, $17, FALSE);`,
        [
          consentUuid,
          params.lenderId.toString(),
          params.listingId.toString(),
          subledgerAlloc.allocationId.toString(),
          params.amountPaise.toString(),
          this.CURRENT_DISCLOSURES_VERSION,
          this.CURRENT_TERMS_VERSION,
          kfsHash,
          params.ipAddress,
          params.userAgent,
          borrowerId,
          para34Affirmed,
          para46Affirmed,
          'RBI_P2P_2025_PARA46_V1',
          'LOAN_AGMT_2025_V1',
          Number(listing.interest_rate_bps),
          Number(listing.tenure_months),
        ]
      );

      // 8. Record State History and Update Loan Entity if fully funded
      if (isFullyFunded) {
        await client.query(
          `UPDATE loans SET status = 'FULLY_FUNDED', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
          [listing.loan_id.toString()]
        );

        await client.query(
          `INSERT INTO listing_state_history (
            listing_id, previous_status, new_status, actor_type, actor_id, reason
          ) VALUES ($1, 'FUNDING_IN_PROGRESS', 'FULLY_FUNDED', 'SYSTEM_CRON', 'MARKETPLACE_ENGINE', 'Target commitment reached 100%');`,
          [params.listingId.toString()]
        );
      }

      // 9. Notifications
      await client.query(
        `INSERT INTO in_app_notifications (recipient_id, title, message, category, action_url)
         VALUES ($1, 'Investment Confirmed', 'You have successfully committed ' || $2 || ' to Opportunity #' || $3, 'INVESTMENT', '/lender/commitments');`,
        [
          params.lenderId.toString(),
          Money.toRupeesString(params.amountPaise),
          listing.anonymized_borrower_code,
        ]
      );

      return {
        success: true,
        allocationId: subledgerAlloc.allocationId,
        listingId: params.listingId,
        loanId: BigInt(listing.loan_id),
        lenderId: params.lenderId,
        committedAmountPaise: params.amountPaise,
        remainingListingCapacityPaise: newRemaining,
        isListingFullyFunded: isFullyFunded,
        consentUuid,
        timestamp: new Date().toISOString(),
      };
    } finally {
      if (lockListingToken) {
        await RedisService.releaseLock(lockListingResource, lockListingToken);
      }
      if (lockExposureToken) {
        await RedisService.releaseLock(lockExposureResource, lockExposureToken);
      }
    }
  }

  /**
   * Paragraph 40(1)(i) Borrower Identity Disclosure & Privacy Control
   * Discloses borrower identity ONLY to committed lenders who hold active allocations on this loan
   * AND where the borrower has recorded explicit consent for BORROWER_IDENTITY_DISCLOSURE.
   * All access is strictly audited into borrower_identity_access_logs.
   */
  public static async getDisclosedBorrowerIdentity(
    listingId: bigint,
    lenderId: bigint,
    accessMeta: { ipAddress: string; userAgent: string; authenticatedActor?: string },
    db?: any
  ): Promise<{
    borrowerId: string;
    anonymizedCode: string;
    fullName: string;
    cityTier: string;
    industry: string;
    incomeBracket: string;
    riskGrade: string;
    creditScore: number;
    disclosedAt: string;
    accessLogged: boolean;
  }> {
    const client = db || (await PostgresConnectionManager.getClient());
    const actor = accessMeta.authenticatedActor || `lender:${lenderId}`;

    // 1. Fetch listing and loan
    const listingRes = await client.query(
      `SELECT m.*, l.borrower_id FROM marketplace_listings m
       JOIN loans l ON l.id = m.loan_id
       WHERE m.id = $1;`,
      [listingId.toString()]
    );
    if (listingRes.rows.length === 0) {
      throw new Error(`Listing ${listingId} not found`);
    }
    const listing = listingRes.rows[0];
    const borrowerId = listing.borrower_id;

    // 2. Verify lender holds an active allocation on this loan
    const allocRes = await client.query(
      `SELECT id, slice_amount_paise FROM loan_allocations
       WHERE loan_id = $1 AND lender_id = $2 AND allocation_status NOT IN ('CANCELLED', 'REJECTED');`,
      [listing.loan_id.toString(), lenderId.toString()]
    );
    if (allocRes.rows.length === 0) {
      // Audit rejected unauthorized access
      await client.query(
        `INSERT INTO borrower_identity_access_logs (
          lender_id, borrower_id, loan_id, authenticated_actor, access_type, access_status, rejection_reason, purpose, consent_reference, ip_address, user_agent
        ) VALUES ($1, $2, $3, $4, 'COMMITTED_LENDER_DISCLOSURE', 'REJECTED_NO_ALLOCATION', $5, 'BORROWER_IDENTITY_DISCLOSURE', NULL, $6, $7);`,
        [
          lenderId.toString(),
          borrowerId.toString(),
          listing.loan_id.toString(),
          actor,
          'Access Denied (RBI Paragraph 40(1)(i)): Lender does not hold an active allocation on this loan.',
          accessMeta.ipAddress,
          accessMeta.userAgent,
        ]
      );
      throw new Error(
        `Access Denied (RBI Paragraph 40(1)(i)): Borrower identity is only disclosed to committed lenders who hold active allocations on this loan.`
      );
    }

    // 3. Verify borrower has active GRANTED consent for BORROWER_IDENTITY_DISCLOSURE
    // Evaluates latest consent state to strictly enforce WITHDRAWN, REVOKED, or SUPERSEDED states
    const consentRes = await client.query(
      `SELECT id, status FROM customer_consent_records
       WHERE participant_id = $1 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE'
       ORDER BY created_at DESC, id DESC LIMIT 1;`,
      [borrowerId.toString()]
    );
    const activeConsent = consentRes.rows.length > 0 && consentRes.rows[0].status === 'GRANTED' ? consentRes.rows[0] : null;

    if (!activeConsent) {
      const reasonDetail = consentRes.rows.length === 0
        ? 'No consent record exists for BORROWER_IDENTITY_DISCLOSURE'
        : `Consent for BORROWER_IDENTITY_DISCLOSURE is ${consentRes.rows[0].status}`;

      // Audit rejected access due to lack of valid affirmative consent
      await client.query(
        `INSERT INTO borrower_identity_access_logs (
          lender_id, borrower_id, loan_id, authenticated_actor, access_type, access_status, rejection_reason, purpose, consent_reference, ip_address, user_agent
        ) VALUES ($1, $2, $3, $4, 'COMMITTED_LENDER_DISCLOSURE', 'REJECTED_NO_CONSENT', $5, 'BORROWER_IDENTITY_DISCLOSURE', NULL, $6, $7);`,
        [
          lenderId.toString(),
          borrowerId.toString(),
          listing.loan_id.toString(),
          actor,
          `Access Denied (DPDP / Privacy): ${reasonDetail}`,
          accessMeta.ipAddress,
          accessMeta.userAgent,
        ]
      );
      throw new Error(
        `Access Denied (DPDP / Privacy): Borrower has not granted explicit consent for identity disclosure.`
      );
    }

    // 4. Record successful audit log
    await client.query(
      `INSERT INTO borrower_identity_access_logs (
        lender_id, borrower_id, loan_id, authenticated_actor, access_type, access_status, rejection_reason, purpose, consent_reference, ip_address, user_agent
      ) VALUES ($1, $2, $3, $4, 'COMMITTED_LENDER_DISCLOSURE', 'GRANTED', NULL, 'BORROWER_IDENTITY_DISCLOSURE', $5, $6, $7);`,
      [
        lenderId.toString(),
        borrowerId.toString(),
        listing.loan_id.toString(),
        actor,
        `CONSENT_${activeConsent.id}`,
        accessMeta.ipAddress,
        accessMeta.userAgent,
      ]
    );

    // 5. Fetch Borrower Details
    const borrowerRes = await client.query(
      `SELECT bp.employment_type,
              bp.bureau_score, cp.first_name, cp.last_name
       FROM borrower_profiles bp
       LEFT JOIN customer_profiles cp ON cp.participant_id = bp.participant_id
       WHERE bp.participant_id = $1;`,
      [borrowerId.toString()]
    );

    const b = borrowerRes.rows[0] || {};
    const fullName = b.first_name && b.last_name
      ? `${b.first_name} ${b.last_name}`.trim()
      : `Borrower ${borrowerId}`;

    return {
      borrowerId: borrowerId.toString(),
      anonymizedCode: listing.anonymized_borrower_code,
      fullName,
      cityTier: listing.borrower_city_tier,
      industry: listing.borrower_industry,
      incomeBracket: listing.borrower_income_bracket,
      riskGrade: listing.risk_grade,
      creditScore: listing.credit_score,
      disclosedAt: new Date().toISOString(),
      accessLogged: true,
    };
  }

  /**
   * Computes authentic Model A funding progress for a borrower's marketplace listings.
   * Uses integer paise arithmetic from confirmed loan_allocations only;
   * strictly excludes PENDING_APPROVAL and CANCELLED pledges.
   */
  public static async getBorrowerFundingProgress(
    borrowerId: bigint,
    db?: any
  ): Promise<
    Array<{
      listingId: string;
      loanId: string;
      applicationId: string;
      status: string;
      interestRateBps: number;
      tenureMonths: number;
      targetPrincipalPaise: string;
      committedPrincipalPaise: string;
      remainingPrincipalPaise: string;
      fundingPercent: number;
      committedLenderCount: number;
      unapprovedPledgeCount: number;
    }>
  > {
    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(
      `SELECT
         ml.id AS listing_id,
         ml.loan_id,
         ml.application_id,
         ml.status,
         ml.interest_rate_bps,
         ml.tenure_months,
         ml.target_principal_paise,
         COALESCE(SUM(CASE
           WHEN la.allocation_status IN ('APPROVED_BY_LENDER', 'ESIGNED', 'DISBURSED')
           THEN la.slice_amount_paise ELSE 0 END), 0)::bigint AS committed_principal_paise,
         COUNT(DISTINCT CASE
           WHEN la.allocation_status IN ('APPROVED_BY_LENDER', 'ESIGNED', 'DISBURSED')
           THEN la.lender_id ELSE NULL END)::int AS committed_lender_count,
         COUNT(CASE
           WHEN la.allocation_status = 'PENDING_APPROVAL'
           THEN 1 ELSE NULL END)::int AS unapproved_pledge_count
       FROM marketplace_listings ml
       JOIN loans l ON l.id = ml.loan_id
       LEFT JOIN loan_allocations la ON la.loan_id = ml.loan_id
       WHERE l.borrower_id = $1
       GROUP BY ml.id, ml.loan_id, ml.application_id, ml.status, ml.interest_rate_bps, ml.tenure_months, ml.target_principal_paise, ml.published_at
       ORDER BY ml.published_at DESC NULLS LAST, ml.id DESC;`,
      [borrowerId.toString()]
    );

    return res.rows.map((row: any) => {
      const target = BigInt(row.target_principal_paise || 0);
      const committed = BigInt(row.committed_principal_paise || 0);
      const remaining = target > committed ? target - committed : 0n;
      const fundingPercent = target > 0n ? Number((committed * 10000n) / target) / 100 : 0;

      return {
        listingId: row.listing_id.toString(),
        loanId: row.loan_id.toString(),
        applicationId: row.application_id.toString(),
        status: row.status,
        interestRateBps: Number(row.interest_rate_bps || 0),
        tenureMonths: Number(row.tenure_months || 0),
        targetPrincipalPaise: target.toString(),
        committedPrincipalPaise: committed.toString(),
        remainingPrincipalPaise: remaining.toString(),
        fundingPercent: Math.min(100, fundingPercent),
        committedLenderCount: Number(row.committed_lender_count || 0),
        unapprovedPledgeCount: Number(row.unapproved_pledge_count || 0),
      };
    });
  }

  // ===========================================================================
  // PHASE 21: MARKETPLACE LISTING LIFECYCLE & OPPORTUNITY DISCOVERY (MODEL A)
  // ===========================================================================

  /**
   * Escapes SQL LIKE / ILIKE special pattern characters (%, _, \) to prevent pattern injection
   */
  public static escapeSqlWildcards(input: string): string {
    return input.replace(/[\\%_]/g, '\\$&');
  }

  /**
   * Evaluates the 6 mandatory eligibility gates for listing publication:
   * Gate 1: Loan Request Exists and is in APPROVED_FOR_NEXT_STAGE
   * Gate 2: No active duplicate marketplace listing for this loan request
   * Gate 3: Borrower KYC verified
   * Gate 4: Borrower Bank Account verified
   * Gate 5: Statutory Aggregate Borrower P2P Cap (₹10,00,000 ceiling - RBI Para 27)
   * Gate 6: Statutory Maximum Tenure (36 months - RBI Para 29)
   */
  public static async evaluateListingEligibility(
    loanRequestId: string,
    db?: any
  ): Promise<ListingEligibilityResult> {
    const client = db || (await PostgresConnectionManager.getClient());

    // 1. Fetch loan request
    const reqRes = await client.query(
      `SELECT lr.*, u.role as user_role, u.email_verified
       FROM borrower_loan_requests lr
       JOIN auth_users u ON u.id = lr.auth_user_id
       WHERE lr.id = $1;`,
      [loanRequestId]
    );

    if (reqRes.rows.length === 0) {
      return {
        eligible: false,
        loanRequestId,
        authUserId: 0,
        requestedAmountPaise: 0n,
        requestedTenureMonths: 0,
        loanPurpose: 'UNKNOWN',
        gateResults: [
          {
            gateId: 'GATE-STATUS-001',
            name: 'Loan Request Existence & Status',
            passed: false,
            reason: `Loan request with ID ${loanRequestId} not found.`,
          },
        ],
        failureReasons: [`Loan request with ID ${loanRequestId} not found.`],
      };
    }

    const req = reqRes.rows[0];
    const authUserId = Number(req.auth_user_id);
    const requestedAmountPaise = BigInt(req.requested_amount_paise);
    const requestedTenureMonths = Number(req.requested_tenure_months);
    const loanPurpose = req.loan_purpose || 'General';

    const gateResults: ListingEligibilityResult['gateResults'] = [];
    const failureReasons: string[] = [];

    // Gate 1: Request Status must be APPROVED_FOR_NEXT_STAGE
    const isApproved = req.status === 'APPROVED_FOR_NEXT_STAGE';
    gateResults.push({
      gateId: 'GATE-STATUS-001',
      name: 'Loan Request Approval Status',
      passed: isApproved,
      reason: isApproved
        ? 'Loan request has completed Operations Maker-Checker review and is APPROVED_FOR_NEXT_STAGE.'
        : `Loan request is currently in '${req.status}' status. Only APPROVED_FOR_NEXT_STAGE requests can be listed on the marketplace.`,
    });
    if (!isApproved) {
      failureReasons.push(`Loan request status '${req.status}' is not eligible for listing publication.`);
    }

    // Gate 2: No active duplicate marketplace listing
    const existingListingRes = await client.query(
      `SELECT id, status FROM marketplace_listings
       WHERE loan_request_id = $1 AND status NOT IN ('REJECTED', 'WITHDRAWN', 'EXPIRED');`,
      [loanRequestId]
    );
    const hasDuplicate = existingListingRes.rows.length > 0;
    const existingListing = existingListingRes.rows[0];
    gateResults.push({
      gateId: 'GATE-DUPLICATE-001',
      name: 'Active Marketplace Listing Exclusivity',
      passed: !hasDuplicate,
      reason: !hasDuplicate
        ? 'No active duplicate marketplace listing found for this loan request.'
        : `A marketplace listing (#${existingListing.id}) already exists in status '${existingListing.status}'.`,
    });
    if (hasDuplicate) {
      failureReasons.push(`An active or pending marketplace listing already exists (Status: ${existingListing.status}).`);
    }

    // Gate 3: KYC Verification Status
    const casesRes = await client.query(
      `SELECT verification_type, status FROM verification_cases WHERE auth_user_id = $1;`,
      [authUserId]
    );
    const panVerified = casesRes.rows.some(
      (r: any) =>
        (r.verification_type === 'PAN' || r.verification_type === 'CKYC' || r.verification_type === 'AADHAAR_OFFLINE') &&
        r.status === 'VERIFIED'
    );
    const onbRes = await client.query(
      `SELECT state FROM onboarding_progress WHERE auth_user_id = $1;`,
      [authUserId]
    );
    const onbState = onbRes.rows[0]?.state;
    const isKycVerified =
      panVerified ||
      onbState === 'KYC_VERIFIED' ||
      onbState === 'BANK_VERIFIED' ||
      onbState === 'UNDERWRITING_PENDING' ||
      onbState === 'APPROVED';

    gateResults.push({
      gateId: 'GATE-KYC-001',
      name: 'Borrower KYC Verification',
      passed: isKycVerified,
      reason: isKycVerified
        ? 'Borrower identity verified under RBI KYC Master Directions.'
        : 'Borrower KYC verification is incomplete or unverified.',
    });
    if (!isKycVerified) {
      failureReasons.push('Borrower identity verification (KYC) required prior to listing.');
    }

    // Gate 4: Bank Account Verification
    const bankVerified = casesRes.rows.some(
      (r: any) => r.verification_type === 'BANK_ACCOUNT' && r.status === 'VERIFIED'
    );
    const isBankVerified =
      bankVerified ||
      onbState === 'BANK_VERIFIED' ||
      onbState === 'UNDERWRITING_PENDING' ||
      onbState === 'APPROVED';

    gateResults.push({
      gateId: 'GATE-BANK-001',
      name: 'Disbursement Bank Account Verification',
      passed: isBankVerified,
      reason: isBankVerified
        ? 'Borrower bank account verified for repayment and disbursement routing.'
        : 'Borrower bank account ownership verification (penny-drop validation) required.',
    });
    if (!isBankVerified) {
      failureReasons.push('Verified bank account required for marketplace listing.');
    }

    // Gate 5: Statutory Aggregate Borrower P2P Cap (₹10,00,000 / 100,000,000 paise - RBI Para 27)
    const exposureSummary = await BorrowerLoanRequestService.getBorrowerAggregateP2pExposure(
      authUserId,
      loanRequestId,
      0n,
      client
    );
    const totalExposureWithLoan =
      exposureSummary.declaredOtherP2pExposurePaise +
      exposureSummary.onPlatformActiveLoansPaise +
      exposureSummary.onPlatformActiveRequestsPaise +
      requestedAmountPaise;
    const withinStatutoryCap = totalExposureWithLoan <= 100000000n;

    gateResults.push({
      gateId: 'GATE-CAP-001',
      name: 'Statutory Aggregate Borrower Exposure Cap (RBI Para 27)',
      passed: withinStatutoryCap,
      reason: withinStatutoryCap
        ? `Aggregate P2P borrower exposure across all platforms is ${Money.toRupeesString(totalExposureWithLoan)}, within statutory limit of ₹10,00,000.`
        : `Aggregate P2P borrower exposure (${Money.toRupeesString(totalExposureWithLoan)}) exceeds RBI statutory ceiling of ₹10,00,000.`,
    });
    if (!withinStatutoryCap) {
      failureReasons.push(
        `Statutory aggregate P2P borrowing cap of ₹10,00,000 exceeded (Current total: ${Money.toRupeesString(totalExposureWithLoan)}).`
      );
    }

    // Gate 6: Statutory Maximum Tenure (36 months - RBI Para 29)
    const withinTenureCap = requestedTenureMonths > 0 && requestedTenureMonths <= 36;
    gateResults.push({
      gateId: 'GATE-TENURE-001',
      name: 'Statutory Maximum Loan Tenure Cap (RBI Para 29)',
      passed: withinTenureCap,
      reason: withinTenureCap
        ? `Requested tenure of ${requestedTenureMonths} months is within statutory limit of 36 months.`
        : `Requested tenure of ${requestedTenureMonths} months exceeds RBI statutory maximum of 36 months.`,
    });
    if (!withinTenureCap) {
      failureReasons.push(`Tenure of ${requestedTenureMonths} months exceeds RBI statutory limit of 36 months.`);
    }

    // Gate 7 (F65-28): a real underwriting assessment with an internal score must exist. Lenders are
    // shown this score; the platform never substitutes a default.
    const latestAssessment = (await client.query(
      `SELECT id, internal_score FROM underwriting_assessments WHERE auth_user_id = $1 AND is_latest = true ORDER BY created_at DESC LIMIT 1;`,
      [authUserId]
    )).rows[0];
    const hasAssessment = !!latestAssessment && latestAssessment.internal_score !== null && latestAssessment.internal_score !== undefined;
    gateResults.push({
      gateId: 'GATE-UW-001',
      name: 'Completed Underwriting Assessment (internal score)',
      passed: hasAssessment,
      reason: hasAssessment
        ? 'A completed underwriting assessment with an internal score exists for this borrower.'
        : 'No completed underwriting assessment with an internal score exists; the listing cannot show lenders a credit assessment.',
    });
    if (!hasAssessment) {
      failureReasons.push('Completed underwriting assessment (with internal score) required before listing.');
    }

    const eligible = gateResults.every((g) => g.passed);

    return {
      eligible,
      loanRequestId,
      authUserId,
      requestedAmountPaise,
      requestedTenureMonths,
      loanPurpose,
      existingListingId: existingListing?.id ? existingListing.id.toString() : undefined,
      existingListingStatus: existingListing?.status,
      gateResults,
      failureReasons,
    };
  }

  /**
   * Creates a marketplace listing from an approved borrower loan request.
   * Staged as PENDING_LISTING_REVIEW for Operations Maker review.
   */
  public static async createListingFromLoanRequest(
    params: CreateListingFromRequestParams,
    db?: any
  ): Promise<MarketplaceListingSummary> {
    const client = db || (await PostgresConnectionManager.getClient());

    // 1. Verify caller authorization (Operations or Admin)
    const allowedRoles = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'SUPER_ADMIN'];
    if (!allowedRoles.includes(params.actorRole)) {
      throw new Error(`Unauthorized: Role '${params.actorRole}' is not permitted to create marketplace listings.`);
    }

    // 2. Evaluate eligibility gates
    const eligibility = await this.evaluateListingEligibility(params.loanRequestId, client);
    if (!eligibility.eligible) {
      throw new Error(
        `Cannot create marketplace listing: Eligibility checks failed: ${eligibility.failureReasons.join('; ')}`
      );
    }

    // 3. Fetch full loan request, borrower financial profile, and underwriting assessment
    const reqRes = await client.query(
      `SELECT * FROM borrower_loan_requests WHERE id = $1;`,
      [params.loanRequestId]
    );
    const req = reqRes.rows[0];
    await assertNewBusinessAllowed(client, { authUserId: req.auth_user_id }, 'STAFF');

    const profRes = await client.query(
      `SELECT * FROM borrower_financial_profiles WHERE auth_user_id = $1 ORDER BY created_at DESC LIMIT 1;`,
      [eligibility.authUserId]
    );
    const finProfile = profRes.rows[0];

    const uwRes = await client.query(
      `SELECT * FROM underwriting_assessments WHERE auth_user_id = $1 AND is_latest = true ORDER BY created_at DESC LIMIT 1;`,
      [eligibility.authUserId]
    );
    const uwAssessment = uwRes.rows[0];

    // 4. Derive anonymized attributes with zero PII
    const pseudonym = SecurityCrypto.generateBorrowerPseudonym();
    // Phase 90: city and industry are shown only when someone recorded them. The loan purpose is not an industry.
    const cityTier = params.options?.borrowerCityTier || null;
    const rawIndustry = finProfile?.occupation_category || finProfile?.employer_name || null;
    const industry = params.options?.borrowerIndustry || (rawIndustry ? mapOccupationToIndustry(rawIndustry) : null);
    // F65-28: fail closed — the eligibility gate already requires this; re-checked inside the transaction.
    if (!uwAssessment || uwAssessment.internal_score === null || uwAssessment.internal_score === undefined) {
      throw new Error('UNDERWRITING_ASSESSMENT_REQUIRED: no completed underwriting assessment with an internal score; the listing cannot be created.');
    }
    // Phase 90: the band comes from the checked income when staff confirmed one, else from what the borrower declared,
    // and the listing keeps which of the two it was.
    const income = await loadIncomeState(client, req.borrower_id ?? (await participantIdForUser(client, eligibility.authUserId)));
    const monthlyIncome = income?.verifiedPaise ?? BigInt(finProfile?.net_monthly_income_paise ?? income?.declaredPaise ?? 0);
    const incomeBracket = monthlyIncome > 0n ? mapIncomeToBracket(monthlyIncome) : null;
    const incomeBasis: IncomeDisclosureBasis | null = incomeBracket ? (income?.verified ? 'DOCUMENTS_CHECKED' : 'DECLARED') : null;

    // Score and Risk Category
    const internalScore = Number(uwAssessment.internal_score);
    // Phase 71: grade and rate from the versioned (draft) pricing policy.
    const priced = priceForScore(internalScore);
    const riskGrade = priced.grade;
    const indicativeInterestRateBps = priced.interestRateBps;

    const allowedRiskCategories = new Set([
      'LOW_RISK',
      'MODERATE_RISK',
      'HIGH_RISK',
      'GRADE_A',
      'GRADE_B',
      'GRADE_C',
      'GRADE_D',
    ]);
    const rawRisk = String(uwAssessment?.risk_classification || '').toUpperCase().trim();
    const normalizedRisk = rawRisk === 'MEDIUM_RISK' ? 'MODERATE_RISK' : rawRisk;
    const riskCategory = allowedRiskCategories.has(normalizedRisk)
      ? normalizedRisk
      : riskGrade === 'GRADE_A'
      ? 'LOW_RISK'
      : riskGrade === 'GRADE_B'
      ? 'MODERATE_RISK'
      : 'HIGH_RISK';
    const principalPaise = eligibility.requestedAmountPaise;
    const tenureMonths = eligibility.requestedTenureMonths;
    // APR from the fees actually charged (platform fee + GST), not an invented markup.
    const aprBps = aprBpsFor(principalPaise, indicativeInterestRateBps, tenureMonths);
    const listingUuid = SecurityCrypto.generatePublicUuid();

    const minSlicePaise = 50000n;
    const maxSlicePaise = principalPaise > 5000000n ? 5000000n : principalPaise;

    // 5. Insert listing staged as PENDING_LISTING_REVIEW
    const insertRes = await client.query(
      `INSERT INTO marketplace_listings (
        listing_uuid, loan_request_id, auth_user_id, borrower_id, underwriting_assessment_id,
        anonymized_borrower_code, borrower_city_tier, borrower_industry, borrower_income_bracket,
        risk_grade, credit_score, purpose_category, risk_category, internal_score,
        target_principal_paise, funded_principal_paise, remaining_principal_paise,
        tenure_months, interest_rate_bps, indicative_interest_rate_bps, apr_bps,
        min_investment_slice_paise, max_investment_slice_paise,
        status, maker_user_id, maker_notes, maker_submitted_at, listing_version
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, $11, $12, $13, $14,
        $15, 0, $15,
        $16, $17, $17, $18,
        $19, $20,
        'PENDING_LISTING_REVIEW', $21, $22, CURRENT_TIMESTAMP, 1
      )
      RETURNING *;`,
      [
        listingUuid,
        params.loanRequestId,
        eligibility.authUserId,
        req.borrower_id || null,
        uwAssessment.id,
        pseudonym,
        cityTier,
        industry,
        incomeBracket,
        riskGrade,
        internalScore,
        req.loan_purpose || 'General Personal Loan',
        riskCategory,
        internalScore,
        principalPaise.toString(),
        tenureMonths,
        indicativeInterestRateBps,
        aprBps,
        minSlicePaise.toString(),
        maxSlicePaise.toString(),
        params.actorUserId,
        // No automatic text: the maker's own note, or nothing (the listing then still needs a maker review).
        params.options?.notes?.trim() || null,
      ]
    );

    const listing = insertRes.rows[0];
    if (income?.schemaReady) {
      await client.query(`UPDATE marketplace_listings SET borrower_income_basis = $2 WHERE id = $1;`, [listing.id.toString(), incomeBasis]);
    }

    // 6. Record state history
    await client.query(
      `INSERT INTO listing_state_history (
        listing_id, loan_request_id, previous_status, new_status, actor_type, actor_id, reason
      ) VALUES ($1, $2, 'DRAFT', 'PENDING_LISTING_REVIEW', 'OPERATIONS', $3, $4);`,
      [
        listing.id.toString(),
        params.loanRequestId,
        params.actorUserId.toString(),
        `Staged from approved borrower loan request for Operations Maker review; pricing policy ${PRICING_POLICY_VERSION} (draft, pending board approval)`,
      ]
    );

    return this.mapRowToListing(listing);
  }

  /**
   * Submits Operations Maker review for a staged listing
   */
  public static async submitListingMakerReview(
    params: {
      listingId: bigint | string;
      makerUserId: number;
      makerRole: string;
      recommendation: 'APPROVE' | 'DECLINE';
      notes?: string;
    },
    db?: any
  ): Promise<any> {
    const client = db || (await PostgresConnectionManager.getClient());
    const allowedRoles = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'SUPER_ADMIN'];
    if (!allowedRoles.includes(params.makerRole)) {
      throw new Error(`Unauthorized: Role '${params.makerRole}' cannot perform Operations Maker review.`);
    }

    const res = await client.query(`SELECT * FROM marketplace_listings WHERE id = $1;`, [
      params.listingId.toString(),
    ]);
    if (res.rows.length === 0) throw new Error(`Listing ${params.listingId} not found`);

    const listing = res.rows[0];
    if (listing.status !== 'PENDING_LISTING_REVIEW') {
      throw new Error(
        `Listing is in '${listing.status}' status. Only PENDING_LISTING_REVIEW listings can undergo Maker review.`
      );
    }

    await client.query(
      `UPDATE marketplace_listings
       SET maker_user_id = $1, maker_notes = $2, maker_submitted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3;`,
      [params.makerUserId, params.notes || null, params.listingId.toString()]
    );

    await client.query(
      `INSERT INTO listing_state_history (
        listing_id, loan_request_id, previous_status, new_status, actor_type, actor_id, reason
      ) VALUES ($1, $2, 'PENDING_LISTING_REVIEW', 'PENDING_LISTING_REVIEW', 'OPERATIONS', $3, $4);`,
      [
        listing.id.toString(),
        listing.loan_request_id,
        params.makerUserId.toString(),
        `Maker review submitted: recommendation=${params.recommendation}; notes=${params.notes || 'None'}`,
      ]
    );

    return {
      listingId: listing.id.toString(),
      status: listing.status,
      makerUserId: params.makerUserId,
      recommendation: params.recommendation,
    };
  }

  /**
   * Submits Operations Checker final decision for a listing (Segregation of Duties: Maker != Checker)
   */
  public static async submitListingCheckerDecision(
    params: {
      listingId: bigint | string;
      checkerUserId: number;
      checkerRole: string;
      decision: 'PUBLISH' | 'REJECT';
      notes?: string;
      rejectionReason?: string;
    },
    db?: any
  ): Promise<any> {
    const client = db || (await PostgresConnectionManager.getClient());
    const allowedRoles = ['ADMIN', 'OPERATIONS', 'OPERATIONS_CHECKER', 'SUPER_ADMIN'];
    if (!allowedRoles.includes(params.checkerRole)) {
      throw new Error(`Unauthorized: Role '${params.checkerRole}' cannot perform Operations Checker decision.`);
    }

    const res = await client.query(`SELECT * FROM marketplace_listings WHERE id = $1;`, [
      params.listingId.toString(),
    ]);
    if (res.rows.length === 0) throw new Error(`Listing ${params.listingId} not found`);

    const listing = res.rows[0];
    if (listing.status !== 'PENDING_LISTING_REVIEW') {
      throw new Error(
        `Listing is in '${listing.status}' status. Only PENDING_LISTING_REVIEW listings can undergo Checker review.`
      );
    }

    // Segregation of Duties / Anti-Self-Review: Maker != Checker
    if (listing.maker_user_id && Number(listing.maker_user_id) === params.checkerUserId) {
      throw new Error(
        'Segregation of Duties Violation: Maker and Checker cannot be the same user. Operations dual control strictly requires independent review.'
      );
    }

    if (params.decision === 'PUBLISH') {
      await assertListingBorrowerAllowed(client, params.listingId, 'STAFF');
      // Phase 74: funding window from the (draft) servicing policy. Unfunded listings expire at this time.
      const expiresAt = fundingDeadline(new Date(), LISTING_FUNDING_WINDOW_DAYS);
      await client.query(
        `UPDATE marketplace_listings
         SET status = 'ACTIVE',
             checker_user_id = $1,
             checker_notes = $2,
             checker_approved_at = CURRENT_TIMESTAMP,
             published_at = CURRENT_TIMESTAMP,
             published_by = $3,
             expires_at = $4,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $5;`,
        [
          params.checkerUserId,
          params.notes || null,
          params.checkerUserId.toString(),
          expiresAt.toISOString(),
          params.listingId.toString(),
        ]
      );
      if (await hasPhase74Schema(client)) {
        await client.query(
          `UPDATE marketplace_listings SET funding_window_days = $1, funding_policy_version = $2 WHERE id = $3;`,
          [LISTING_FUNDING_WINDOW_DAYS, SERVICING_POLICY_VERSION, params.listingId.toString()]
        );
      }

      await client.query(
        `INSERT INTO listing_state_history (
          listing_id, loan_request_id, previous_status, new_status, actor_type, actor_id, reason
        ) VALUES ($1, $2, 'PENDING_LISTING_REVIEW', 'ACTIVE', 'OPERATIONS', $3, $4);`,
        [
          listing.id.toString(),
          listing.loan_request_id,
          params.checkerUserId.toString(),
          `Checker approved and published listing to marketplace. Notes: ${params.notes || 'None'}`,
        ]
      );

      if (!db) await LifecycleHooks.listingPublished(listing.id);

      return {
        listingId: listing.id.toString(),
        status: 'ACTIVE',
        checkerUserId: params.checkerUserId,
        publishedAt: new Date().toISOString(),
      };
    } else {
      const rejectionReason = (params.rejectionReason || params.notes || '').trim();
      if (!rejectionReason) {
        throw new Error('REJECTION_REASON_REQUIRED: Write why this listing is rejected.');
      }
      await client.query(
        `UPDATE marketplace_listings
         SET status = 'REJECTED',
             checker_user_id = $1,
             checker_notes = $2,
             checker_approved_at = CURRENT_TIMESTAMP,
             rejection_reason = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $4;`,
        [
          params.checkerUserId,
          params.notes || null,
          rejectionReason,
          params.listingId.toString(),
        ]
      );

      await client.query(
        `INSERT INTO listing_state_history (
          listing_id, loan_request_id, previous_status, new_status, actor_type, actor_id, reason
        ) VALUES ($1, $2, 'PENDING_LISTING_REVIEW', 'REJECTED', 'OPERATIONS', $3, $4);`,
        [
          listing.id.toString(),
          listing.loan_request_id,
          params.checkerUserId.toString(),
          `Checker rejected listing publication: ${rejectionReason}`,
        ]
      );

      return {
        listingId: listing.id.toString(),
        status: 'REJECTED',
        checkerUserId: params.checkerUserId,
        rejectionReason,
      };
    }
  }

  /**
   * Pauses an active marketplace listing
   */
  public static async pauseListingById(
    listingId: bigint | string,
    actorUserId: number,
    actorRole: string,
    reason: string,
    db?: any
  ): Promise<void> {
    const allowedRoles = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'SUPER_ADMIN'];
    if (!allowedRoles.includes(actorRole)) {
      throw new Error(`Unauthorized: Role '${actorRole}' is not permitted to pause marketplace listings.`);
    }

    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(`SELECT * FROM marketplace_listings WHERE id = $1;`, [
      listingId.toString(),
    ]);
    if (res.rows.length === 0) throw new Error(`Listing ${listingId} not found`);

    const listing = res.rows[0];
    if (listing.status !== 'ACTIVE' && listing.status !== 'FUNDING_IN_PROGRESS') {
      throw new Error(`Cannot pause listing in status '${listing.status}'. Only ACTIVE listings can be paused.`);
    }

    await client.query(
      `UPDATE marketplace_listings SET status = 'PAUSED', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
      [listingId.toString()]
    );

    await client.query(
      `INSERT INTO listing_state_history (
        listing_id, loan_request_id, previous_status, new_status, actor_type, actor_id, reason
      ) VALUES ($1, $2, $3, 'PAUSED', 'OPERATIONS', $4, $5);`,
      [listingId.toString(), listing.loan_request_id, listing.status, actorUserId.toString(), reason]
    );
  }

  /**
   * Resumes a paused marketplace listing
   */
  public static async resumeListingById(
    listingId: bigint | string,
    actorUserId: number,
    actorRole: string,
    db?: any
  ): Promise<void> {
    const allowedRoles = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'SUPER_ADMIN'];
    if (!allowedRoles.includes(actorRole)) {
      throw new Error(`Unauthorized: Role '${actorRole}' is not permitted to resume marketplace listings.`);
    }

    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(`SELECT * FROM marketplace_listings WHERE id = $1;`, [
      listingId.toString(),
    ]);
    if (res.rows.length === 0) throw new Error(`Listing ${listingId} not found`);
    await assertListingBorrowerAllowed(client, listingId, 'STAFF');

    const listing = res.rows[0];
    if (listing.status !== 'PAUSED') {
      throw new Error(`Cannot resume listing in status '${listing.status}'. Only PAUSED listings can be resumed.`);
    }

    const funded = BigInt(listing.funded_principal_paise || 0);
    const target = BigInt(listing.target_principal_paise);
    const nextStatus = funded >= target ? 'FULLY_FUNDED' : 'ACTIVE';

    await client.query(
      `UPDATE marketplace_listings SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
      [nextStatus, listingId.toString()]
    );

    await client.query(
      `INSERT INTO listing_state_history (
        listing_id, loan_request_id, previous_status, new_status, actor_type, actor_id, reason
      ) VALUES ($1, $2, 'PAUSED', $3, 'OPERATIONS', $4, 'Listing resumed by operations manager');`,
      [listingId.toString(), listing.loan_request_id, nextStatus, actorUserId.toString()]
    );
  }

  /**
   * Allows borrower to voluntarily withdraw their own listing
   */
  public static async withdrawListingById(
    listingId: bigint | string,
    borrowerUserId: number,
    reason: string,
    db?: any
  ): Promise<void> {
    if (!db) {
      // Locked while it is checked and changed, so a lender cannot commit in between.
      const pool = await PostgresConnectionManager.getClient();
      if (pool.withTransaction) return pool.withTransaction((tx: any) => this.withdrawListingById(listingId, borrowerUserId, reason, tx));
      db = pool;
    }
    const client = db;
    const res = await client.query(`SELECT * FROM marketplace_listings WHERE id = $1 FOR UPDATE;`, [
      listingId.toString(),
    ]);
    if (res.rows.length === 0) throw new Error(`Listing ${listingId} not found`);

    const listing = res.rows[0];

    // Verify ownership
    if (Number(listing.auth_user_id) !== borrowerUserId) {
      throw new Error(`Forbidden: Borrower cannot withdraw a listing that does not belong to them.`);
    }

    // Must be in withdrawable state
    if (
      listing.status !== 'PENDING_LISTING_REVIEW' &&
      listing.status !== 'ACTIVE' &&
      listing.status !== 'PAUSED'
    ) {
      throw new Error(`Cannot withdraw listing in '${listing.status}' status.`);
    }

    const funded = BigInt(listing.funded_principal_paise || 0);
    if (funded > 0n) {
      throw new Error(`Cannot withdraw listing with committed lender funds. Please contact operations.`);
    }

    await client.query(
      `UPDATE marketplace_listings
       SET status = 'WITHDRAWN', withdrawn_reason = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2;`,
      [reason, listingId.toString()]
    );

    await client.query(
      `INSERT INTO listing_state_history (
        listing_id, loan_request_id, previous_status, new_status, actor_type, actor_id, reason
      ) VALUES ($1, $2, $3, 'WITHDRAWN', 'BORROWER', $4, $5);`,
      [listingId.toString(), listing.loan_request_id, listing.status, borrowerUserId.toString(), reason]
    );

    // One listing per request, for good: once it is withdrawn the request is over too. Left approved, it would still
    // count towards the borrower's limit and could be neither listed again nor withdrawn.
    if (listing.loan_request_id) {
      const ended = await client.query(
        `UPDATE borrower_loan_requests SET status = 'WITHDRAWN', version = version + 1, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 AND status = 'APPROVED_FOR_NEXT_STAGE' RETURNING id;`, [listing.loan_request_id]);
      if (ended.rows.length) await BorrowerLoanRequestService.recordLifecycleEvent({
        loanRequestId: String(listing.loan_request_id), eventType: 'WITHDRAWN', actorUserId: borrowerUserId, actorRole: 'BORROWER',
        fromStatus: 'APPROVED_FOR_NEXT_STAGE', toStatus: 'WITHDRAWN', notes: reason, isInternalNotes: false,
      }, client);
    }
  }

  /**
   * Fetches marketplace opportunities for discovery (Public / Lender view)
   * Enforces zero PII, search wildcard escaping, sorting whitelist, and statutory warnings
   */
  public static async getOpportunityDiscovery(
    filters?: MarketplaceDiscoveryFilter,
    db?: any
  ): Promise<MarketplaceDiscoveryPageResult> {
    const client = db || (await PostgresConnectionManager.getClient());

    let sqlWhere = ` WHERE status IN ('ACTIVE', 'FUNDING_IN_PROGRESS')`;
    const params: any[] = [];

    if (filters?.minAmountPaise !== undefined) {
      params.push(filters.minAmountPaise.toString());
      sqlWhere += ` AND target_principal_paise >= $${params.length}`;
    }
    if (filters?.maxAmountPaise !== undefined) {
      params.push(filters.maxAmountPaise.toString());
      sqlWhere += ` AND target_principal_paise <= $${params.length}`;
    }
    if (filters?.minTenureMonths !== undefined) {
      params.push(filters.minTenureMonths);
      sqlWhere += ` AND tenure_months >= $${params.length}`;
    }
    if (filters?.maxTenureMonths !== undefined) {
      params.push(filters.maxTenureMonths);
      sqlWhere += ` AND tenure_months <= $${params.length}`;
    }
    if (filters?.minInterestRateBps !== undefined) {
      params.push(filters.minInterestRateBps);
      sqlWhere += ` AND interest_rate_bps >= $${params.length}`;
    }
    if (filters?.maxInterestRateBps !== undefined) {
      params.push(filters.maxInterestRateBps);
      sqlWhere += ` AND interest_rate_bps <= $${params.length}`;
    }
    if (filters?.riskGrade) {
      params.push(filters.riskGrade);
      // F65-36: older-route listings qualify only through their genuine underwriting evaluation grade.
      sqlWhere += ` AND ((underwriting_assessment_id IS NOT NULL AND risk_grade = $${params.length})
        OR (underwriting_assessment_id IS NULL AND application_id IS NOT NULL AND EXISTS (
              SELECT 1 FROM underwriting_evaluations ue
               WHERE ue.application_id = marketplace_listings.application_id
                 AND ue.assigned_risk_grade = $${params.length})))`;
    }
    if (filters?.riskCategory) {
      params.push(filters.riskCategory);
      sqlWhere += ` AND risk_category = $${params.length}`;
    }
    if (filters?.purposeCategory) {
      params.push(filters.purposeCategory);
      sqlWhere += ` AND purpose_category = $${params.length}`;
    }
    if (filters?.incomeBracket) {
      params.push(filters.incomeBracket);
      // Only assessed listings carry a real income band (see assessmentView).
      sqlWhere += ` AND underwriting_assessment_id IS NOT NULL AND borrower_income_bracket = $${params.length}`;
    }
    const fundedPctSql = `(CASE WHEN target_principal_paise > 0 THEN (COALESCE(funded_principal_paise, 0) * 100.0 / target_principal_paise) ELSE 0 END)`;
    if (filters?.minFundingPct !== undefined && Number.isFinite(filters.minFundingPct)) {
      params.push(Math.max(0, Math.min(100, filters.minFundingPct)));
      sqlWhere += ` AND ${fundedPctSql} >= $${params.length}`;
    }
    if (filters?.maxFundingPct !== undefined && Number.isFinite(filters.maxFundingPct)) {
      params.push(Math.max(0, Math.min(100, filters.maxFundingPct)));
      sqlWhere += ` AND ${fundedPctSql} <= $${params.length}`;
    }
    if (filters?.search && filters.search.trim()) {
      const escaped = this.escapeSqlWildcards(filters.search.trim());
      params.push(`%${escaped}%`);
      sqlWhere += ` AND (
        anonymized_borrower_code ILIKE $${params.length}
        OR borrower_industry ILIKE $${params.length}
        OR purpose_category ILIKE $${params.length}
      )`;
    }

    // Count total matching listings
    const countRes = await client.query(
      `SELECT COUNT(*) as total FROM marketplace_listings ${sqlWhere};`,
      params
    );
    const total = Number(countRes.rows[0]?.total || 0);

    // Sorting
    const sortFieldMap: Record<string, string> = {
      created_at: 'created_at',
      interest_rate_bps: 'interest_rate_bps',
      tenure_months: 'tenure_months',
      target_principal_paise: 'target_principal_paise',
      funding_pct: fundedPctSql,
      internal_score: 'internal_score',
    };
    const sortField =
      filters?.sortBy && sortFieldMap[filters.sortBy] ? sortFieldMap[filters.sortBy] : 'created_at';
    const sortOrder = filters?.sortOrder?.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    // Pagination
    const page = Math.max(1, filters?.page || 1);
    const limit = Math.min(50, Math.max(1, filters?.limit || 12));
    const offset = (page - 1) * limit;

    const dataParams = [...params, limit, offset];
    const dataSql = `
      SELECT * FROM marketplace_listings
      ${sqlWhere}
      ORDER BY ${sortField} ${sortOrder} NULLS LAST, id DESC
      LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length};
    `;

    const dataRes = await client.query(dataSql, dataParams);
    const assessedDates = await loadAssessmentDates(client, dataRes.rows.map((r: any) => r.underwriting_assessment_id));
    const legacyEvaluations = await loadLegacyEvaluations(client, dataRes.rows);

    const listings: MarketplaceOpportunityDiscovery[] = dataRes.rows.map((row: any) => {
      const target = BigInt(row.target_principal_paise);
      const funded = BigInt(row.funded_principal_paise || 0);
      const remaining = BigInt(
        row.remaining_principal_paise !== null && row.remaining_principal_paise !== undefined
          ? row.remaining_principal_paise
          : target
      );
      const fundingPercentage =
        target > 0n ? Math.min(100, Number((funded * 10000n) / target) / 100) : 0;

      const assessedAt = row.underwriting_assessment_id ? assessedDates.get(String(row.underwriting_assessment_id)) ?? null : null;
      return {
        id: row.id.toString(),
        listingUuid: row.listing_uuid,
        loanRequestId: row.loan_request_id ? row.loan_request_id.toString() : null,
        anonymizedBorrowerCode: row.anonymized_borrower_code,
        borrowerCityTier: row.borrower_city_tier || null,
        borrowerIndustry: row.borrower_industry || null,
        ...assessmentView(row, assessedAt, legacyEvaluations.get(String(row.id)) ?? null),
        scoreLabel:
          row.score_label || 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE',
        purposeCategory: row.purpose_category || 'General Personal Loan',
        targetPrincipalPaise: target,
        fundedPrincipalPaise: funded,
        remainingPrincipalPaise: remaining,
        fundingPercentage,
        tenureMonths: Number(row.tenure_months),
        interestRateBps: Number(row.interest_rate_bps),
        aprBps: Number(row.apr_bps || row.interest_rate_bps + 200),
        minInvestmentSlicePaise: BigInt(row.min_investment_slice_paise || 50000),
        maxInvestmentSlicePaise: BigInt(row.max_investment_slice_paise || 5000000),
        status: row.status,
        publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
      };
    });

    return {
      listings,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      statutoryRiskWarnings: STATUTORY_RISK_WARNINGS,
    };
  }

  /**
   * Fetches single opportunity details with status-aware IDOR protection
   * - ACTIVE: visible to public/lender
   * - Non-ACTIVE: visible ONLY to owner borrower or operations
   */
  public static async getOpportunityDetails(
    listingId: bigint | string,
    authUserId?: number | null,
    userRole?: string | null,
    db?: any
  ): Promise<any> {
    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(`SELECT * FROM marketplace_listings WHERE id = $1;`, [
      listingId.toString(),
    ]);
    if (res.rows.length === 0) {
      return null;
    }

    const listing = res.rows[0];

    // Status-Aware IDOR gate:
    const isPublic = listing.status === 'ACTIVE' || listing.status === 'FUNDING_IN_PROGRESS';
    const isOwner = authUserId && Number(listing.auth_user_id) === authUserId;
    const isOps =
      userRole &&
      [
        'ADMIN',
        'OPERATIONS',
        'OPERATIONS_MAKER',
        'OPERATIONS_CHECKER',
        'SUPER_ADMIN',
        'RISK_OFFICER',
      ].includes(userRole);

    if (!isPublic && !isOwner && !isOps) {
      return null;
    }

    const target = BigInt(listing.target_principal_paise);
    const funded = BigInt(listing.funded_principal_paise || 0);
    const remaining = BigInt(
      listing.remaining_principal_paise !== null && listing.remaining_principal_paise !== undefined
        ? listing.remaining_principal_paise
        : target
    );
    const fundingPercentage =
      target > 0n ? Math.min(100, Number((funded * 10000n) / target) / 100) : 0;
    const interestBps = Number(listing.interest_rate_bps);
    const tenureMonths = Number(listing.tenure_months);

    const assessedAt = listing.underwriting_assessment_id
      ? (await loadAssessmentDates(client, [listing.underwriting_assessment_id])).get(String(listing.underwriting_assessment_id)) ?? null
      : null;
    const opportunity: MarketplaceOpportunityDiscovery = {
      id: listing.id.toString(),
      listingUuid: listing.listing_uuid,
      loanRequestId: listing.loan_request_id ? listing.loan_request_id.toString() : null,
      anonymizedBorrowerCode: listing.anonymized_borrower_code,
      borrowerCityTier: listing.borrower_city_tier || null,
      borrowerIndustry: listing.borrower_industry || null,
      ...assessmentView(listing, assessedAt, (await loadLegacyEvaluations(client, [listing])).get(String(listing.id)) ?? null),
      scoreLabel:
        listing.score_label || 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE',
      purposeCategory: listing.purpose_category || 'General Personal Loan',
      targetPrincipalPaise: target,
      fundedPrincipalPaise: funded,
      remainingPrincipalPaise: remaining,
      fundingPercentage,
      tenureMonths,
      interestRateBps: interestBps,
      aprBps: Number(listing.apr_bps || interestBps + 200),
      minInvestmentSlicePaise: BigInt(listing.min_investment_slice_paise || 50000),
      maxInvestmentSlicePaise: BigInt(listing.max_investment_slice_paise || 5000000),
      status: listing.status,
      publishedAt: listing.published_at ? new Date(listing.published_at).toISOString() : null,
      expiresAt: listing.expires_at ? new Date(listing.expires_at).toISOString() : null,
      createdAt: new Date(listing.created_at).toISOString(),
      updatedAt: new Date(listing.updated_at).toISOString(),
    };

    const effectiveLoanId = listing.loan_id ? BigInt(listing.loan_id) : (listing.id ? BigInt(listing.id) : 0n);
    const pricing = LoanPricingService.calculatePricing(target, interestBps, tenureMonths);
    const kfs = LoanPricingService.generateKeyFactStatement(
      effectiveLoanId,
      listing.anonymized_borrower_code,
      listing.risk_grade,
      target,
      interestBps,
      tenureMonths
    );

    const result: any = {
      opportunity,
      pricing,
      kfs,
      statutoryRiskWarnings: STATUTORY_RISK_WARNINGS,
    };

    if (isOps) {
      result.operationsReviewDetails = {
        makerUserId: listing.maker_user_id ? Number(listing.maker_user_id) : null,
        makerNotes: listing.maker_notes,
        makerSubmittedAt: listing.maker_submitted_at
          ? new Date(listing.maker_submitted_at).toISOString()
          : null,
        checkerUserId: listing.checker_user_id ? Number(listing.checker_user_id) : null,
        checkerNotes: listing.checker_notes,
        checkerApprovedAt: listing.checker_approved_at
          ? new Date(listing.checker_approved_at).toISOString()
          : null,
        rejectionReason: listing.rejection_reason,
        withdrawnReason: listing.withdrawn_reason,
      };
    }

    return result;
  }

  /**
   * Fetches pending listings for Operations Maker-Checker queue
   */
  public static async getPendingReviewListings(db?: any): Promise<any[]> {
    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(`
      SELECT m.*, lr.reference_number as loan_request_reference, lr.loan_purpose,
             u.email as maker_email
      FROM marketplace_listings m
      LEFT JOIN borrower_loan_requests lr ON lr.id = m.loan_request_id
      LEFT JOIN auth_users u ON u.id = m.maker_user_id
      WHERE m.status = 'PENDING_LISTING_REVIEW'
      ORDER BY m.created_at ASC;
    `);
    return res.rows.map((row: any) => ({
      id: row.id.toString(),
      listingUuid: row.listing_uuid,
      loanRequestId: row.loan_request_id ? row.loan_request_id.toString() : null,
      loanRequestReference: row.loan_request_reference || 'N/A',
      anonymizedBorrowerCode: row.anonymized_borrower_code,
      borrowerCityTier: row.borrower_city_tier,
      borrowerIndustry: row.borrower_industry,
      borrowerIncomeBracket: row.borrower_income_bracket,
      borrowerIncomeBasis: incomeDisclosureBasis(row),
      riskGrade: row.risk_grade,
      riskCategory: row.risk_category,
      internalScore: row.internal_score,
      purposeCategory: row.purpose_category || row.loan_purpose,
      targetPrincipalPaise: BigInt(row.target_principal_paise),
      tenureMonths: Number(row.tenure_months),
      interestRateBps: Number(row.interest_rate_bps),
      status: row.status,
      makerUserId: row.maker_user_id ? Number(row.maker_user_id) : null,
      makerEmail: row.maker_email || null,
      makerNotes: row.maker_notes,
      makerSubmittedAt: row.maker_submitted_at ? new Date(row.maker_submitted_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  private static mapRowToListing(row: any): MarketplaceListingSummary {
    const target = BigInt(row.target_principal_paise);
    const funded = BigInt(row.funded_principal_paise || 0);
    const fundingPercent = target > 0n ? Number((funded * 10000n) / target) / 100 : 0;

    return {
      id: BigInt(row.id),
      listingUuid: row.listing_uuid,
      loanId: row.loan_id ? BigInt(row.loan_id) : 0n,
      applicationId: row.application_id ? BigInt(row.application_id) : 0n,
      anonymizedBorrowerCode: row.anonymized_borrower_code,
      borrowerCityTier: row.borrower_city_tier,
      borrowerIndustry: row.borrower_industry,
      borrowerIncomeBracket: row.borrower_income_bracket,
      riskGrade: row.risk_grade,
      creditScore: row.credit_score,
      targetPrincipalPaise: target,
      fundedPrincipalPaise: funded,
      remainingPrincipalPaise: BigInt(
        row.remaining_principal_paise !== null && row.remaining_principal_paise !== undefined
          ? row.remaining_principal_paise
          : target
      ),
      fundingPercent,
      tenureMonths: row.tenure_months,
      interestRateBps: row.interest_rate_bps,
      aprBps: row.apr_bps,
      minInvestmentSlicePaise: BigInt(row.min_investment_slice_paise),
      maxInvestmentSlicePaise: BigInt(row.max_investment_slice_paise),
      status: row.status,
      publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
    };
  }
}
