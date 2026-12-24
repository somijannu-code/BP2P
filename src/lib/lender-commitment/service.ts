// =============================================================================
// Core Lender Commitment Domain Service & State Machine
// Model A Manual Marketplace: Explicit Affirmative Individual Lender Selection
// Phase 22: Lender Commitment Workflow Foundation
//
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//   - Paragraph 26: ₹50,00,000 Lender Aggregate Cap (₹10,00,000 without CA Certificate)
//   - Paragraph 27: ₹10,00,000 Borrower Aggregate Cap
//   - Paragraph 28: ₹50,00,00 Single Lender-to-Borrower Exposure Cap (₹50,000)
//   - Paragraph 29: 36 Months Maximum Loan Tenure Cap
//   - Paragraph 34: Explicit Individual Lender Affirmative Approval (Model A)
//   - Paragraph 46: Mandatory Statutory Risk Disclosures & Transparency
//
// Scope Boundary: TOTAL FINANCIAL ISOLATION.
//   Sandbox commitment records only. Zero loans created, zero escrow movements,
//   zero ledger entries, zero disbursements.
// =============================================================================

import { onTimeSchedule } from '@/lib/lender/on-time-schedule';
import { assertListingBorrowerAllowed, assertNewBusinessAllowed } from '@/lib/compliance/account-blocks';
import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';
import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import { Money } from '../financial/money';
import { LenderExposureService } from './exposure-service';
import { ParticipantEligibilityService } from '../compliance/eligibility';
import {
  CommitmentStatus,
  STATUTORY_LIMITS,
  STATUTORY_COMMITMENT_WARNINGS,
  CommitmentPreviewResult,
  LenderCommitmentRecord,
  CommitmentLifecycleEvent,
  CreateCommitmentDraftParams,
  ConfirmCommitmentParams,
  WithdrawCommitmentParams,
} from './types';
import crypto from 'crypto';

/**
 * Deterministically serializes any JSON-compatible object or value with recursively sorted keys.
 * Handles primitives, BigInts, arrays, and objects, guaranteeing reproducible SHA-256 digests.
 */
export function canonicalizeJson(value: any): string {
  if (value === undefined) {
    return 'null';
  }
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'bigint') {
      return JSON.stringify(value.toString());
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((elem) => (elem === undefined ? 'null' : canonicalizeJson(elem))).join(',') + ']';
  }
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  const entries = keys.map((key) => {
    return JSON.stringify(key) + ':' + canonicalizeJson(value[key]);
  });
  return '{' + entries.join(',') + '}';
}

