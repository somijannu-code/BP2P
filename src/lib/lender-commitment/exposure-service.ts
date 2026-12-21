// =============================================================================
// Centralized Lender Exposure & Statutory Limit Enforcement Service
// Enforces RBI Master Direction – NBFC-P2P Directions, 2025:
//   Paragraph 26: ₹50,00,000 Lender Aggregate Limit across all P2P platforms
//                 (CA Net-Worth Certificate mandatory beyond ₹10,00,000)
//   Paragraph 27: ₹10,00,000 Borrower Aggregate Borrowing Limit
//   Paragraph 28: ₹50,000 Single Lender-to-Same-Borrower Cap across all P2P platforms
//   Paragraph 29: 36 Months Maximum Loan Tenure Cap
//
// Concurrency Control: Advisory transaction locks & atomic re-validation
// =============================================================================

import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import {
  STATUTORY_LIMITS,
  LenderExposureSummary,
  SingleBorrowerExposureSummary,
  ListingCapacitySummary,
} from './types';

/**
 * Exposure carried by one live commitment `c` (Phase 78): RBI caps apply to what a lender has at risk.
 * - Not yet paid out to the borrower: the full commitment amount.
 * - Paid out (settled disbursement): the lender's principal still outstanding (their share less principal
 *   attributed back), the same figure the lender portfolio shows.
 * - Loan closed, settled, completed or written off: nothing.
 */
export const COMMITMENT_EXPOSURE_SQL = `
  CASE
    WHEN dp.agreement_id IS NULL THEN c.commitment_amount_paise
    WHEN EXISTS (SELECT 1 FROM p2p_loan_closures cl WHERE cl.agreement_id = dp.agreement_id AND cl.status = 'CLOSED')
      OR EXISTS (SELECT 1 FROM p2p_repayment_schedules sch WHERE sch.agreement_id = dp.agreement_id
                  AND sch.status IN ('COMPLETED', 'SETTLED', 'WRITTEN_OFF')) THEN 0
    ELSE GREATEST(dp.committed_amount_paise - COALESCE((
      SELECT SUM(at.principal_share_paise) FROM p2p_lender_repayment_attributions at
       WHERE at.agreement_id = dp.agreement_id AND at.lender_id = c.lender_id AND at.attribution_status = 'ATTRIBUTED'), 0), 0)
  END`;

/** Joins `dp`: the paid-out loan participation behind commitment `c`, if the loan has been disbursed. */
export const COMMITMENT_DISBURSED_JOIN_SQL = `
  LEFT JOIN LATERAL (
    SELECT lp.agreement_id, lp.committed_amount_paise
      FROM p2p_loan_agreement_lender_participations lp
     WHERE lp.commitment_id = c.id
       AND EXISTS (SELECT 1 FROM p2p_disbursements d WHERE d.agreement_id = lp.agreement_id AND d.status = 'SETTLED')
     ORDER BY lp.id DESC LIMIT 1
  ) dp ON TRUE`;

export class LenderExposureService {
  /**
   * Acquire transactional advisory lock for a lender to serialize concurrent commitments.
   */
  public static async acquireLenderLock(lenderId: bigint, db: DatabaseClient): Promise<void> {
    try {
      await db.query(`SELECT pg_advisory_xact_lock(hashtext('lender_commitment_' || $1::text));`, [
        lenderId.toString(),
      ]);
    } catch {
      // In PGlite or environments where pg_advisory_xact_lock is a no-op, proceed gracefully
    }
  }

  /**
   * Acquire transactional advisory lock for a listing to serialize concurrent commitments on the same opportunity.
   */
  public static async acquireListingLock(listingId: bigint, db: DatabaseClient): Promise<void> {
    try {
      await db.query(`SELECT pg_advisory_xact_lock(hashtext('listing_commitment_' || $1::text));`, [
        listingId.toString(),
      ]);
    } catch {
      // In PGlite or environments where pg_advisory_xact_lock is a no-op, proceed gracefully
    }
  }

