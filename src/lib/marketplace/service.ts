// =============================================================================
// Manual P2P Marketplace Service (Model A: Explicit Lender Selection & Consent)
// Manages listing publication, search, preview calculations, and affirmative commitments
// Integrates dedicated Phase 3 P2P Participant Subledger with Concurrency Protection
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';
import { Money } from '../financial/money';
import { P2PSubledgerService } from '../financial/subledger';
import { LoanPricingService } from '../pricing/pricing';
import { RedisService } from '../infra/redis';
import crypto from 'crypto';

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
      `SELECT l.*, a.id as app_id, b.participant_id as borrower_id, b.verified_monthly_income_paise,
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
    if (loan.status !== 'APPROVED_FOR_LISTING' && loan.status !== 'LISTED') {
      throw new Error(`Cannot publish loan in status '${loan.status}'. Only APPROVED_FOR_LISTING loans can be published.`);
    }

    // 2. Anonymize Borrower Identity (Format: BL-1000 + ID)
    const anonymizedCode = `BL-${(1000 + Number(loan.borrower_id)).toString()}`;
    const cityTier = options?.borrowerCityTier || 'TIER_1_METRO';
    const industry = options?.borrowerIndustry || 'Technology & IT Services';
    const incomeBracket = options?.borrowerIncomeBracket || '₹75,000 - ₹1,00,000';
    const riskGrade = loan.assigned_risk_grade || 'GRADE_B';
    const creditScore = loan.total_credit_score ? Number(loan.total_credit_score) : 750;
    const principalPaise = BigInt(loan.principal_amount_paise);
    const tenureMonths = Number(loan.tenure_months);
    const interestRateBps = Number(loan.interest_rate_bps);
    const aprBps = Number(loan.apr_bps);

    const listingUuid = crypto.randomUUID();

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

    const pricing = LoanPricingService.calculatePricing(principalPaise, interestBps, tenureMonths);
    const kfs = LoanPricingService.generateKeyFactStatement(
      BigInt(listing.loan_id),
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

    // 3. Check Statutory Exposure Caps
    const activeInvestments = BigInt(lender.active_platform_investments_paise);
    const hasCA = Boolean(lender.has_valid_ca_net_worth_cert);
    const statutoryCap = hasCA ? 500000000n : 100000000n; // ₹50L with CA, ₹10L without CA

    if (activeInvestments + amountPaise > statutoryCap) {
      throw new Error(
        `Statutory Cap Breach: Investment would breach aggregate lender exposure cap of ${Money.toRupeesString(statutoryCap)}. Current: ${Money.toRupeesString(activeInvestments)}`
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

    // 6. Record transient preview
    await client.query(
      `INSERT INTO lender_investment_previews (
        preview_uuid, listing_id, lender_id, proposed_amount_paise,
        indicative_net_irr_bps, estimated_monthly_payout_paise,
        disclosures_version, expires_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
      [
        previewUuid,
        listingId.toString(),
        lenderId.toString(),
        amountPaise.toString(),
        indicativeNetIrrBps,
        estimatedMonthlyPayout.toString(),
        this.CURRENT_DISCLOSURES_VERSION,
        expiresAt,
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
    };
  }

  /**
   * Step 2: Commits an investment with mandatory explicit affirmative lender consent
   * Uses atomic database transactions and row-locking to guarantee concurrency safety and zero over-funding.
   */
  public static async commitInvestmentWithConsent(
    params: {
      previewUuid: string;
      lenderId: bigint;
      listingId: bigint;
      amountPaise: bigint;
      explicitAffirmativeConsent: boolean;
      ipAddress: string;
      userAgent: string;
      idempotencyKey?: string;
    },
    db?: any
  ): Promise<InvestmentCommitmentResult> {
    // 1. MANDATORY AFFIRMATIVE CONSENT CHECK (RBI 2025 DIRECTIONS)
    if (!params.explicitAffirmativeConsent) {
      throw new Error('Statutory Breach: Explicit affirmative lender consent is strictly required for every P2P investment commitment.');
    }

    const client = db || (await PostgresConnectionManager.getClient());

    // 2. Distributed Mutex Lock (Redlock)
    const lockResource = `lock:marketplace:listing:${params.listingId.toString()}`;
    const lockToken = await RedisService.acquireLock(lockResource, 5000);

    try {
      // 3. Atomically lock listing row in DB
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

      // 4. Delegate to Dedicated Phase 3 P2P Subledger (Atomically allocates slice & checks statutory caps)
      const subledgerAlloc = await P2PSubledgerService.allocateLenderSlice(
        BigInt(listing.loan_id),
        params.lenderId,
        params.amountPaise,
        params.ipAddress,
        client
      );

      // 5. Update Marketplace Listing Funding Progress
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

      // 6. Record Immutable Affirmative Consent Trail
      const consentUuid = crypto.randomUUID();
      const kfsHash = crypto.createHash('sha256')
        .update(`${listing.id}-${params.amountPaise}-${listing.interest_rate_bps}-${params.userAgent}`)
        .digest('hex');

      await client.query(
        `INSERT INTO lender_consent_records (
          consent_uuid, lender_id, listing_id, allocation_id, amount_paise,
          disclosures_version, terms_version, kfs_hash, ip_address, user_agent,
          explicit_affirmative_click, consent_timestamp
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, CURRENT_TIMESTAMP);`,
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
        ]
      );

      // 7. Record State History and Update Loan Entity if fully funded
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

      // 8. Notifications
      await client.query(
        `INSERT INTO in_app_notifications (recipient_id, title, message, category, action_url)
         VALUES ($1, 'Investment Confirmed', 'You have successfully committed ' || $2 || ' to Opportunity #' || $3, 'INVESTMENT', '/lender/portfolio');`,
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
      if (lockToken) {
        await RedisService.releaseLock(lockResource, lockToken);
      }
    }
  }

  private static mapRowToListing(row: any): MarketplaceListingSummary {
    const target = BigInt(row.target_principal_paise);
    const funded = BigInt(row.funded_principal_paise);
    const fundingPercent = target > 0n ? Number((funded * 10000n) / target) / 100 : 0;

    return {
      id: BigInt(row.id),
      listingUuid: row.listing_uuid,
      loanId: BigInt(row.loan_id),
      applicationId: BigInt(row.application_id),
      anonymizedBorrowerCode: row.anonymized_borrower_code,
      borrowerCityTier: row.borrower_city_tier,
      borrowerIndustry: row.borrower_industry,
      borrowerIncomeBracket: row.borrower_income_bracket,
      riskGrade: row.risk_grade,
      creditScore: row.credit_score,
      targetPrincipalPaise: target,
      fundedPrincipalPaise: funded,
      remainingPrincipalPaise: BigInt(row.remaining_principal_paise),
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