export class LenderCommitmentService {
  /**
   * Preview a proposed lender investment commitment with transparent calculations,
   * indicative yield estimations, and real-time statutory limits check.
   */
  public static async previewLenderCommitment(params: {
    lenderId: bigint;
    authUserId: bigint;
    marketplaceListingId: bigint;
    proposedAmountPaise: bigint;
  }): Promise<CommitmentPreviewResult> {
    const { lenderId, authUserId, marketplaceListingId, proposedAmountPaise } = params;
    const db = await PostgresConnectionManager.getClient();

    // 1. Fetch listing details
    const listingRes = await db.query(
      `SELECT 
         id, 
         listing_uuid, 
         anonymized_borrower_code, 
         risk_grade, 
         risk_category, 
         credit_score, 
         score_label, 
         target_principal_paise, 
         funded_principal_paise, 
         remaining_principal_paise, 
         tenure_months, 
         interest_rate_bps, 
         apr_bps, 
         min_investment_slice_paise, 
         max_investment_slice_paise, 
         status
       FROM marketplace_listings
       WHERE id = $1;`,
      [marketplaceListingId.toString()]
    );

    if (listingRes.rows.length === 0) {
      throw new Error(`Marketplace opportunity ${marketplaceListingId} not found.`);
    }

    const listing = listingRes.rows[0];
    const tenureMonths = Number(listing.tenure_months);
    const interestRateBps = Number(listing.interest_rate_bps);
    const indicativeAnnualRatePercent = interestRateBps / 100;

    // 2. What this amount would bring back if every EMI were paid on time, on the reducing balance the agreement uses.
    // (Phase 94: this used flat interest on the full amount before, which showed far more interest than the loan pays.)
    const schedule = onTimeSchedule(proposedAmountPaise, interestRateBps, tenureMonths);
    const indicativeTotalInterestPaise = schedule?.totalInterestPaise ?? 0n;
    const indicativeTotalReceivablePaise = schedule?.totalPaise ?? proposedAmountPaise;
    const indicativeMonthlyEmiPaise = schedule?.emiPaise ?? 0n;

    // 3. Evaluate Exposures and Capacities
    const [lenderExposure, borrowerExposure, listingCapacity] = await Promise.all([
      LenderExposureService.calculateLenderExposure(
        lenderId,
        authUserId,
        proposedAmountPaise,
        undefined,
        db
      ),
      LenderExposureService.calculateSingleBorrowerExposure(
        lenderId,
        marketplaceListingId,
        proposedAmountPaise,
        undefined,
        db
      ),
      LenderExposureService.calculateListingCapacity(marketplaceListingId, db),
    ]);

    // 4. Determine Eligibility & Gather Ineligibility Reasons
    const ineligibilityReasons: string[] = [];

    // Verify Lender Due Diligence & KYC Eligibility (RBI Paragraph 23(1), 4(11) & 32(1))
    try {
      const lenderEligibility = await ParticipantEligibilityService.evaluateLenderEligibility(
        lenderId,
        'COMMITMENT_CREATION',
        proposedAmountPaise,
        db
      );
      if (!lenderEligibility.isEligible) {
        ineligibilityReasons.push(
          `Lender eligibility check failed (${lenderEligibility.decisionOutcome}): ${lenderEligibility.blockers.join('; ')}`
        );
      }
    } catch (err: any) {
      ineligibilityReasons.push(`Error evaluating lender eligibility: ${err.message}`);
    }

    if (proposedAmountPaise <= 0n) {
      ineligibilityReasons.push('Commitment amount must be greater than zero.');
    }

    if (proposedAmountPaise > STATUTORY_LIMITS.MAX_SINGLE_BORROWER_PAISE) {
      ineligibilityReasons.push(
        `Proposed commitment of ${Money.toRupeesString(
          proposedAmountPaise
        )} exceeds the RBI statutory single-borrower cap of ₹50,000 (5,000,000 paise) under Paragraph 28.`
      );
    }

    if (!listingCapacity.canAcceptCommitment) {
      ineligibilityReasons.push(
        listingCapacity.reason || 'Marketplace listing cannot accept investment commitments.'
      );
    } else {
      if (proposedAmountPaise > listingCapacity.remainingPrincipalPaise) {
        ineligibilityReasons.push(
          `Proposed commitment of ${Money.toRupeesString(
            proposedAmountPaise
          )} exceeds remaining listing capacity of ${Money.toRupeesString(
            listingCapacity.remainingPrincipalPaise
          )}.`
        );
      }
      if (proposedAmountPaise < listingCapacity.minInvestmentSlicePaise) {
        ineligibilityReasons.push(
          `Proposed commitment of ${Money.toRupeesString(
            proposedAmountPaise
          )} is below the minimum investment slice of ${Money.toRupeesString(
            listingCapacity.minInvestmentSlicePaise
          )}.`
        );
      }
    }

    if (borrowerExposure.isSingleBorrowerCapExceeded) {
      ineligibilityReasons.push(
        `Statutory single-borrower limit breach (Paragraph 28): Total projected exposure to this borrower across all P2P platforms (${Money.toRupeesString(
          borrowerExposure.totalProjectedBorrowerExposurePaise
        )}) exceeds statutory maximum of ₹50,000. Remaining headroom: ${Money.toRupeesString(
          borrowerExposure.remainingBorrowerHeadroomPaise
        )}.`
      );
    }

    if (lenderExposure.isStatutoryLimitExceeded) {
      if (!lenderExposure.hasValidCaNetWorthCert) {
        ineligibilityReasons.push(
          `Statutory aggregate P2P exposure limit breach (Paragraph 26): Total projected exposure across all P2P platforms (${Money.toRupeesString(
            lenderExposure.totalProjectedP2pExposurePaise
          )}) exceeds ₹10,00,000 without a certified practicing Chartered Accountant net-worth certificate certifying net worth >= ₹50,00,000. Remaining uncertified headroom: ${Money.toRupeesString(
            lenderExposure.remainingExposureHeadroomPaise
          )}.`
        );
      } else {
        ineligibilityReasons.push(
          `Statutory aggregate P2P exposure limit breach (Paragraph 26): Total projected exposure across all P2P platforms (${Money.toRupeesString(
            lenderExposure.totalProjectedP2pExposurePaise
          )}) exceeds the absolute statutory ceiling of ₹50,00,000. Remaining headroom: ${Money.toRupeesString(
            lenderExposure.remainingExposureHeadroomPaise
          )}.`
        );
      }
    }

    // Phase 24: Comprehensive Lender Due Diligence & KYC Verification Check
    try {
      const lenderEligibility = await ParticipantEligibilityService.evaluateLenderEligibility(
        lenderId,
        'COMMITMENT_CREATION',
        proposedAmountPaise
      );
      if (!lenderEligibility.isEligible) {
        ineligibilityReasons.push(
          ...lenderEligibility.blockers.map((b) => `Lender Due Diligence: ${b}`)
        );
      }
    } catch {
      // In test fixtures or environments where eligibility tables are not initialized, allow statutory limits to govern
    }

    const isEligible = ineligibilityReasons.length === 0;

    return {
      listingId: marketplaceListingId,
      listingUuid: listing.listing_uuid,
      anonymizedBorrowerCode: listing.anonymized_borrower_code,
      creditScore: listing.credit_score,
      scoreLabel: listing.score_label || 'BANKSCART INTERNAL SANDBOX ASSESSMENT',
      riskCategory: listing.risk_category || listing.risk_grade,
      targetPrincipalPaise: BigInt(listing.target_principal_paise),
      remainingPrincipalPaise: listingCapacity.remainingPrincipalPaise,
      proposedAmountPaise,
      tenureMonths,
      interestRateBps,
      indicativeAnnualRatePercent,
      indicativeTotalInterestPaise,
      indicativeTotalReceivablePaise,
      indicativeMonthlyEmiPaise,
      lenderExposure,
      borrowerExposure,
      listingCapacity,
      isEligible,
      ineligibilityReasons,
      statutoryDisclosures: STATUTORY_COMMITMENT_WARNINGS,
      simulationDisclaimer:
        'Indicative Yield Disclaimer: These calculations are estimates under sandbox simulation for discovery purposes only. Bankscart does NOT assure or guarantee any return of principal or interest under RBI Master Direction 2025 Paragraph 46. No actual funds are moved or reserved.',
    };
  }