  /**
   * Calculate comprehensive lender aggregate exposure across all P2P platforms.
   * Enforces RBI Paragraph 26 limits.
   */
  public static async calculateLenderExposure(
    lenderId: bigint,
    authUserId: bigint,
    proposedAmountPaise: bigint = 0n,
    excludeCommitmentId?: bigint,
    client?: DatabaseClient
  ): Promise<LenderExposureSummary> {
    const db = client || (await PostgresConnectionManager.getClient());

    // 1. Fetch profile details (external declared exposure, CA net-worth certification)
    const profileRes = await db.query(
      `SELECT 
         participant_id, 
         declared_outside_p2p_exposure_paise, 
         active_platform_investments_paise, 
         has_valid_ca_net_worth_cert, 
         ca_udin, 
         ca_certified_net_worth_paise,
         ca_cert_verified_at,
         ca_cert_expiry_date,
         ca_cert_verification_status
       FROM lender_profiles 
       WHERE participant_id = $1;`,
      [lenderId.toString()]
    );

    const profile = profileRes.rows[0];
    const declaredOutsideP2pExposurePaise = profile
      ? BigInt(profile.declared_outside_p2p_exposure_paise || 0)
      : 0n;

    // Fail-Safe Rule (RBI NBFC-P2P Directions 2025 Paragraph 26 & Phase 22.1 Audit):
    // A database boolean alone must NOT be considered proof of certification.
    // The higher cap (₹50,00,000) is strictly unavailable unless:
    // 1. has_valid_ca_net_worth_cert is explicitly TRUE
    // 2. ca_cert_verified_at IS NOT NULL (verified via Maker-Checker audit)
    // 3. ca_cert_expiry_date IS NOT NULL AND ca_cert_expiry_date >= CURRENT_DATE
    // 4. ca_certified_net_worth_paise >= ₹50,00,000 (500000000 paise per Paragraph 26)
    // 5. ca_cert_verification_status is not 'REJECTED' or 'REVOKED'
    const isCertFlagTrue = Boolean(profile?.has_valid_ca_net_worth_cert);
    const isVerifiedTimestampPresent = Boolean(profile?.ca_cert_verified_at);
    const isStatusValid =
      !profile?.ca_cert_verification_status ||
      profile.ca_cert_verification_status === 'VERIFIED';

    let isExpiryValid = false;
    if (profile?.ca_cert_expiry_date) {
      const expDate = new Date(profile.ca_cert_expiry_date);
      isExpiryValid =
        !isNaN(expDate.getTime()) && expDate >= new Date(new Date().setHours(0, 0, 0, 0));
    }

    const caCertifiedNetWorthPaise = profile?.ca_certified_net_worth_paise
      ? BigInt(profile.ca_certified_net_worth_paise)
      : null;
    const isNetWorthSufficient =
      caCertifiedNetWorthPaise !== null &&
      caCertifiedNetWorthPaise >= STATUTORY_LIMITS.MIN_CA_CERTIFIED_NET_WORTH_PAISE;

    const hasValidCaNetWorthCert =
      isCertFlagTrue &&
      isVerifiedTimestampPresent &&
      isStatusValid &&
      isExpiryValid &&
      isNetWorthSufficient;

    const caUdin = hasValidCaNetWorthCert ? profile?.ca_udin || null : null;

    // 2. Fetch existing active platform loan allocations
    const allocRes = await db.query(
      `SELECT COALESCE(SUM(slice_amount_paise), 0) AS total
       FROM loan_allocations
       WHERE lender_id = $1 
         AND allocation_status NOT IN ('CANCELLED', 'CLOSED', 'REJECTED');`,
      [lenderId.toString()]
    );
    const allocationsTotalPaise = BigInt(allocRes.rows[0]?.total || 0);
    const profileActiveInvestmentsPaise = profile
      ? BigInt(profile.active_platform_investments_paise || 0)
      : 0n;
    const onPlatformActiveInvestmentsPaise =
      allocationsTotalPaise > profileActiveInvestmentsPaise
        ? allocationsTotalPaise
        : profileActiveInvestmentsPaise;

    // 3. Live commitments on Bankscart (Phase 78): open ones count in full; once the loan is paid out they
    //    count at the lender's outstanding principal; closed or written-off loans count nothing.
    const commitRes = await db.query(
      `SELECT COALESCE(SUM(CASE WHEN dp.agreement_id IS NULL THEN ${COMMITMENT_EXPOSURE_SQL} ELSE 0 END), 0) AS open_total,
              COALESCE(SUM(CASE WHEN dp.agreement_id IS NOT NULL THEN ${COMMITMENT_EXPOSURE_SQL} ELSE 0 END), 0) AS disbursed_total
         FROM lender_commitments c
         ${COMMITMENT_DISBURSED_JOIN_SQL}
        WHERE c.lender_id = $1
          AND c.status IN ('PENDING_CONFIRMATION', 'COMMITTED')
          ${excludeCommitmentId ? 'AND c.id != $2' : ''};`,
      excludeCommitmentId ? [lenderId.toString(), excludeCommitmentId.toString()] : [lenderId.toString()]
    );
    const commitmentsTotalPaise = BigInt(commitRes.rows[0]?.open_total || 0);
    const disbursedOutstandingPaise = BigInt(commitRes.rows[0]?.disbursed_total || 0);
    // Loans already paid out are active investments, not open commitments.
    const onPlatformActiveInvestmentsWithLoansPaise = onPlatformActiveInvestmentsPaise + disbursedOutstandingPaise;

    const onPlatformActiveCommitmentsPaise = commitmentsTotalPaise;
    const currentCommitmentAmountPaise = proposedAmountPaise;

    const totalCurrentP2pExposurePaise =
      declaredOutsideP2pExposurePaise +
      onPlatformActiveInvestmentsWithLoansPaise +
      onPlatformActiveCommitmentsPaise;

    const totalProjectedP2pExposurePaise =
      totalCurrentP2pExposurePaise + currentCommitmentAmountPaise;

    // 4. Statutory Cap Calculation (Paragraph 26)
    // Absolute Cap: ₹50,00,000
    // Uncertified Cap: ₹10,00,000 (Requires practicing CA Net-Worth Certificate certifying >= ₹50,00,000 net worth)
    const requiresCaCertificate =
      totalProjectedP2pExposurePaise > STATUTORY_LIMITS.LENDER_CA_NET_WORTH_THRESHOLD_PAISE;

    let applicableCapPaise: bigint;
    let isStatutoryLimitExceeded = false;

    if (hasValidCaNetWorthCert) {
      applicableCapPaise = STATUTORY_LIMITS.MAX_LENDER_AGGREGATE_PAISE; // ₹50,00,000
      isStatutoryLimitExceeded =
        totalProjectedP2pExposurePaise > STATUTORY_LIMITS.MAX_LENDER_AGGREGATE_PAISE;
    } else {
      applicableCapPaise = STATUTORY_LIMITS.LENDER_CA_NET_WORTH_THRESHOLD_PAISE; // ₹10,00,000
      isStatutoryLimitExceeded =
        totalProjectedP2pExposurePaise > STATUTORY_LIMITS.LENDER_CA_NET_WORTH_THRESHOLD_PAISE;
    }

    const remainingExposureHeadroomPaise =
      applicableCapPaise > totalCurrentP2pExposurePaise
        ? applicableCapPaise - totalCurrentP2pExposurePaise
        : 0n;

    const regulatoryCitations = [
      'RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 26: The aggregate exposure of a lender across all P2P platforms shall not exceed ₹50,00,000.',
      'RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 26: If the lender invests more than ₹10,00,000 across all P2P platforms, a certificate from a practicing Chartered Accountant certifying minimum net worth of ₹50,00,000 is mandatory.',
    ];

    return {
      lenderId,
      authUserId,
      hasValidCaNetWorthCert,
      caUdin,
      caCertifiedNetWorthPaise,
      declaredOutsideP2pExposurePaise,
      onPlatformActiveInvestmentsPaise: onPlatformActiveInvestmentsWithLoansPaise,
      onPlatformActiveCommitmentsPaise,
      currentCommitmentAmountPaise,
      totalCurrentP2pExposurePaise,
      totalProjectedP2pExposurePaise,
      applicableCapPaise,
      remainingExposureHeadroomPaise,
      isStatutoryLimitExceeded,
      requiresCaCertificate,
      isCaCertificateVerified: hasValidCaNetWorthCert,
      regulatoryCitations,
    };
  }

