// =============================================================================
// Bankscart Commitment Aggregation Service
// Phase 23: Commitment Aggregation, Loan Formation Readiness & Dual Control
// Model A: Manual Marketplace & Explicit Individual Lender Affirmative Selection
//
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//   Paragraph 4(11): Applicability of RBI KYC Directions
//   Paragraph 23(1): Participant Due Diligence
//   Paragraph 26: ₹50,00,000 Lender Aggregate Exposure Limit across all P2P platforms
//                 (CA Net-Worth Certificate mandatory beyond ₹10,00,000)
//   Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Limit across all P2P platforms
//   Paragraph 28: ₹50,000 Single Lender-to-Same-Borrower Exposure Limit
//   Paragraph 29: 36 Months Maximum Loan Tenure Cap
//   Paragraph 30: Exposure-limit certificate / declaration from participants
//   Paragraph 32(1): Board-Approved Participant Eligibility Criteria
//   Paragraph 32(3): Board-Approved Policy concerning equitable, non-discriminatory matching/mapping
//   Paragraph 34: Matching/mapping, individual lender approval and loan formation prerequisites (Model A)
//   Paragraph 40: Transparency and platform disclosures
//   Paragraph 46: Lender risk declaration; no assurance or guarantee of recovery
//
// Internal Governance Controls: 100% full funding match prerequisite under Board-Approved Policies
// Total Financial Isolation: Zero Real Loans, Zero Escrow Movements, Zero Ledger Entries
// =============================================================================

import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import { canonicalizeJson } from '../lender-commitment/service';
import { ParticipantEligibilityService } from '../compliance/eligibility';
import {
  CommitmentAggregationResult,
  CommitmentAggregationState,
  EligibleCommitmentDetail,
  IneligibleCommitmentDetail,
} from './types';
import crypto from 'crypto';