  /**
   * Create an initial investment commitment draft in PENDING_CONFIRMATION status.
   * Performs idempotency check, limits validation, and captures immutable snapshots.
   */
  public static async createCommitmentDraft(
    params: CreateCommitmentDraftParams
  ): Promise<LenderCommitmentRecord> {
    const { lenderId, authUserId, marketplaceListingId, commitmentAmountPaise, idempotencyKey } =
      params;

    if (commitmentAmountPaise <= 0n) {
      throw new Error('Commitment amount must be greater than zero.');
    }

    if (commitmentAmountPaise > STATUTORY_LIMITS.MAX_SINGLE_BORROWER_PAISE) {
      throw new Error(
        `Commitment amount of ${Money.toRupeesString(
          commitmentAmountPaise
        )} exceeds the RBI statutory single-borrower cap of ₹50,000 (Paragraph 28).`
      );
    }

    const client = await PostgresConnectionManager.getClient();

    // Atomic transaction to validate caps, enforce idempotency under lock, and create draft
    if (!client.withTransaction) {
      throw new Error('Database client does not support transaction management.');
    }

    return await client.withTransaction(async (tx) => {
      // 1. Acquire advisory locks and serialize lender profile row FIRST to prevent TOCTOU races
      await LenderExposureService.acquireListingLock(marketplaceListingId, tx);
      await LenderExposureService.acquireLenderLock(lenderId, tx);
      await tx.query(
        `SELECT participant_id FROM lender_profiles WHERE participant_id = $1 FOR UPDATE;`,
        [lenderId.toString()]
      );

      // 1b. Check idempotency key under lock so concurrent retries cannot collide or duplicate
      if (idempotencyKey) {
        const existingIdemRes = await tx.query(
          `SELECT * FROM lender_commitments WHERE idempotency_key = $1 FOR UPDATE;`,
          [idempotencyKey]
        );
        if (existingIdemRes.rows.length > 0) {
          const existingRow = existingIdemRes.rows[0];
          if (BigInt(existingRow.lender_id) !== lenderId && BigInt(existingRow.auth_user_id) !== authUserId) {
            throw new Error('Unauthorized: Idempotency key belongs to a different lender.');
          }
          return this.mapCommitmentRow(existingRow);
        }
      }

      await assertNewBusinessAllowed(tx, { participantId: lenderId });
      await assertListingBorrowerAllowed(tx, marketplaceListingId, 'OTHER_CUSTOMER');

      // 1c. Check active commitment uniqueness under lock
      const existingActiveRes = await tx.query(
        `SELECT id, status FROM lender_commitments 
         WHERE lender_id = $1 AND marketplace_listing_id = $2 
           AND status IN ('PENDING_CONFIRMATION', 'COMMITTED')
         FOR UPDATE;`,
        [lenderId.toString(), marketplaceListingId.toString()]
      );
      if (existingActiveRes.rows.length > 0) {
        throw new Error(
          `An active investment commitment already exists for this opportunity (Status: ${existingActiveRes.rows[0].status}). Multiple active commitments to the same listing are not permitted.`
        );
      }

      // 2. Fetch and lock listing row
      const listingRes = await tx.query(
        `SELECT 
           id, 
           listing_uuid, 
           loan_request_id, 
           borrower_id,
           anonymized_borrower_code, 
           target_principal_paise, 
           funded_principal_paise, 
           remaining_principal_paise, 
           tenure_months, 
           interest_rate_bps, 
           apr_bps, 
           risk_category, 
           credit_score, 
           min_investment_slice_paise, 
           max_investment_slice_paise, 
           status
         FROM marketplace_listings
         WHERE id = $1 FOR UPDATE;`,
        [marketplaceListingId.toString()]
      );

      if (listingRes.rows.length === 0) {
        throw new Error(`Marketplace listing ${marketplaceListingId} not found.`);
      }

      const listing = listingRes.rows[0];
      if (listing.status !== 'ACTIVE') {
        throw new Error(`Listing is not available for investment (Status: ${listing.status}).`);
      }

      // Phase 24: Comprehensive Lender Due Diligence & KYC Verification
      const lenderEligibility = await ParticipantEligibilityService.evaluateLenderEligibility(
        lenderId,
        'COMMITMENT_CREATION',
        commitmentAmountPaise,
        tx
      );
      if (!lenderEligibility.isEligible) {
        throw new Error(
          `Lender eligibility verification failed: ${lenderEligibility.blockers.join('; ')}`
        );
      }

      const targetPrincipalPaise = BigInt(listing.target_principal_paise);
      const fundedPrincipalPaise = BigInt(listing.funded_principal_paise || 0);
      const remainingPrincipalPaise =
        targetPrincipalPaise > fundedPrincipalPaise
          ? targetPrincipalPaise - fundedPrincipalPaise
          : 0n;

      if (commitmentAmountPaise > remainingPrincipalPaise) {
        throw new Error(
          `Proposed commitment of ${Money.toRupeesString(
            commitmentAmountPaise
          )} exceeds remaining listing capacity of ${Money.toRupeesString(
            remainingPrincipalPaise
          )}.`
        );
      }

      const minInvestmentSlicePaise = BigInt(listing.min_investment_slice_paise || 10000);
      if (commitmentAmountPaise < minInvestmentSlicePaise) {
        throw new Error(
          `Proposed commitment is below the minimum investment slice of ${Money.toRupeesString(
            minInvestmentSlicePaise
          )}.`
        );
      }

      // 3. Verify Single Borrower Limit
      const borrowerExposure = await LenderExposureService.calculateSingleBorrowerExposure(
        lenderId,
        marketplaceListingId,
        commitmentAmountPaise,
        undefined,
        tx
      );
      if (borrowerExposure.isSingleBorrowerCapExceeded) {
        throw new Error(
          `Statutory single-borrower cap breach: Proposed commitment would cause total exposure to this borrower across all P2P platforms (${Money.toRupeesString(
            borrowerExposure.totalProjectedBorrowerExposurePaise
          )}) to exceed the statutory cap of ₹50,000 (Paragraph 28).`
        );
      }

      // 4. Verify Lender Aggregate Limit
      const lenderExposure = await LenderExposureService.calculateLenderExposure(
        lenderId,
        authUserId,
        commitmentAmountPaise,
        undefined,
        tx
      );
      if (lenderExposure.isStatutoryLimitExceeded) {
        if (!lenderExposure.hasValidCaNetWorthCert) {
          throw new Error(
            `Statutory aggregate P2P exposure cap breach: Proposed commitment would cause total P2P exposure (${Money.toRupeesString(
              lenderExposure.totalProjectedP2pExposurePaise
            )}) to exceed ₹10,00,000 without a practicing CA net-worth certificate (Paragraph 26).`
          );
        } else {
          throw new Error(
            `Statutory aggregate P2P exposure cap breach: Proposed commitment would cause total P2P exposure (${Money.toRupeesString(
              lenderExposure.totalProjectedP2pExposurePaise
            )}) to exceed the absolute statutory ceiling of ₹50,00,000 (Paragraph 26).`
          );
        }
      }

      // 5. Prepare Snapshots
      const termsSnapshot = {
        listingUuid: listing.listing_uuid,
        marketplaceListingId: marketplaceListingId.toString(),
        borrowerLoanRequestId: listing.loan_request_id ? listing.loan_request_id.toString() : null,
        borrowerId: listing.borrower_id ? listing.borrower_id.toString() : null,
        anonymizedBorrowerCode: listing.anonymized_borrower_code,
        targetPrincipalPaise: listing.target_principal_paise ? listing.target_principal_paise.toString() : null,
        commitmentAmountPaise: commitmentAmountPaise.toString(),
        tenureMonths: Number(listing.tenure_months),
        interestRateBps: Number(listing.interest_rate_bps),
        aprBps: listing.apr_bps !== null && listing.apr_bps !== undefined ? Number(listing.apr_bps) : null,
        riskCategory: listing.risk_category || null,
        creditScore: listing.credit_score !== null && listing.credit_score !== undefined ? Number(listing.credit_score) : null,
        termsVersion: 'BANKSCART_MODEL_A_V1',
        disclosuresVersion: 'RBI_P2P_2025_PARA46_V1',
        snapshotCreatedAt: new Date().toISOString(),
      };

      const exposureSnapshot = {
        lenderAggregateProjectedPaise: lenderExposure.totalProjectedP2pExposurePaise.toString(),
        singleBorrowerProjectedPaise:
          borrowerExposure.totalProjectedBorrowerExposurePaise.toString(),
        hasValidCaNetWorthCert: lenderExposure.hasValidCaNetWorthCert,
        applicableCapPaise: lenderExposure.applicableCapPaise.toString(),
        snapshotCreatedAt: new Date().toISOString(),
      };

      // 6. Insert into lender_commitments
      const insertRes = await tx.query(
        `INSERT INTO lender_commitments (
           lender_id,
           auth_user_id,
           marketplace_listing_id,
           borrower_loan_request_id,
           commitment_amount_paise,
           currency,
           status,
           idempotency_key,
           terms_snapshot,
           exposure_snapshot
         ) VALUES ($1, $2, $3, $4, $5, 'INR', 'PENDING_CONFIRMATION', $6, $7, $8)
         RETURNING *;`,
        [
          lenderId.toString(),
          authUserId.toString(),
          marketplaceListingId.toString(),
          listing.loan_request_id || null,
          commitmentAmountPaise.toString(),
          idempotencyKey || null,
          JSON.stringify(termsSnapshot),
          JSON.stringify(exposureSnapshot),
        ]
      );

      const row = insertRes.rows[0];

      // 7. Insert lifecycle audit event
      await tx.query(
        `INSERT INTO lender_commitment_lifecycle_events (
           commitment_id,
           commitment_uuid,
           from_status,
           to_status,
           actor_user_id,
           actor_role,
           event_reason,
           metadata
         ) VALUES ($1, $2, 'DRAFT', 'PENDING_CONFIRMATION', $3, 'LENDER', $4, $5);`,
        [
          row.id,
          row.commitment_uuid,
          authUserId.toString(),
          'Lender initiated affirmative investment commitment draft',
          JSON.stringify({
            amountPaise: commitmentAmountPaise.toString(),
            listingId: marketplaceListingId.toString(),
          }),
        ]
      );

      return this.mapCommitmentRow(row);
    });
  }