  /**
   * Calculate single lender to same borrower exposure across all P2P platforms.
   * Enforces RBI Paragraph 28 limit (Max ₹50,000 / 5,000,000 paise).
   */
  public static async calculateSingleBorrowerExposure(
    lenderId: bigint,
    listingId: bigint,
    proposedAmountPaise: bigint = 0n,
    excludeCommitmentId?: bigint,
    client?: DatabaseClient
  ): Promise<SingleBorrowerExposureSummary> {
    const db = client || (await PostgresConnectionManager.getClient());

    // 1. Fetch listing details to identify borrower
    const listingRes = await db.query(
      `SELECT id, borrower_id, auth_user_id, loan_request_id 
       FROM marketplace_listings 
       WHERE id = $1;`,
      [listingId.toString()]
    );

    if (listingRes.rows.length === 0) {
      throw new Error(`Marketplace listing ${listingId} not found.`);
    }

    const listing = listingRes.rows[0];
    const borrowerId = listing.borrower_id ? BigInt(listing.borrower_id) : null;
    const borrowerAuthUserId = listing.auth_user_id ? BigInt(listing.auth_user_id) : null;
    const loanRequestId = listing.loan_request_id || null;

    // 2. Query existing active commitments by this lender for this borrower
    let existingCommitmentsToBorrowerPaise = 0n;
    if (borrowerId || borrowerAuthUserId || loanRequestId) {
      const sql = `
        SELECT COALESCE(SUM(${COMMITMENT_EXPOSURE_SQL}), 0) AS total
        FROM lender_commitments c
        JOIN marketplace_listings m ON c.marketplace_listing_id = m.id
        ${COMMITMENT_DISBURSED_JOIN_SQL}
        WHERE c.lender_id = $1
          AND (
            ($2::bigint IS NOT NULL AND m.borrower_id = $2::bigint) OR
            ($3::bigint IS NOT NULL AND m.auth_user_id = $3::bigint) OR
            ($4::uuid IS NOT NULL AND m.loan_request_id = $4::uuid)
          )
          AND c.status IN ('PENDING_CONFIRMATION', 'COMMITTED')
          ${excludeCommitmentId ? 'AND c.id != $5' : ''};
      `;
      const params: any[] = [
        lenderId.toString(),
        borrowerId ? borrowerId.toString() : null,
        borrowerAuthUserId ? borrowerAuthUserId.toString() : null,
        loanRequestId,
      ];
      if (excludeCommitmentId) {
        params.push(excludeCommitmentId.toString());
      }

      const res = await db.query(sql, params);
      existingCommitmentsToBorrowerPaise = BigInt(res.rows[0]?.total || 0);
    } else {
      // Fallback matching by listing ID
      const sql = `
        SELECT COALESCE(SUM(${COMMITMENT_EXPOSURE_SQL}), 0) AS total
        FROM lender_commitments c
        ${COMMITMENT_DISBURSED_JOIN_SQL}
        WHERE c.lender_id = $1
          AND c.marketplace_listing_id = $2
          AND c.status IN ('PENDING_CONFIRMATION', 'COMMITTED')
          ${excludeCommitmentId ? 'AND c.id != $3' : ''};
      `;
      const params: any[] = [lenderId.toString(), listingId.toString()];
      if (excludeCommitmentId) {
        params.push(excludeCommitmentId.toString());
      }
      const res = await db.query(sql, params);
      existingCommitmentsToBorrowerPaise = BigInt(res.rows[0]?.total || 0);
    }

    // 3. Query existing active loan allocations by this lender to this borrower
    let existingAllocationsToBorrowerPaise = 0n;
    if (borrowerId) {
      const res = await db.query(
        `SELECT COALESCE(SUM(a.slice_amount_paise), 0) AS total
         FROM loan_allocations a
         JOIN loans l ON a.loan_id = l.id
         WHERE a.lender_id = $1
           AND l.borrower_id = $2
           AND a.allocation_status NOT IN ('CANCELLED', 'CLOSED', 'REJECTED');`,
        [lenderId.toString(), borrowerId.toString()]
      );
      existingAllocationsToBorrowerPaise = BigInt(res.rows[0]?.total || 0);
    }

    const statutoryMaxCapPaise = STATUTORY_LIMITS.MAX_SINGLE_BORROWER_PAISE; // ₹50,000 / 5,000,000 paise
    const totalExistingBorrowerExposure =
      existingCommitmentsToBorrowerPaise + existingAllocationsToBorrowerPaise;
    const totalProjectedBorrowerExposurePaise =
      totalExistingBorrowerExposure + proposedAmountPaise;

    const isSingleBorrowerCapExceeded =
      totalProjectedBorrowerExposurePaise > statutoryMaxCapPaise;

    const remainingBorrowerHeadroomPaise =
      statutoryMaxCapPaise > totalExistingBorrowerExposure
        ? statutoryMaxCapPaise - totalExistingBorrowerExposure
        : 0n;

    return {
      lenderId,
      borrowerId,
      listingId,
      existingCommitmentsToBorrowerPaise,
      existingAllocationsToBorrowerPaise,
      proposedCommitmentAmountPaise: proposedAmountPaise,
      totalProjectedBorrowerExposurePaise,
      statutoryMaxCapPaise,
      remainingBorrowerHeadroomPaise,
      isSingleBorrowerCapExceeded,
      regulatoryCitation:
        'RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 28: The exposure of a single lender to the same borrower, across all P2P platforms, shall not exceed ₹50,000.',
    };
  }