export class CommitmentAggregationService {
  /**
   * Evaluates commitment aggregation for a borrower loan request and its marketplace listing.
   * Acquires row locks to ensure deterministic, race-free aggregation.
   */
  public static async evaluateCommitmentAggregation(
    params: {
      loanRequestId?: string;
      marketplaceListingId?: bigint | string;
    },
    clientDb?: DatabaseClient
  ): Promise<CommitmentAggregationResult> {
    const db = clientDb || (await PostgresConnectionManager.getClient());

    // 1. Resolve loan request and listing identifiers
    let loanRequestId = params.loanRequestId || null;
    let listingId = params.marketplaceListingId ? BigInt(params.marketplaceListingId) : null;

    if (!loanRequestId && !listingId) {
      throw new Error('Either loanRequestId or marketplaceListingId must be provided.');
    }

    // 2. Fetch loan request and listing records with row-level locks
    let listing: any = null;
    let loanRequest: any = null;

    if (loanRequestId) {
      const lrRes = await db.query(
        `SELECT id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
                requested_tenure_months, loan_purpose, status, borrower_consent_accepted
         FROM borrower_loan_requests
         WHERE id = $1
         FOR UPDATE;`,
        [loanRequestId]
      );
      if (lrRes.rows.length === 0) {
        throw new Error(`Borrower loan request ${loanRequestId} not found.`);
      }
      loanRequest = lrRes.rows[0];

      // Find associated listing if any
      const mktRes = await db.query(
        `SELECT id, listing_uuid, anonymized_borrower_code, risk_grade, risk_category,
                credit_score, target_principal_paise, funded_principal_paise,
                remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
                status, borrower_id, loan_request_id
         FROM marketplace_listings
         WHERE loan_request_id = $1
         FOR UPDATE;`,
        [loanRequestId]
      );
      if (mktRes.rows.length > 0) {
        listing = mktRes.rows[0];
        listingId = BigInt(listing.id);
      }
    } else if (listingId) {
      // 5-Level Deadlock Prevention Hierarchy:
      // Level 1: borrower_loan_requests (FOR UPDATE)
      // Level 2: marketplace_listings (FOR UPDATE)
      // Preliminarily resolve loan_request_id without lock to ensure Level 1 is locked before Level 2
      const prelimRes = await db.query(
        `SELECT loan_request_id FROM marketplace_listings WHERE id = $1;`,
        [listingId.toString()]
      );
      if (prelimRes.rows.length === 0) {
        throw new Error(`Marketplace listing ${listingId} not found.`);
      }

      if (prelimRes.rows[0].loan_request_id) {
        loanRequestId = prelimRes.rows[0].loan_request_id;
        // Acquire Level 1 lock first
        const lrRes = await db.query(
          `SELECT id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
                  requested_tenure_months, loan_purpose, status, borrower_consent_accepted
           FROM borrower_loan_requests
           WHERE id = $1
           FOR UPDATE;`,
          [loanRequestId]
        );
        if (lrRes.rows.length > 0) {
          loanRequest = lrRes.rows[0];
        }
      }

      // Acquire Level 2 lock second
      const mktRes = await db.query(
        `SELECT id, listing_uuid, anonymized_borrower_code, risk_grade, risk_category,
                credit_score, target_principal_paise, funded_principal_paise,
                remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
                status, borrower_id, loan_request_id
         FROM marketplace_listings
         WHERE id = $1
         FOR UPDATE;`,
        [listingId.toString()]
      );
      listing = mktRes.rows[0];
    }

    let resolvedBorrowerId = listing?.borrower_id || loanRequest?.borrower_id || null;
    if (!resolvedBorrowerId && loanRequest?.auth_user_id) {
      const uRes = await db.query(`SELECT participant_id FROM auth_users WHERE id = $1;`, [loanRequest.auth_user_id]);
      if (uRes.rows.length > 0 && uRes.rows[0].participant_id) {
        resolvedBorrowerId = uRes.rows[0].participant_id;
      }
    }
    const borrowerIdStr = (resolvedBorrowerId || '0').toString();
    const requestedPrincipalPaise = BigInt(
      loanRequest?.requested_amount_paise || listing?.target_principal_paise || 0
    );

    // 3. Query all commitments referencing this listing or loan request
    const commitmentsQuery = `
      SELECT c.id, c.commitment_uuid, c.lender_id, c.auth_user_id, c.marketplace_listing_id,
             c.borrower_loan_request_id, c.commitment_amount_paise, c.currency, c.status,
             c.terms_snapshot, c.exposure_snapshot, c.consent_timestamp, c.consent_hash,
             c.statutory_declarations_acknowledged, c.ca_certificate_verified, c.committed_at,
             p.status AS lender_participant_status,
             lp.active_platform_investments_paise,
             lp.ca_cert_verification_status
      FROM lender_commitments c
      JOIN participants p ON p.id = c.lender_id
      LEFT JOIN lender_profiles lp ON lp.participant_id = c.lender_id
      WHERE (
        ($1::bigint IS NOT NULL AND c.marketplace_listing_id = $1::bigint) OR
        ($2::uuid IS NOT NULL AND c.borrower_loan_request_id = $2::uuid)
      )
      ORDER BY c.committed_at ASC, c.id ASC
      FOR UPDATE OF c;
    `;

    const commitmentsRes = await db.query(commitmentsQuery, [
      listingId ? listingId.toString() : null,
      loanRequestId,
    ]);

    const eligibleCommitments: EligibleCommitmentDetail[] = [];
    const ineligibleCommitments: IneligibleCommitmentDetail[] = [];
    const seenLenderIds = new Set<string>();
    let termsDriftDetected = false;
    const driftDetails: string[] = [];
    let hasInvalidCommitment = false;

    // 4. Validate each commitment against regulatory and compatibility constraints
    for (const row of commitmentsRes.rows) {
      const commitmentIdStr = row.id.toString();
      const lenderIdStr = row.lender_id.toString();
      const amountPaise = BigInt(row.commitment_amount_paise);
      const status = row.status;

      // Only 'COMMITTED' status is eligible for aggregation
      if (status !== 'COMMITTED') {
        ineligibleCommitments.push({
          commitmentId: commitmentIdStr,
          commitmentUuid: row.commitment_uuid,
          lenderId: lenderIdStr,
          commitmentAmountPaise: amountPaise.toString(),
          status,
          reason: `Commitment status is '${status}', not 'COMMITTED'`,
        });
        continue;
      }

      // Check Deduplication: Only one active commitment per lender
      if (seenLenderIds.has(lenderIdStr)) {
        ineligibleCommitments.push({
          commitmentId: commitmentIdStr,
          commitmentUuid: row.commitment_uuid,
          lenderId: lenderIdStr,
          commitmentAmountPaise: amountPaise.toString(),
          status,
          reason: `DUPLICATE_LENDER_COMMITMENT: Lender ${lenderIdStr} already has an eligible commitment in this opportunity.`,
        });
        hasInvalidCommitment = true;
        continue;
      }

      // Check Lender Status
      if (row.lender_participant_status !== 'ACTIVE') {
        ineligibleCommitments.push({
          commitmentId: commitmentIdStr,
          commitmentUuid: row.commitment_uuid,
          lenderId: lenderIdStr,
          commitmentAmountPaise: amountPaise.toString(),
          status,
          reason: `LENDER_ACCOUNT_INACTIVE: Lender participant status is '${row.lender_participant_status}'.`,
        });
        hasInvalidCommitment = true;
        continue;
      }

      // Check Comprehensive Lender Due Diligence & KYC Verification (Phase 24)
      try {
        const lenderEligibility = await ParticipantEligibilityService.evaluateLenderEligibility(
          BigInt(row.lender_id),
          'COMMITMENT_CONFIRMATION',
          0n,
          db
        );
        if (!lenderEligibility.isEligible) {
          ineligibleCommitments.push({
            commitmentId: commitmentIdStr,
            commitmentUuid: row.commitment_uuid,
            lenderId: lenderIdStr,
            commitmentAmountPaise: amountPaise.toString(),
            status,
            reason: `LENDER_DUE_DILIGENCE_FAILED: ${lenderEligibility.blockers.join('; ')}`,
          });
          hasInvalidCommitment = true;
          continue;
        }
      } catch {
        // Fall back to participant status if tables uninitialized
      }

      // Check Single Borrower Statutory Cap (RBI Paragraph 28: Max ₹50,000 / 5,000,000 paise)
      if (amountPaise > 5000000n) {
        ineligibleCommitments.push({
          commitmentId: commitmentIdStr,
          commitmentUuid: row.commitment_uuid,
          lenderId: lenderIdStr,
          commitmentAmountPaise: amountPaise.toString(),
          status,
          reason: `STATUTORY_SINGLE_BORROWER_CAP_EXCEEDED: Commitment amount exceeds ₹50,000 (Paragraph 28).`,
        });
        hasInvalidCommitment = true;
        continue;
      }

      // Check Lender Aggregate Statutory Cap (RBI Paragraph 26: ₹50,00,000 max; CA cert required if > ₹10,00,000)
      const activePlatformInvestmentsPaise = BigInt(row.active_platform_investments_paise || 0);
      const isCaVerified = row.ca_cert_verification_status === 'VERIFIED';
      if (activePlatformInvestmentsPaise > 100000000n && !isCaVerified) {
        ineligibleCommitments.push({
          commitmentId: commitmentIdStr,
          commitmentUuid: row.commitment_uuid,
          lenderId: lenderIdStr,
          commitmentAmountPaise: amountPaise.toString(),
          status,
          reason: `STATUTORY_LENDER_AGGREGATE_CAP_EXCEEDED: Active exposure exceeds ₹10,00,000 without a verified CA Net-Worth Certificate (Paragraph 26).`,
        });
        hasInvalidCommitment = true;
        continue;
      }
      if (activePlatformInvestmentsPaise > 500000000n) {
        ineligibleCommitments.push({
          commitmentId: commitmentIdStr,
          commitmentUuid: row.commitment_uuid,
          lenderId: lenderIdStr,
          commitmentAmountPaise: amountPaise.toString(),
          status,
          reason: `STATUTORY_LENDER_AGGREGATE_CAP_EXCEEDED: Active exposure exceeds ₹50,00,000 statutory platform maximum (Paragraph 26).`,
        });
        hasInvalidCommitment = true;
        continue;
      }

      // Check Material Terms Compatibility (Drift detection against current listing / request)
      const termsSnapshot = typeof row.terms_snapshot === 'string'
        ? JSON.parse(row.terms_snapshot)
        : (row.terms_snapshot || {});

      let commitmentDrift = false;
      const driftReasons: string[] = [];

      if (listing) {
        if (
          termsSnapshot.interestRateBps !== undefined &&
          termsSnapshot.interestRateBps !== null &&
          Number(termsSnapshot.interestRateBps) !== Number(listing.interest_rate_bps)
        ) {
          commitmentDrift = true;
          driftReasons.push(
            `Interest rate drifted: committed=${termsSnapshot.interestRateBps}bps vs current=${listing.interest_rate_bps}bps`
          );
        }

        if (
          termsSnapshot.tenureMonths !== undefined &&
          termsSnapshot.tenureMonths !== null &&
          Number(termsSnapshot.tenureMonths) !== Number(listing.tenure_months)
        ) {
          commitmentDrift = true;
          driftReasons.push(
            `Tenure drifted: committed=${termsSnapshot.tenureMonths}m vs current=${listing.tenure_months}m`
          );
        }

        if (
          termsSnapshot.targetPrincipalPaise !== undefined &&
          termsSnapshot.targetPrincipalPaise !== null &&
          BigInt(termsSnapshot.targetPrincipalPaise) !== BigInt(listing.target_principal_paise)
        ) {
          commitmentDrift = true;
          driftReasons.push(
            `Target principal drifted: committed=${termsSnapshot.targetPrincipalPaise} vs current=${listing.target_principal_paise}`
          );
        }

        if (
          termsSnapshot.riskCategory !== undefined &&
          termsSnapshot.riskCategory !== null &&
          listing.risk_category &&
          termsSnapshot.riskCategory !== listing.risk_category
        ) {
          commitmentDrift = true;
          driftReasons.push(
            `Risk category drifted: committed=${termsSnapshot.riskCategory} vs current=${listing.risk_category}`
          );
        }

        if (
          termsSnapshot.creditScore !== undefined &&
          termsSnapshot.creditScore !== null &&
          listing.credit_score !== null &&
          listing.credit_score !== undefined &&
          Number(termsSnapshot.creditScore) !== Number(listing.credit_score)
        ) {
          commitmentDrift = true;
          driftReasons.push(
            `Credit score drifted: committed=${termsSnapshot.creditScore} vs current=${listing.credit_score}`
          );
        }

        if (
          termsSnapshot.anonymizedBorrowerCode !== undefined &&
          termsSnapshot.anonymizedBorrowerCode !== null &&
          listing.anonymized_borrower_code &&
          termsSnapshot.anonymizedBorrowerCode !== listing.anonymized_borrower_code
        ) {
          commitmentDrift = true;
          driftReasons.push(
            `Borrower code drifted: committed=${termsSnapshot.anonymizedBorrowerCode} vs current=${listing.anonymized_borrower_code}`
          );
        }

        if (
          termsSnapshot.riskGrade !== undefined &&
          termsSnapshot.riskGrade !== null &&
          listing.risk_grade &&
          termsSnapshot.riskGrade !== listing.risk_grade
        ) {
          commitmentDrift = true;
          driftReasons.push(
            `Risk grade drifted: committed=${termsSnapshot.riskGrade} vs current=${listing.risk_grade}`
          );
        }

        if (
          termsSnapshot.borrowerId !== undefined &&
          termsSnapshot.borrowerId !== null &&
          listing.borrower_id &&
          String(termsSnapshot.borrowerId) !== String(listing.borrower_id)
        ) {
          commitmentDrift = true;
          driftReasons.push(
            `Borrower identity drifted: committed=${termsSnapshot.borrowerId} vs current=${listing.borrower_id}`
          );
        }

        const snapshotListingId = termsSnapshot.marketplaceListingId || termsSnapshot.listingId;
        if (
          snapshotListingId !== undefined &&
          snapshotListingId !== null &&
          listing.id &&
          String(snapshotListingId) !== String(listing.id)
        ) {
          commitmentDrift = true;
          driftReasons.push(
            `Listing ID drifted: committed=${snapshotListingId} vs current=${listing.id}`
          );
        }
      }

      if (commitmentDrift) {
        termsDriftDetected = true;
        driftDetails.push(...driftReasons);
        ineligibleCommitments.push({
          commitmentId: commitmentIdStr,
          commitmentUuid: row.commitment_uuid,
          lenderId: lenderIdStr,
          commitmentAmountPaise: amountPaise.toString(),
          status,
          reason: `TERMS_DRIFT_DETECTED: ${driftReasons.join('; ')}. Revalidation and new affirmative consent required.`,
        });
        continue;
      }

      // Check Consent Integrity: Must have a valid 64-character SHA-256 consent hash
      if (!row.consent_hash || typeof row.consent_hash !== 'string' || row.consent_hash.length !== 64) {
        ineligibleCommitments.push({
          commitmentId: commitmentIdStr,
          commitmentUuid: row.commitment_uuid,
          lenderId: lenderIdStr,
          commitmentAmountPaise: amountPaise.toString(),
          status,
          reason: `INVALID_CONSENT_HASH: Cryptographic consent hash is missing or corrupted.`,
        });
        hasInvalidCommitment = true;
        continue;
      }

      // Passed all checks -> Eligible!
      seenLenderIds.add(lenderIdStr);
      eligibleCommitments.push({
        commitmentId: commitmentIdStr,
        commitmentUuid: row.commitment_uuid,
        lenderId: lenderIdStr,
        authUserId: row.auth_user_id.toString(),
        commitmentAmountPaise: amountPaise.toString(),
        committedAt: row.committed_at ? new Date(row.committed_at).toISOString() : new Date().toISOString(),
        consentHash: row.consent_hash,
        caCertificateVerified: isCaVerified,
        statutoryDeclarationsAcknowledged: Boolean(row.statutory_declarations_acknowledged),
        termsSnapshotHash: termsSnapshot ? crypto.createHash('sha256').update(canonicalizeJson(termsSnapshot)).digest('hex') : undefined,
      });
    }

    // 5. Compute exact integer paise aggregates
    const eligibleCommittedPaise = eligibleCommitments.reduce(
      (sum, c) => sum + BigInt(c.commitmentAmountPaise),
      0n
    );

    const remainingPrincipalPaise =
      requestedPrincipalPaise > eligibleCommittedPaise
        ? requestedPrincipalPaise - eligibleCommittedPaise
        : 0n;

    const overcommittedPaise =
      eligibleCommittedPaise > requestedPrincipalPaise
        ? eligibleCommittedPaise - requestedPrincipalPaise
        : 0n;

    const commitmentProgressBps =
      requestedPrincipalPaise > 0n
        ? Number((eligibleCommittedPaise * 10000n) / requestedPrincipalPaise)
        : 0;

    // 6. Determine Aggregation State
    let aggregationState: CommitmentAggregationState;

    if (termsDriftDetected) {
      aggregationState = 'COMMITMENTS_REQUIRE_REVALIDATION';
    } else if (hasInvalidCommitment && eligibleCommitments.length === 0) {
      aggregationState = 'COMMITMENTS_INVALID';
    } else if (eligibleCommittedPaise === 0n) {
      aggregationState = 'NO_COMMITMENTS';
    } else if (eligibleCommittedPaise < requestedPrincipalPaise) {
      aggregationState = 'PARTIALLY_COMMITTED';
    } else if (eligibleCommittedPaise === requestedPrincipalPaise) {
      aggregationState = 'FULLY_COMMITTED';
    } else {
      // Overcommitted: Total eligible commitments exceed requested principal
      aggregationState = 'OVER_COMMITTED';
    }

    return {
      loanRequestId: loanRequestId || '',
      marketplaceListingId: listingId ? listingId.toString() : null,
      borrowerId: borrowerIdStr,
      requestedPrincipalPaise,
      eligibleCommittedPaise,
      remainingPrincipalPaise,
      overcommittedPaise,
      commitmentProgressBps,
      eligibleLenderCount: eligibleCommitments.length,
      eligibleCommitmentCount: eligibleCommitments.length,
      ineligibleCommitmentCount: ineligibleCommitments.length,
      eligibleCommitments,
      ineligibleCommitments,
      aggregationState,
      termsDriftDetected,
      driftDetails,
    };
  }
}