  /**
   * Confirm an investment commitment with affirmative Model A consent and statutory acknowledgments.
   * Atomically verifies exposure limits under row locks and updates listing funded principal.
   * Strictly maintains TOTAL FINANCIAL ISOLATION (0 loans, 0 escrow movements, 0 ledger entries).
   */
  public static async confirmLenderCommitmentWithConsent(
    params: ConfirmCommitmentParams
  ): Promise<LenderCommitmentRecord> {
    const {
      commitmentId,
      lenderId,
      authUserId,
      affirmativeBorrowerSelectionConsent,
      statutoryRiskDisclosureAcknowledged,
      singleBorrowerCapAcknowledged,
      aggregateExposureCapAcknowledged,
      idempotencyKey,
    } = params;

    // Enforce Model A and Statutory Disclosures
    if (!affirmativeBorrowerSelectionConsent) {
      throw new Error(
        'RBI Model A Mandate (Paragraph 34): Lenders must affirmatively select individual borrower opportunities. Automatic or non-affirmative allocation is strictly prohibited.'
      );
    }

    if (!statutoryRiskDisclosureAcknowledged) {
      throw new Error(
        'RBI Mandatory Risk Disclosure (Paragraph 46): Affirmative acknowledgment of P2P investment risks and absence of platform return guarantee is required.'
      );
    }

    if (!singleBorrowerCapAcknowledged) {
      throw new Error(
        'RBI Statutory Mandate (Paragraph 28): Acknowledgment of the ₹50,000 single borrower exposure limit across all P2P platforms is required.'
      );
    }

    if (!aggregateExposureCapAcknowledged) {
      throw new Error(
        'RBI Statutory Mandate (Paragraph 26): Acknowledgment of the aggregate P2P exposure limit and CA net-worth certification requirement is required.'
      );
    }

    const client = await PostgresConnectionManager.getClient();
    if (!client.withTransaction) {
      throw new Error('Database client does not support transaction management.');
    }

    const confirmed = await client.withTransaction(async (tx) => {
      // 1. Fetch commitment metadata without locking to determine listing ID and verify ownership
      const preCheckRes = await tx.query(
        `SELECT id, lender_id, auth_user_id, marketplace_listing_id, commitment_amount_paise, status
         FROM lender_commitments WHERE id = $1;`,
        [commitmentId.toString()]
      );

      if (preCheckRes.rows.length === 0) {
        throw new Error(`Commitment record ${commitmentId} not found.`);
      }

      const preCommit = preCheckRes.rows[0];

      // Verify ownership
      if (BigInt(preCommit.lender_id) !== lenderId && BigInt(preCommit.auth_user_id) !== authUserId) {
        throw new Error('Unauthorized: You are not authorized to confirm this commitment.');
      }

      // Check if already COMMITTED (Idempotent safe return)
      if (preCommit.status === 'COMMITTED') {
        const fullCommitRes = await tx.query(`SELECT * FROM lender_commitments WHERE id = $1;`, [commitmentId.toString()]);
        return this.mapCommitmentRow(fullCommitRes.rows[0]);
      }

      if (preCommit.status !== 'PENDING_CONFIRMATION' && preCommit.status !== 'DRAFT') {
        throw new Error(
          `Commitment cannot be confirmed in its current status (${preCommit.status}).`
        );
      }

      const listingId = BigInt(preCommit.marketplace_listing_id);
      await assertNewBusinessAllowed(tx, { participantId: lenderId });
      await assertListingBorrowerAllowed(tx, listingId, 'OTHER_CUSTOMER');
      const commitmentAmountPaise = BigInt(preCommit.commitment_amount_paise);

      // Acquire advisory locks
      await LenderExposureService.acquireListingLock(listingId, tx);
      await LenderExposureService.acquireLenderLock(lenderId, tx);

      // Lock in strictly ascending hierarchy order:
      // Level 2: lender_profiles
      await tx.query(
        `SELECT participant_id FROM lender_profiles WHERE participant_id = $1 FOR UPDATE;`,
        [lenderId.toString()]
      );

      // Level 4: marketplace_listings
      const listingRes = await tx.query(
        `SELECT 
           id, 
           listing_uuid,
           loan_request_id,
           borrower_id,
           anonymized_borrower_code,
           target_principal_paise, 
           funded_principal_paise, 
           remaining_principal_paise, 
           tenure_months,
           interest_rate_bps,
           apr_bps,
           risk_category,
           credit_score,
           status 
         FROM marketplace_listings 
         WHERE id = $1 FOR UPDATE;`,
        [listingId.toString()]
      );

      if (listingRes.rows.length === 0) {
        throw new Error(`Marketplace listing ${listingId} not found.`);
      }

      const listing = listingRes.rows[0];
      if (listing.status !== 'ACTIVE') {
        throw new Error(
          `Marketplace listing is no longer active (Status: ${listing.status}). Commitment cannot be confirmed.`
        );
      }

      // Level 5: lender_commitments (re-check status strictly AFTER acquiring row lock to prevent double commit)
      const commitRes = await tx.query(
        `SELECT * FROM lender_commitments WHERE id = $1 FOR UPDATE;`,
        [commitmentId.toString()]
      );
      const commitment = commitRes.rows[0];

      if (commitment.status === 'COMMITTED') {
        return this.mapCommitmentRow(commitment);
      }

      if (commitment.status !== 'PENDING_CONFIRMATION' && commitment.status !== 'DRAFT') {
        throw new Error(
          `Commitment cannot be confirmed in its current status (${commitment.status}).`
        );
      }

      // Phase 24: Comprehensive Lender Due Diligence & KYC Verification Check under lock
      const lenderEligibility = await ParticipantEligibilityService.evaluateLenderEligibility(
        lenderId,
        'COMMITMENT_CONFIRMATION',
        commitmentAmountPaise,
        tx
      );
      if (!lenderEligibility.isEligible) {
        throw new Error(
          `Lender eligibility confirmation failed: ${lenderEligibility.blockers.join('; ')}`
        );
      }

      // Terms Drift Check: Verify opportunity parameters have not changed since draft creation
      const termsSnapshot =
        typeof commitment.terms_snapshot === 'string'
          ? JSON.parse(commitment.terms_snapshot)
          : commitment.terms_snapshot || {};

      if (
        termsSnapshot.interestRateBps !== undefined &&
        Number(listing.interest_rate_bps) !== Number(termsSnapshot.interestRateBps)
      ) {
        throw new Error(
          `TERMS_CHANGED: Opportunity interest rate has changed since draft creation (${termsSnapshot.interestRateBps} bps -> ${listing.interest_rate_bps} bps). A new preview and affirmative consent are required.`
        );
      }
      if (
        termsSnapshot.tenureMonths !== undefined &&
        Number(listing.tenure_months) !== Number(termsSnapshot.tenureMonths)
      ) {
        throw new Error(
          `TERMS_CHANGED: Opportunity tenure has changed since draft creation (${termsSnapshot.tenureMonths} months -> ${listing.tenure_months} months). A new preview and affirmative consent are required.`
        );
      }
      if (
        termsSnapshot.targetPrincipalPaise !== undefined &&
        termsSnapshot.targetPrincipalPaise !== null &&
        listing.target_principal_paise?.toString() !== termsSnapshot.targetPrincipalPaise.toString()
      ) {
        throw new Error(
          `TERMS_CHANGED: Opportunity target principal has changed since draft creation (${termsSnapshot.targetPrincipalPaise} -> ${listing.target_principal_paise}). A new preview and affirmative consent are required.`
        );
      }
      if (
        termsSnapshot.aprBps !== undefined &&
        termsSnapshot.aprBps !== null &&
        listing.apr_bps !== null &&
        listing.apr_bps !== undefined &&
        Number(listing.apr_bps) !== Number(termsSnapshot.aprBps)
      ) {
        throw new Error(
          `TERMS_CHANGED: Opportunity APR has changed since draft creation (${termsSnapshot.aprBps} bps -> ${listing.apr_bps} bps). A new preview and affirmative consent are required.`
        );
      }
      if (
        termsSnapshot.riskCategory !== undefined &&
        termsSnapshot.riskCategory !== null &&
        listing.risk_category !== null &&
        listing.risk_category !== undefined &&
        listing.risk_category !== termsSnapshot.riskCategory
      ) {
        throw new Error(
          `TERMS_CHANGED: Opportunity risk category has changed since draft creation (${termsSnapshot.riskCategory} -> ${listing.risk_category}). A new preview and affirmative consent are required.`
        );
      }
      if (
        termsSnapshot.creditScore !== undefined &&
        termsSnapshot.creditScore !== null &&
        listing.credit_score !== null &&
        listing.credit_score !== undefined &&
        Number(listing.credit_score) !== Number(termsSnapshot.creditScore)
      ) {
        throw new Error(
          `TERMS_CHANGED: Opportunity credit score has changed since draft creation (${termsSnapshot.creditScore} -> ${listing.credit_score}). A new preview and affirmative consent are required.`
        );
      }
      if (
        termsSnapshot.borrowerId !== undefined &&
        termsSnapshot.borrowerId !== null &&
        listing.borrower_id !== null &&
        listing.borrower_id !== undefined &&
        listing.borrower_id.toString() !== termsSnapshot.borrowerId.toString()
      ) {
        throw new Error(
          `TERMS_CHANGED: Opportunity borrower identity has changed since draft creation (${termsSnapshot.borrowerId} -> ${listing.borrower_id}). A new preview and affirmative consent are required.`
        );
      }
      if (
        termsSnapshot.anonymizedBorrowerCode !== undefined &&
        termsSnapshot.anonymizedBorrowerCode !== null &&
        listing.anonymized_borrower_code !== termsSnapshot.anonymizedBorrowerCode
      ) {
        throw new Error(
          `TERMS_CHANGED: Opportunity borrower code has changed since draft creation (${termsSnapshot.anonymizedBorrowerCode} -> ${listing.anonymized_borrower_code}). A new preview and affirmative consent are required.`
        );
      }

      const targetPrincipalPaise = BigInt(listing.target_principal_paise);
      const currentFundedPaise = BigInt(listing.funded_principal_paise || 0);
      const remainingPrincipalPaise =
        targetPrincipalPaise > currentFundedPaise ? targetPrincipalPaise - currentFundedPaise : 0n;

      if (commitmentAmountPaise > remainingPrincipalPaise) {
        throw new Error(
          `Listing capacity exceeded: Remaining capacity is ${Money.toRupeesString(
            remainingPrincipalPaise
          )}, but commitment requires ${Money.toRupeesString(commitmentAmountPaise)}.`
        );
      }

      // 3. Re-verify exposures under atomic lock (Prevents race conditions)
      const borrowerExposure = await LenderExposureService.calculateSingleBorrowerExposure(
        lenderId,
        listingId,
        commitmentAmountPaise,
        commitmentId,
        tx
      );
      if (borrowerExposure.isSingleBorrowerCapExceeded) {
        throw new Error(
          `Statutory single-borrower cap breach: Total exposure to this borrower across all P2P platforms (${Money.toRupeesString(
            borrowerExposure.totalProjectedBorrowerExposurePaise
          )}) exceeds ₹50,000 (Paragraph 28).`
        );
      }

      const lenderExposure = await LenderExposureService.calculateLenderExposure(
        lenderId,
        authUserId,
        commitmentAmountPaise,
        commitmentId,
        tx
      );
      if (lenderExposure.isStatutoryLimitExceeded) {
        if (!lenderExposure.hasValidCaNetWorthCert) {
          throw new Error(
            `Statutory aggregate P2P exposure limit breach: Total exposure across all P2P platforms (${Money.toRupeesString(
              lenderExposure.totalProjectedP2pExposurePaise
            )}) exceeds ₹10,00,000 without a certified CA net-worth certificate (Paragraph 26).`
          );
        } else {
          throw new Error(
            `Statutory aggregate P2P exposure limit breach: Total exposure across all P2P platforms (${Money.toRupeesString(
              lenderExposure.totalProjectedP2pExposurePaise
            )}) exceeds ₹50,00,000 (Paragraph 26).`
          );
        }
      }

      // 4. Generate cryptographic consent hash binding exact accepted terms
      const termsSnapshotCanonical = canonicalizeJson(termsSnapshot);
      const termsSnapshotHash = crypto.createHash('sha256').update(termsSnapshotCanonical).digest('hex');

      const consentTimestamp = new Date().toISOString();
      const consentPayloadObj = {
        lenderId: lenderId.toString(),
        authUserId: authUserId.toString(),
        commitmentId: commitmentId.toString(),
        listingId: listingId.toString(),
        borrowerLoanRequestId: commitment.borrower_loan_request_id
          ? commitment.borrower_loan_request_id.toString()
          : (listing.loan_request_id ? listing.loan_request_id.toString() : null),
        amountPaise: commitmentAmountPaise.toString(),
        interestRateBps: listing.interest_rate_bps !== undefined
          ? Number(listing.interest_rate_bps)
          : Number(termsSnapshot.interestRateBps),
        tenureMonths: listing.tenure_months !== undefined
          ? Number(listing.tenure_months)
          : Number(termsSnapshot.tenureMonths),
        riskCategory: listing.risk_category || termsSnapshot.riskCategory || null,
        affirmativeBorrowerSelectionConsent,
        statutoryRiskDisclosureAcknowledged,
        singleBorrowerCapAcknowledged,
        aggregateExposureCapAcknowledged,
        termsVersion: termsSnapshot.termsVersion || 'BANKSCART_MODEL_A_V1',
        disclosuresVersion: termsSnapshot.disclosuresVersion || 'RBI_P2P_2025_PARA46_V1',
        termsSnapshotHash,
        consentTimestamp,
      };

      const canonicalConsentPayload = canonicalizeJson(consentPayloadObj);
      const consentHash = crypto.createHash('sha256').update(canonicalConsentPayload).digest('hex');

      // 5. Update commitment record to COMMITTED
      const updateCommitRes = await tx.query(
        `UPDATE lender_commitments
         SET status = 'COMMITTED',
             consent_timestamp = $1,
             consent_hash = $2,
             statutory_declarations_acknowledged = TRUE,
             ca_certificate_verified = $3,
             committed_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $4
         RETURNING *;`,
        [
          consentTimestamp,
          consentHash,
          lenderExposure.hasValidCaNetWorthCert,
          commitmentId.toString(),
        ]
      );

      // 6. Update marketplace listing funded principal
      const newFundedPrincipalPaise = currentFundedPaise + commitmentAmountPaise;
      const newRemainingPrincipalPaise =
        targetPrincipalPaise > newFundedPrincipalPaise
          ? targetPrincipalPaise - newFundedPrincipalPaise
          : 0n;
      const isFullyFunded = newRemainingPrincipalPaise === 0n;

      await tx.query(
        `UPDATE marketplace_listings
         SET funded_principal_paise = $1,
             remaining_principal_paise = $2,
             status = CASE WHEN $3 = TRUE THEN 'FULLY_FUNDED' ELSE status END,
             fully_funded_at = CASE WHEN $3 = TRUE THEN CURRENT_TIMESTAMP ELSE fully_funded_at END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $4;`,
        [
          newFundedPrincipalPaise.toString(),
          newRemainingPrincipalPaise.toString(),
          isFullyFunded,
          listingId.toString(),
        ]
      );

      // 7. Write immutable audit lifecycle event
      await tx.query(
        `INSERT INTO lender_commitment_lifecycle_events (
           commitment_id,
           commitment_uuid,
           from_status,
           to_status,
           actor_user_id,
           actor_role,
           event_reason,
           metadata
         ) VALUES ($1, $2, $3, 'COMMITTED', $4, 'LENDER', $5, $6);`,
        [
          commitment.id,
          commitment.commitment_uuid,
          commitment.status,
          authUserId.toString(),
          'Lender affirmatively confirmed investment commitment with statutory consent',
          JSON.stringify({
            consentHash,
            consentTimestamp,
            termsSnapshotHash,
            canonicalConsentPayload,
            amountPaise: commitmentAmountPaise.toString(),
            isListingFullyFunded: isFullyFunded,
            caCertificateVerified: lenderExposure.hasValidCaNetWorthCert,
          }),
        ]
      );

      return this.mapCommitmentRow(updateCommitRes.rows[0]);
    });
    // Phase 73: after commit — tell the lender, and everyone if the loan is now fully funded.
    await LifecycleHooks.commitmentConfirmed(commitmentId);
    return confirmed;
  }