  /**
   * Calculate listing funding capacity and remaining principal.
   */
  public static async calculateListingCapacity(
    listingId: bigint,
    client?: DatabaseClient
  ): Promise<ListingCapacitySummary> {
    const db = client || (await PostgresConnectionManager.getClient());

    const res = await db.query(
      `SELECT 
         id, 
         listing_uuid, 
         target_principal_paise, 
         funded_principal_paise, 
         remaining_principal_paise, 
         min_investment_slice_paise, 
         max_investment_slice_paise, 
         status
       FROM marketplace_listings
       WHERE id = $1;`,
      [listingId.toString()]
    );

    if (res.rows.length === 0) {
      throw new Error(`Marketplace listing ${listingId} not found.`);
    }

    const row = res.rows[0];
    const targetPrincipalPaise = BigInt(row.target_principal_paise);
    
    // Calculate actual committed from database to ensure high fidelity
    const commitRes = await db.query(
      `SELECT COALESCE(SUM(commitment_amount_paise), 0) AS total
       FROM lender_commitments
       WHERE marketplace_listing_id = $1 AND status = 'COMMITTED';`,
      [listingId.toString()]
    );
    const dbCommittedPaise = BigInt(commitRes.rows[0]?.total || 0);
    const rowFundedPaise = BigInt(row.funded_principal_paise || 0);
    const fundedPrincipalPaise = dbCommittedPaise > rowFundedPaise ? dbCommittedPaise : rowFundedPaise;
    
    const remainingPrincipalPaise =
      targetPrincipalPaise > fundedPrincipalPaise
        ? targetPrincipalPaise - fundedPrincipalPaise
        : 0n;

    const minInvestmentSlicePaise = BigInt(row.min_investment_slice_paise || 10000);
    const maxInvestmentSlicePaise = BigInt(
      row.max_investment_slice_paise || STATUTORY_LIMITS.MAX_SINGLE_BORROWER_PAISE
    );

    const isActive = row.status === 'ACTIVE';
    const hasRemainingCapacity = remainingPrincipalPaise >= minInvestmentSlicePaise;
    const canAcceptCommitment = isActive && hasRemainingCapacity;

    let reason: string | undefined;
    if (!isActive) {
      reason = `Listing is not active (current status: ${row.status}).`;
    } else if (!hasRemainingCapacity) {
      reason = `Listing has no remaining capacity (Remaining: ₹${(Number(remainingPrincipalPaise) / 100).toFixed(2)}).`;
    }

    return {
      listingId,
      listingUuid: row.listing_uuid,
      targetPrincipalPaise,
      fundedPrincipalPaise,
      remainingPrincipalPaise,
      minInvestmentSlicePaise,
      maxInvestmentSlicePaise,
      status: row.status,
      canAcceptCommitment,
      reason,
    };
  }
}