  /**
   * Withdraw an investment commitment prior to loan generation and escrow settlement.
   * Releases listing capacity and updates audit lineage.
   */
  public static async withdrawLenderCommitment(
    params: WithdrawCommitmentParams
  ): Promise<LenderCommitmentRecord> {
    const { commitmentId, lenderId, authUserId, reason } = params;

    if (!reason || reason.trim().length === 0) {
      throw new Error('A valid reason for withdrawal must be provided.');
    }

    const client = await PostgresConnectionManager.getClient();
    if (!client.withTransaction) {
      throw new Error('Database client does not support transaction management.');
    }

    return await client.withTransaction(async (tx) => {
      // 1. Fetch commitment with row lock
      const commitRes = await tx.query(
        `SELECT * FROM lender_commitments WHERE id = $1 FOR UPDATE;`,
        [commitmentId.toString()]
      );

      if (commitRes.rows.length === 0) {
        throw new Error(`Commitment ${commitmentId} not found.`);
      }

      const commitment = commitRes.rows[0];

      if (BigInt(commitment.lender_id) !== lenderId && BigInt(commitment.auth_user_id) !== authUserId) {
        throw new Error('Unauthorized: You are not authorized to withdraw this commitment.');
      }

      if (commitment.status === 'WITHDRAWN') {
        return this.mapCommitmentRow(commitment);
      }

      if (commitment.status !== 'PENDING_CONFIRMATION' && commitment.status !== 'COMMITTED') {
        throw new Error(
          `Commitment cannot be withdrawn in its current status (${commitment.status}).`
        );
      }

      const wasCommitted = commitment.status === 'COMMITTED';
      const listingId = BigInt(commitment.marketplace_listing_id);
      const commitmentAmountPaise = BigInt(commitment.commitment_amount_paise);

      // 2. Lock listing row for update
      await LenderExposureService.acquireListingLock(listingId, tx);
      await tx.query(
        `SELECT id FROM marketplace_listings WHERE id = $1 FOR UPDATE;`,
        [listingId.toString()]
      );

      // 3. If it was COMMITTED, release listing capacity
      if (wasCommitted) {
        await tx.query(
          `UPDATE marketplace_listings
           SET funded_principal_paise = GREATEST(0, funded_principal_paise - $1),
               remaining_principal_paise = LEAST(target_principal_paise, remaining_principal_paise + $1),
               status = CASE WHEN status = 'FULLY_FUNDED' THEN 'ACTIVE' ELSE status END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $2;`,
          [commitmentAmountPaise.toString(), listingId.toString()]
        );
      }

      // 4. Update commitment record
      const updateRes = await tx.query(
        `UPDATE lender_commitments
         SET status = 'WITHDRAWN',
             withdrawn_reason = $1,
             withdrawn_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING *;`,
        [reason.trim(), commitmentId.toString()]
      );

      // 5. Insert audit lifecycle event
      await tx.query(
        `INSERT INTO lender_commitment_lifecycle_events (
           commitment_id,
           commitment_uuid,
           from_status,
           to_status,
           actor_user_id,
           actor_role,
           event_reason,
           metadata
         ) VALUES ($1, $2, $3, 'WITHDRAWN', $4, 'LENDER', $5, $6);`,
        [
          commitment.id,
          commitment.commitment_uuid,
          commitment.status,
          authUserId.toString(),
          reason.trim(),
          JSON.stringify({
            releasedAmountPaise: wasCommitted ? commitmentAmountPaise.toString() : '0',
          }),
        ]
      );

      // 5b. Invalidate any active loan formation readiness evaluations for this listing
      if (wasCommitted) {
        try {
          const { LoanFormationReadinessService } = await import('../loan-formation/readiness-service');
          await LoanFormationReadinessService.invalidateReadinessForListing(
            listingId,
            `Lender commitment ${commitment.id} (${commitmentAmountPaise} paise) withdrawn by lender.`,
            authUserId,
            tx
          );
        } catch (invalErr: any) {
          // If readiness tables do not exist yet in earlier phase migration tests, fail soft
          if (!invalErr.message?.includes('does not exist')) {
            throw invalErr;
          }
        }
      }

      return this.mapCommitmentRow(updateRes.rows[0]);
    });
  }

  /**
   * Fetch detailed commitment record along with its full audit event history.
   */
  public static async getLenderCommitmentDetails(
    commitmentId: bigint,
    lenderId?: bigint,
    isOperations: boolean = false
  ): Promise<{ commitment: LenderCommitmentRecord; events: CommitmentLifecycleEvent[] }> {
    const db = await PostgresConnectionManager.getClient();

    const commitRes = await db.query(
      `SELECT 
         c.*,
         m.anonymized_borrower_code,
         m.tenure_months,
         m.interest_rate_bps,
         m.status as listing_status
       FROM lender_commitments c
       JOIN marketplace_listings m ON c.marketplace_listing_id = m.id
       WHERE c.id = $1;`,
      [commitmentId.toString()]
    );

    if (commitRes.rows.length === 0) {
      throw new Error(`Commitment record ${commitmentId} not found.`);
    }

    const commitment = this.mapCommitmentRow(commitRes.rows[0]);

    // Tenant isolation
    if (!isOperations && (!lenderId || commitment.lenderId !== lenderId)) {
      throw new Error('Unauthorized: You are not authorized to view this commitment.');
    }

    // Fetch lifecycle audit events
    const eventsRes = await db.query(
      `SELECT * FROM lender_commitment_lifecycle_events 
       WHERE commitment_id = $1 
       ORDER BY created_at ASC, id ASC;`,
      [commitmentId.toString()]
    );

    const events: CommitmentLifecycleEvent[] = eventsRes.rows.map((r: any) => ({
      id: BigInt(r.id),
      commitmentId: BigInt(r.commitment_id),
      commitmentUuid: r.commitment_uuid,
      fromStatus: r.from_status || null,
      toStatus: r.to_status,
      actorUserId: r.actor_user_id ? BigInt(r.actor_user_id) : null,
      actorRole: r.actor_role,
      eventReason: r.event_reason,
      metadata: typeof r.metadata === 'string' ? JSON.parse(r.metadata) : r.metadata || {},
      createdAt: new Date(r.created_at).toISOString(),
    }));

    return { commitment, events };
  }

  /**
   * Fetch all commitments for a given lender with live portfolio and exposure summary.
   */
  public static async getLenderCommitmentPortfolio(
    lenderId: bigint,
    authUserId: bigint
  ): Promise<{
    commitments: LenderCommitmentRecord[];
    exposure: any;
    totalCommittedPaise: bigint;
    activeCommitmentsCount: number;
  }> {
    const db = await PostgresConnectionManager.getClient();

    const commitRes = await db.query(
      `SELECT 
         c.*,
         m.anonymized_borrower_code,
         m.tenure_months,
         m.interest_rate_bps,
         m.status as listing_status
       FROM lender_commitments c
       JOIN marketplace_listings m ON c.marketplace_listing_id = m.id
       WHERE c.lender_id = $1
       ORDER BY c.created_at DESC;`,
      [lenderId.toString()]
    );

    const commitments = commitRes.rows.map((r: any) => this.mapCommitmentRow(r));
    const exposure = await LenderExposureService.calculateLenderExposure(
      lenderId,
      authUserId,
      0n,
      undefined,
      db
    );

    let totalCommittedPaise = 0n;
    let activeCommitmentsCount = 0;
    for (const c of commitments) {
      if (c.status === 'COMMITTED') {
        totalCommittedPaise += c.commitmentAmountPaise;
        activeCommitmentsCount++;
      }
    }

    return {
      commitments,
      exposure,
      totalCommittedPaise,
      activeCommitmentsCount,
    };
  }

  /**
   * Deterministically verifies a consent hash against the canonical consent payload.
   */
  public static verifyConsentHash(
    payload: Record<string, any>,
    expectedHash: string
  ): boolean {
    const canonical = canonicalizeJson(payload);
    const computedHash = crypto.createHash('sha256').update(canonical).digest('hex');
    return computedHash === expectedHash;
  }

  /**
   * Helper to build a canonical consent payload object given commitment parameters.
   */
  public static buildCanonicalConsentPayload(params: {
    lenderId: bigint | string;
    authUserId: bigint | string;
    commitmentId: bigint | string;
    listingId: bigint | string;
    borrowerLoanRequestId?: string | null;
    amountPaise: bigint | string;
    interestRateBps: number;
    tenureMonths: number;
    riskCategory?: string | null;
    affirmativeBorrowerSelectionConsent: boolean;
    statutoryRiskDisclosureAcknowledged: boolean;
    singleBorrowerCapAcknowledged: boolean;
    aggregateExposureCapAcknowledged: boolean;
    termsVersion?: string;
    disclosuresVersion?: string;
    termsSnapshotHash: string;
    consentTimestamp: string;
  }): Record<string, any> {
    return {
      lenderId: params.lenderId.toString(),
      authUserId: params.authUserId.toString(),
      commitmentId: params.commitmentId.toString(),
      listingId: params.listingId.toString(),
      borrowerLoanRequestId: params.borrowerLoanRequestId || null,
      amountPaise: params.amountPaise.toString(),
      interestRateBps: Number(params.interestRateBps),
      tenureMonths: Number(params.tenureMonths),
      riskCategory: params.riskCategory || null,
      affirmativeBorrowerSelectionConsent: Boolean(params.affirmativeBorrowerSelectionConsent),
      statutoryRiskDisclosureAcknowledged: Boolean(params.statutoryRiskDisclosureAcknowledged),
      singleBorrowerCapAcknowledged: Boolean(params.singleBorrowerCapAcknowledged),
      aggregateExposureCapAcknowledged: Boolean(params.aggregateExposureCapAcknowledged),
      termsVersion: params.termsVersion || 'BANKSCART_MODEL_A_V1',
      disclosuresVersion: params.disclosuresVersion || 'RBI_P2P_2025_PARA46_V1',
      termsSnapshotHash: params.termsSnapshotHash,
      consentTimestamp: params.consentTimestamp,
    };
  }

  private static mapCommitmentRow(row: any): LenderCommitmentRecord {
    const tenureMonths = row.tenure_months ? Number(row.tenure_months) : undefined;
    const interestRateBps = row.interest_rate_bps ? Number(row.interest_rate_bps) : undefined;
    const commitmentAmountPaise = BigInt(row.commitment_amount_paise);

    let indicativeMonthlyEmiPaise: bigint | undefined;
    let indicativeTotalReceivablePaise: bigint | undefined;

    if (tenureMonths && interestRateBps) {
      const schedule = onTimeSchedule(commitmentAmountPaise, interestRateBps, tenureMonths);
      indicativeTotalReceivablePaise = schedule?.totalPaise;
      indicativeMonthlyEmiPaise = schedule?.emiPaise;
    }

    return {
      id: BigInt(row.id),
      commitmentUuid: row.commitment_uuid,
      lenderId: BigInt(row.lender_id),
      authUserId: BigInt(row.auth_user_id),
      marketplaceListingId: BigInt(row.marketplace_listing_id),
      borrowerLoanRequestId: row.borrower_loan_request_id || null,
      commitmentAmountPaise,
      currency: row.currency || 'INR',
      status: row.status as CommitmentStatus,
      idempotencyKey: row.idempotency_key || null,
      termsSnapshot:
        typeof row.terms_snapshot === 'string'
          ? JSON.parse(row.terms_snapshot)
          : row.terms_snapshot || {},
      exposureSnapshot:
        typeof row.exposure_snapshot === 'string'
          ? JSON.parse(row.exposure_snapshot)
          : row.exposure_snapshot || {},
      consentTimestamp: row.consent_timestamp
        ? new Date(row.consent_timestamp).toISOString()
        : null,
      consentHash: row.consent_hash || null,
      statutoryDeclarationsAcknowledged: Boolean(row.statutory_declarations_acknowledged),
      caCertificateVerified: Boolean(row.ca_certificate_verified),
      cancellationReason: row.cancellation_reason || null,
      withdrawnReason: row.withdrawn_reason || null,
      withdrawnAt: row.withdrawn_at ? new Date(row.withdrawn_at).toISOString() : null,
      committedAt: row.committed_at ? new Date(row.committed_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
      anonymizedBorrowerCode: row.anonymized_borrower_code,
      tenureMonths,
      interestRateBps,
      indicativeMonthlyEmiPaise,
      indicativeTotalReceivablePaise,
      listingStatus: row.listing_status,
    };
  }
}
