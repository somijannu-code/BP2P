// =============================================================================
// Model A P2P Loan Agreement Service
// Phase 25: Lifecycle State Machine, Versioning, and Cryptographic Acceptance
//
// Regulatory Baseline:
//   - RBI Master Direction – NBFC-P2P Directions, 2025:
//       Paragraph 23: Participant Due Diligence
//       Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap
//       Paragraph 29: 36 Months Maximum Loan Tenure Cap
//       Paragraph 34: Execution of Loan Contracts Before Disbursement (Model A)
//       Paragraph 40: Required Disclosures (Commercial Terms & Counterparties)
//       Paragraph 46: Risk Declarations & Prohibition on Assured Returns
//
// Invariants:
//   - Total Financial Isolation: Exactly 0 money movement or loan formation.
//   - Append-only audit logging: No mutation or deletion.
//   - Decimal-safe integer-paise calculations.
// =============================================================================

import { assertAgreementPartiesAllowed, assertNewBusinessAllowed } from '@/lib/compliance/account-blocks';
import crypto from 'crypto';
import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';
import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import { Money } from '../financial/money';
import { hashCanonicalTerms, canonicalizeTerms } from './canonical-hasher';
import { AgreementTemplateRenderer } from './template-renderer';
import { addCalendarMonths, istBusinessDate } from '../servicing/date-utils';
import {
  CanonicalAgreementTerms,
  LoanAgreementStatus,
  LoanAgreementVersionStatus,
  AgreementAcceptanceStatus,
  AgreementAcceptanceMethod,
  P2pLoanAgreementRecord,
  P2pLoanAgreementVersionRecord,
  P2pLoanAgreementAcceptanceRecord,
} from './types';

function safeJsonStringify(data: any): string {
  return JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value));
}

export class LoanAgreementService {
  /**
   * Helper to execute with provided client or fallback to connection manager
   */
  private static async withClient<T>(
    operation: (client: DatabaseClient) => Promise<T>,
    externalClient?: DatabaseClient
  ): Promise<T> {
    const client = externalClient || (await PostgresConnectionManager.getClient());
    return operation(client);
  }

  /**
   * Helper to execute within a database transaction (BEGIN ... COMMIT/ROLLBACK)
   */
  private static async withTransaction<T>(
    operation: (client: DatabaseClient) => Promise<T>,
    externalClient?: DatabaseClient
  ): Promise<T> {
    const client = externalClient || (await PostgresConnectionManager.getClient());
    if (client.withTransaction) {
      return client.withTransaction(operation);
    }
    await client.query('BEGIN;');
    try {
      const result = await operation(client);
      await client.query('COMMIT;');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK;');
      } catch {}
      throw err;
    }
  }

  /**
   * Helper to inspect and expire a lapsed agreement in an independent transaction
   */
  private static async checkAndExpireIfLapsed(
    agreementId: bigint,
    actorUserId: bigint,
    actorRole: string,
    dbClient?: DatabaseClient
  ): Promise<void> {
    const client = dbClient || (await PostgresConnectionManager.getClient());
    const res = await client.query(
      `SELECT id, agreement_uuid, status, expires_at FROM p2p_loan_agreements WHERE id = $1;`,
      [agreementId.toString()]
    );
    if (res.rows.length === 0) return;
    const ag = res.rows[0];
    if (new Date(ag.expires_at) <= new Date() && !['CANCELLED', 'EXPIRED', 'REJECTED'].includes(ag.status)) {
      await client.query(
        `UPDATE p2p_loan_agreements
         SET status = 'EXPIRED', is_pre_disbursement_ready = FALSE, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1;`,
        [ag.id]
      );
      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'AGREEMENT_EXPIRED', $3, $4, $5, 'EXPIRED', $6, $7);`,
        [
          ag.id,
          ag.agreement_uuid,
          actorUserId.toString(),
          actorRole,
          ag.status,
          `Agreement ${ag.id} automatically marked EXPIRED due to passing expires_at deadline (${ag.expires_at}).`,
          JSON.stringify({ agreementId: ag.id, previousStatus: ag.status }),
        ]
      );
      throw new Error(`AGREEMENT_EXPIRED: Agreement expired on ${ag.expires_at}`);
    }
  }

  /**
   * Generates a new P2P Loan Agreement Draft from an approved Loan Formation Readiness Evaluation
   */
  public static async createAgreementDraft(
    readinessEvaluationId: bigint,
    actorUserId: bigint,
    actorRole: string = 'OPERATIONS_MAKER',
    dbClient?: DatabaseClient
  ): Promise<{ agreement: P2pLoanAgreementRecord; version: P2pLoanAgreementVersionRecord }> {
    if (!['OPERATIONS_MAKER', 'ADMIN', 'OPERATIONS'].includes(actorRole)) {
      throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${actorRole}' is not authorized to draft loan agreements.`);
    }

    return this.withTransaction(async (client) => {
      // 1. Verify and lock the readiness evaluation
      const lockRes = await client.query(
        `SELECT id FROM loan_formation_readiness_evaluations WHERE id = $1 FOR UPDATE;`,
        [readinessEvaluationId.toString()]
      );
      if (lockRes.rows.length === 0) {
        throw new Error(`READINESS_EVALUATION_NOT_FOUND: No evaluation found with ID ${readinessEvaluationId}`);
      }

      const evalRes = await client.query(
        `SELECT e.*, r.id as req_id, r.borrower_id as req_borrower_id, r.requested_amount_paise,
                r.requested_tenure_months, r.loan_purpose,
                COALESCE(l.indicative_interest_rate_bps, 1400) as interest_rate_bps
         FROM loan_formation_readiness_evaluations e
         JOIN borrower_loan_requests r ON e.loan_request_id = r.id
         LEFT JOIN marketplace_listings l ON e.marketplace_listing_id = l.id
         WHERE e.id = $1;`,
        [readinessEvaluationId.toString()]
      );

      const evaluation = evalRes.rows[0];
      if (!evaluation.is_formation_ready || evaluation.readiness_status !== 'FORMATION_READY') {
        throw new Error(
          `READINESS_NOT_APPROVED: Cannot create agreement. Evaluation ${readinessEvaluationId} has status '${evaluation.readiness_status}' and is_formation_ready=${evaluation.is_formation_ready}.`
        );
      }

      // Check if an active agreement already exists for this loan request
      const existingRes = await client.query(
        `SELECT id, agreement_number, status FROM p2p_loan_agreements
         WHERE loan_request_id = $1 AND status NOT IN ('CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED', 'INVALIDATED')
         LIMIT 1;`,
        [evaluation.loan_request_id]
      );
      if (existingRes.rows.length > 0) {
        throw new Error(
          `ACTIVE_AGREEMENT_EXISTS: An active agreement (${existingRes.rows[0].agreement_number}) already exists for loan request ${evaluation.loan_request_id}.`
        );
      }

      // 2. Query borrower details
      const borrowerId = BigInt(evaluation.borrower_id);
      const borrowerRes = await client.query(
        `SELECT p.id, p.mobile_number, p.email,
                COALESCE(i.full_legal_name, 'Borrower ' || p.id) as full_legal_name,
                COALESCE(i.pan_masked, 'XXXXX9999X') as pan_masked
         FROM participants p
         LEFT JOIN identity_records i ON p.id = i.participant_id
         WHERE p.id = $1;`,
        [borrowerId.toString()]
      );
      const borrower = borrowerRes.rows[0];

      // 3. Query approved individual lender commitments
      const commitmentsRes = await client.query(
        `SELECT c.id, c.lender_id, c.commitment_amount_paise as committed_amount_paise, c.status
         FROM lender_commitments c
         WHERE c.borrower_loan_request_id = $1 AND c.status IN ('COMMITTED', 'CONFIRMED')
         ORDER BY c.commitment_amount_paise DESC, c.id ASC;`,
        [evaluation.loan_request_id]
      );

      if (commitmentsRes.rows.length === 0) {
        throw new Error(`NO_CONFIRMED_COMMITMENTS: No confirmed commitments found for loan request ${evaluation.loan_request_id}`);
      }

      const commitments = commitmentsRes.rows;
      const principalPaise = BigInt(evaluation.requested_amount_paise || evaluation.requested_principal_paise);
      const interestRateBps = Number(evaluation.interest_rate_bps || 1400);
      let snapshotObj: any = evaluation.readiness_snapshot;
      if (typeof snapshotObj === 'string') {
        try { snapshotObj = JSON.parse(snapshotObj); } catch {}
      }
      const tenureMonths = Number(
        snapshotObj?.tenureMonths ||
        evaluation.requested_tenure_months ||
        evaluation.tenure_months ||
        12
      );

      // Verify tenure complies with RBI Para 29
      if (tenureMonths <= 0 || tenureMonths > 36) {
        throw new Error(`TENURE_CAP_EXCEEDED: Tenure of ${tenureMonths} months exceeds RBI statutory maximum of 36 months.`);
      }

      // 4. Financial Calculations using Money model
      const monthlyEmiPaise = Money.calculateMonthlyEMI(principalPaise, interestRateBps, tenureMonths);
      const rawAmortization = Money.generateAmortizationSchedule(principalPaise, interestRateBps, tenureMonths);

      const totalRepaymentPaise = rawAmortization.reduce(
        (sum, leg) => sum + leg.totalInstallmentPaise,
        0n
      );
      const totalInterestPaise = totalRepaymentPaise - principalPaise;
      const originationFeePaise = (principalPaise * 150n) / 10000n; // 1.5% origination fee (150 bps)

      // 5. Compute individual lender shares down to the exact paisa
      let cumulativeSharesBps = 0;
      const lenderParticipations: CanonicalAgreementTerms['lenderParticipations'] = commitments.map((c, idx) => {
        const committedAmt = BigInt(c.committed_amount_paise);

        // RBI Para 28 cap check
        if (committedAmt > 5000000n) {
          throw new Error(
            `SINGLE_LENDER_CAP_EXCEEDED: Lender ${c.lender_id} commitment of ${committedAmt} paise exceeds statutory limit of ₹50,000 (5,000,000 paise).`
          );
        }

        let shareBps = Number((committedAmt * 10000n) / principalPaise);
        if (idx === commitments.length - 1) {
          // Final leg absorbs rounding in bps to guarantee exact 10,000 bps (100%)
          shareBps = 10000 - cumulativeSharesBps;
        } else {
          cumulativeSharesBps += shareBps;
        }

        const monthlyEmiSharePaise = (monthlyEmiPaise * BigInt(shareBps)) / 10000n;
        const totalLenderRepaymentPaise = (totalRepaymentPaise * BigInt(shareBps)) / 10000n;

        return {
          lenderId: BigInt(c.lender_id),
          commitmentId: BigInt(c.id),
          committedAmountPaise: committedAmt,
          shareBps,
          monthlyEmiSharePaise,
          totalLenderRepaymentPaise,
        };
      });

      // Format Amortization Schedule with dates (strict calendar month arithmetic with month-end clamping)
      const baseDateStr = istBusinessDate();
      const amortizationSchedule = rawAmortization.map((leg) => {
        const dueDateStr = addCalendarMonths(baseDateStr, leg.installmentNumber);
        return {
          installmentNumber: leg.installmentNumber,
          dueDate: dueDateStr,
          emiAmountPaise: leg.totalInstallmentPaise,
          principalComponentPaise: leg.principalDuePaise,
          interestComponentPaise: leg.interestDuePaise,
          closingPrincipalBalancePaise: leg.remainingPrincipalPaise,
        };
      });

      // 6. Generate Agreement Number & Canonical Terms
      const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const randomSuffix = crypto.randomInt(100000, 1000000);
      const agreementNumber = `BKC-P2P-${datePart}-${randomSuffix}`;
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7-day acceptance window

      const canonicalTerms: CanonicalAgreementTerms = {
        agreementNumber,
        versionNumber: 1,
        loanRequestId: evaluation.loan_request_id,
        readinessEvaluationId: BigInt(evaluation.id),
        marketplaceListingId: evaluation.marketplace_listing_id ? BigInt(evaluation.marketplace_listing_id) : undefined,
        borrowerId,
        borrowerName: borrower.full_legal_name,
        borrowerPanMasked: borrower.pan_masked,
        principalAmountPaise: principalPaise,
        interestRateBps,
        tenureMonths,
        monthlyEmiPaise,
        totalRepaymentPaise,
        totalInterestPaise,
        originationFeePaise,
        lenderParticipations,
        amortizationSchedule,
        regulatoryDisclosures: {
          rbiParagraph40Disclosures:
            'Mandatory disclosures pursuant to RBI NBFC-P2P Directions 2025 Paragraph 40: Complete disclosure of borrower credit assessment, counterparty participant IDs, individual investment amounts, interest rate basis, and fee structure.',
          rbiParagraph46RiskWarning:
            'Statutory Risk Warning under RBI NBFC-P2P Directions 2025 Paragraph 46: Peer-to-peer lending is uncollateralized and carries credit risk. The risk of default rests entirely with the individual lenders.',
          noAssuredReturnsNotice:
            'Bankscart P2P platform strictly prohibits and does not offer assured, guaranteed, or protected returns of any kind.',
          noPlatformGuaranteeNotice:
            'The platform acts strictly as an intermediary under Model A manual marketplace and does not guarantee loan principal or interest repayment.',
          grievanceRedressalOfficer: 'Grievance Officer: compliance@bankscart.in | Phone: 1800-P2P-HELP',
          interestCalculationBasis: 'Monthly Reducing Balance at actual/365 day convention',
          latePaymentChargesBps: 200, // 2% per month default fee
          gracePeriodDays: 3,
        },
        governingLaw: 'Laws of India and RBI NBFC-P2P Master Directions 2025',
        createdAt: new Date().toISOString(),
        expiresAt: expiresAt.toISOString(),
      };

      const contentHash = hashCanonicalTerms(canonicalTerms);
      const renderedText = AgreementTemplateRenderer.renderAgreementSummary(canonicalTerms);

      // 7. Insert into p2p_loan_agreements
      const agreementInsertRes = await client.query(
        `INSERT INTO p2p_loan_agreements (
            agreement_number, loan_request_id, readiness_evaluation_id, marketplace_listing_id,
            borrower_id, current_version_number, status, principal_amount_paise, interest_rate_bps,
            tenure_months, monthly_emi_paise, total_repayment_paise, origination_fee_paise,
            participating_lenders_count, accepted_lenders_count, borrower_accepted, all_parties_accepted,
            is_pre_disbursement_ready, expires_at
         ) VALUES ($1, $2, $3, $4, $5, 1, 'AGREEMENT_DRAFT', $6, $7, $8, $9, $10, $11, $12, 0, FALSE, FALSE, FALSE, $13)
         RETURNING *;`,
        [
          agreementNumber,
          evaluation.loan_request_id,
          evaluation.id,
          evaluation.marketplace_listing_id || null,
          borrowerId.toString(),
          principalPaise.toString(),
          interestRateBps,
          tenureMonths,
          monthlyEmiPaise.toString(),
          totalRepaymentPaise.toString(),
          originationFeePaise.toString(),
          lenderParticipations.length,
          expiresAt.toISOString(),
        ]
      );
      const agreement = agreementInsertRes.rows[0];

      // 8. Insert into p2p_loan_agreement_versions
      const versionInsertRes = await client.query(
        `INSERT INTO p2p_loan_agreement_versions (
            agreement_id, version_number, content_hash, agreement_terms, rendered_agreement_text, status
         ) VALUES ($1, 1, $2, $3, $4, 'ACTIVE')
         RETURNING *;`,
        [agreement.id, contentHash, safeJsonStringify(canonicalizeTerms(canonicalTerms)), renderedText]
      );
      const version = versionInsertRes.rows[0];

      // 9. Insert lender participations
      for (const part of lenderParticipations) {
        await client.query(
          `INSERT INTO p2p_loan_agreement_lender_participations (
              agreement_id, agreement_version_id, commitment_id, lender_id,
              committed_amount_paise, share_bps, monthly_emi_share_paise
           ) VALUES ($1, $2, $3, $4, $5, $6, $7);`,
          [
            agreement.id,
            version.id,
            part.commitmentId.toString(),
            part.lenderId.toString(),
            part.committedAmountPaise.toString(),
            part.shareBps,
            part.monthlyEmiSharePaise.toString(),
          ]
        );
      }

      // 10. Write append-only audit event
      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'AGREEMENT_DRAFT_CREATED', $3, $4, NULL, 'AGREEMENT_DRAFT', $5, $6);`,
        [
          agreement.id,
          agreement.agreement_uuid,
          actorUserId ? actorUserId.toString() : null,
          actorRole,
          `Generated draft agreement ${agreementNumber} v1 with hash ${contentHash.substring(0, 16)}...`,
          JSON.stringify({ contentHash, versionNumber: 1, lendersCount: lenderParticipations.length }),
        ]
      );

      return { agreement, version };
    }, dbClient);
  }

  /**
   * Publishes a draft agreement, making it pending acceptance by borrower and lenders
   */
  public static async publishAgreementForAcceptance(
    agreementId: bigint,
    actorUserId: bigint,
    actorRole: string = 'OPERATIONS_MAKER',
    dbClient?: DatabaseClient
  ): Promise<P2pLoanAgreementRecord> {
    await this.checkAndExpireIfLapsed(agreementId, actorUserId, actorRole, dbClient);
    const published = await this.withTransaction(async (client) => {
      const res = await client.query(
        `SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`,
        [agreementId.toString()]
      );
      if (res.rows.length === 0) {
        throw new Error(`AGREEMENT_NOT_FOUND: No agreement found with ID ${agreementId}`);
      }
      const agreement = res.rows[0];

      if (agreement.status !== 'AGREEMENT_DRAFT') {
        throw new Error(`INVALID_TRANSITION: Cannot publish agreement with status '${agreement.status}'. Must be 'AGREEMENT_DRAFT'.`);
      }

      if (new Date(agreement.expires_at) <= new Date()) {
        await client.query(
          `UPDATE p2p_loan_agreements
           SET status = 'EXPIRED', is_pre_disbursement_ready = FALSE, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1;`,
          [agreement.id]
        );
        await client.query(
          `INSERT INTO p2p_loan_agreement_audit_events (
              agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
              from_status, to_status, notes, payload
           ) VALUES ($1, $2, 'AGREEMENT_EXPIRED', $3, $4, $5, 'EXPIRED', $6, $7);`,
          [
            agreement.id,
            agreement.agreement_uuid,
            actorUserId.toString(),
            actorRole,
            agreement.status,
            `Agreement ${agreement.id} expired on ${agreement.expires_at}.`,
            JSON.stringify({ agreementId: agreement.id }),
          ]
        );
        throw new Error(`AGREEMENT_EXPIRED: Agreement expired on ${agreement.expires_at}`);
      }

      const updateRes = await client.query(
        `UPDATE p2p_loan_agreements
         SET status = 'AGREEMENT_PENDING_ACCEPTANCE', updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *;`,
        [agreementId.toString()]
      );
      const updatedAgreement = updateRes.rows[0];

      // Cancel active repayment schedule and all unpaid installments for this agreement (neutralize delinquency metrics)
      await client.query(
        `UPDATE p2p_repayment_schedules
         SET status = 'CANCELLED',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1 AND status NOT IN ('CANCELLED', 'COMPLETED', 'SETTLED');`,
        [agreementId.toString()]
      );

      await client.query(
        `UPDATE p2p_repayment_installments
         SET status = 'CANCELLED',
             dpd = 0,
             dpd_bucket = 'NOT_DUE',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1 AND status NOT IN ('PAID', 'CANCELLED');`,
        [agreementId.toString()]
      );

      await client.query(
        `UPDATE p2p_servicing_cases
         SET case_status = 'CLOSED',
             current_dpd = 0,
             dpd_bucket = 'NOT_DUE',
             total_overdue_paise = 0,
             oldest_unpaid_due_date = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1;`,
        [agreementId.toString()]
      );

      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'AGREEMENT_PUBLISHED_FOR_ACCEPTANCE', $3, $4, 'AGREEMENT_DRAFT', 'AGREEMENT_PENDING_ACCEPTANCE', $5, $6);`,
        [
          agreementId.toString(),
          agreement.agreement_uuid,
          actorUserId.toString(),
          actorRole,
          'Agreement published for borrower and individual lender acceptances.',
          JSON.stringify({ agreementNumber: agreement.agreement_number }),
        ]
      );

      return updatedAgreement;
    }, dbClient);
    if (!dbClient) await LifecycleHooks.agreementPublished(agreementId);
    return published;
  }

  /**
   * Records explicit affirmative acceptance by the borrower
   */
  public static async recordBorrowerAcceptance(
    agreementId: bigint,
    borrowerParticipantId: bigint,
    borrowerUserId: bigint,
    expectedContentHash: string,
    ipAddress: string = '127.0.0.1',
    userAgent: string = 'Bankscart-Browser/1.0',
    dbClient?: DatabaseClient,
    acceptanceMethod: AgreementAcceptanceMethod = 'EXPLICIT_AFFIRMATIVE_CLICK'
  ): Promise<{ agreement: P2pLoanAgreementRecord; acceptance: P2pLoanAgreementAcceptanceRecord }> {
    if (acceptanceMethod === 'DIGITAL_SIGNATURE') {
      throw new Error(
        `UNSUPPORTED_SIGNATURE_METHOD: 'DIGITAL_SIGNATURE' is a reserved future method under IT Act 2000 Section 3/3A and cannot be used without a licensed Certifying Authority eSign integration.`
      );
    }
    if (acceptanceMethod !== 'EXPLICIT_AFFIRMATIVE_CLICK') {
      throw new Error(`UNSUPPORTED_ACCEPTANCE_METHOD: Acceptance method '${acceptanceMethod}' is not supported in the sandbox environment.`);
    }

    await this.checkAndExpireIfLapsed(agreementId, borrowerUserId, 'BORROWER', dbClient);
    return this.withTransaction(async (client) => {
      const agreementRes = await client.query(
        `SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`,
        [agreementId.toString()]
      );
      if (agreementRes.rows.length === 0) {
        throw new Error(`AGREEMENT_NOT_FOUND: No agreement found with ID ${agreementId}`);
      }
      const agreement = agreementRes.rows[0];
      await assertNewBusinessAllowed(client, { participantId: borrowerParticipantId });
      await assertAgreementPartiesAllowed(client, agreementId, 'OTHER_CUSTOMER');

      if (['CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED', 'INVALIDATED'].includes(agreement.status)) {
        throw new Error(
          `INVALID_STATE_FOR_ACCEPTANCE: Agreement status is '${agreement.status}'. Must be 'AGREEMENT_PENDING_ACCEPTANCE' or 'PARTIAL_ACCEPTANCE'.`
        );
      }

      // Lifecycle checks
      if (!['AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE'].includes(agreement.status)) {
        throw new Error(
          `INVALID_STATE_FOR_ACCEPTANCE: Agreement status is '${agreement.status}'. Must be 'AGREEMENT_PENDING_ACCEPTANCE' or 'PARTIAL_ACCEPTANCE'.`
        );
      }

      if (new Date(agreement.expires_at) <= new Date()) {
        await client.query(
          `UPDATE p2p_loan_agreements
           SET status = 'EXPIRED', is_pre_disbursement_ready = FALSE, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1;`,
          [agreement.id]
        );
        await client.query(
          `INSERT INTO p2p_loan_agreement_audit_events (
              agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
              from_status, to_status, notes, payload
           ) VALUES ($1, $2, 'AGREEMENT_EXPIRED', $3, 'BORROWER', $4, 'EXPIRED', $5, $6);`,
          [
            agreement.id,
            agreement.agreement_uuid,
            borrowerUserId.toString(),
            agreement.status,
            `Agreement ${agreement.id} expired on ${agreement.expires_at}.`,
            JSON.stringify({ agreementId: agreement.id }),
          ]
        );
        throw new Error(`AGREEMENT_EXPIRED: Agreement expired on ${agreement.expires_at}`);
      }

      // Authorization / BOLA check
      if (BigInt(agreement.borrower_id) !== borrowerParticipantId) {
        throw new Error(`UNAUTHORIZED_BORROWER: Participant ${borrowerParticipantId} is not the borrower for agreement ${agreementId}.`);
      }

      // Get active version
      const versionRes = await client.query(
        `SELECT * FROM p2p_loan_agreement_versions
         WHERE agreement_id = $1 AND version_number = $2 AND status = 'ACTIVE';`,
        [agreementId.toString(), agreement.current_version_number]
      );
      if (versionRes.rows.length === 0) {
        throw new Error(`ACTIVE_VERSION_NOT_FOUND: No active version ${agreement.current_version_number} found for agreement ${agreementId}`);
      }
      const activeVersion = versionRes.rows[0];

      // Content Hash Integrity Check
      if (activeVersion.content_hash !== expectedContentHash) {
        throw new Error(
          `CONTENT_HASH_MISMATCH: Provided hash '${expectedContentHash}' does not match active agreement hash '${activeVersion.content_hash}'. Terms may have been modified.`
        );
      }

      // Check for duplicate acceptance
      const existingAcceptance = await client.query(
        `SELECT * FROM p2p_loan_agreement_acceptances
         WHERE agreement_version_id = $1 AND participant_id = $2;`,
        [activeVersion.id, borrowerParticipantId.toString()]
      );
      if (existingAcceptance.rows.length > 0) {
        throw new Error(`DUPLICATE_ACCEPTANCE: Borrower ${borrowerParticipantId} has already accepted agreement version ${agreement.current_version_number}.`);
      }

      // Record acceptance
      const acceptanceRes = await client.query(
        `INSERT INTO p2p_loan_agreement_acceptances (
            agreement_id, agreement_version_id, version_number, participant_id, auth_user_id,
            participant_role, commitment_id, content_hash, accepted_terms_hash,
            acceptance_status, acceptance_method, ip_address, user_agent
         ) VALUES ($1, $2, $3, $4, $5, 'BORROWER', NULL, $6, $7, 'ACCEPTED', 'EXPLICIT_AFFIRMATIVE_CLICK', $8, $9)
         RETURNING *;`,
        [
          agreementId.toString(),
          activeVersion.id,
          agreement.current_version_number,
          borrowerParticipantId.toString(),
          borrowerUserId.toString(),
          activeVersion.content_hash,
          expectedContentHash,
          ipAddress,
          userAgent,
        ]
      );
      const acceptance = acceptanceRes.rows[0];

      // Evaluate new state with atomic optimistic version lock
      const updateRes = await client.query(
        `UPDATE p2p_loan_agreements
         SET borrower_accepted = TRUE,
             status = CASE WHEN (accepted_lenders_count = participating_lenders_count)
                           THEN 'ALL_PARTIES_ACCEPTED' ELSE 'PARTIAL_ACCEPTANCE' END,
             all_parties_accepted = (accepted_lenders_count = participating_lenders_count),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND current_version_number = $2
         RETURNING *;`,
        [agreementId.toString(), agreement.current_version_number]
      );
      if (updateRes.rows.length === 0) {
        throw new Error(`VERSION_CONFLICT: Agreement ${agreementId} was modified or superseded during acceptance.`);
      }
      const updatedAgreement = updateRes.rows[0];
      const newStatus = updatedAgreement.status;

      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'BORROWER_ACCEPTED_AGREEMENT', $3, 'BORROWER', $4, $5, $6, $7);`,
        [
          agreementId.toString(),
          agreement.agreement_uuid,
          borrowerUserId.toString(),
          agreement.status,
          newStatus,
          `Borrower ${borrowerParticipantId} explicitly accepted agreement v${agreement.current_version_number}.`,
          JSON.stringify({ contentHash: expectedContentHash, versionNumber: agreement.current_version_number }),
        ]
      );

      return { agreement: updatedAgreement, acceptance };
    }, dbClient);
  }

  /**
   * Records explicit affirmative acceptance by an individual participating lender
   */
  public static async recordLenderAcceptance(
    agreementId: bigint,
    lenderParticipantId: bigint,
    lenderUserId: bigint,
    commitmentId: bigint,
    expectedContentHash: string,
    ipAddress: string = '127.0.0.1',
    userAgent: string = 'Bankscart-Browser/1.0',
    dbClient?: DatabaseClient,
    acceptanceMethod: AgreementAcceptanceMethod = 'EXPLICIT_AFFIRMATIVE_CLICK'
  ): Promise<{ agreement: P2pLoanAgreementRecord; acceptance: P2pLoanAgreementAcceptanceRecord }> {
    if (acceptanceMethod === 'DIGITAL_SIGNATURE') {
      throw new Error(
        `UNSUPPORTED_SIGNATURE_METHOD: 'DIGITAL_SIGNATURE' is a reserved future method under IT Act 2000 Section 3/3A and cannot be used without a licensed Certifying Authority eSign integration.`
      );
    }
    if (acceptanceMethod !== 'EXPLICIT_AFFIRMATIVE_CLICK') {
      throw new Error(`UNSUPPORTED_ACCEPTANCE_METHOD: Acceptance method '${acceptanceMethod}' is not supported in the sandbox environment.`);
    }

    await this.checkAndExpireIfLapsed(agreementId, lenderUserId, 'LENDER', dbClient);
    return this.withTransaction(async (client) => {
      const agreementRes = await client.query(
        `SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`,
        [agreementId.toString()]
      );
      if (agreementRes.rows.length === 0) {
        throw new Error(`AGREEMENT_NOT_FOUND: No agreement found with ID ${agreementId}`);
      }
      const agreement = agreementRes.rows[0];
      await assertNewBusinessAllowed(client, { participantId: lenderParticipantId });
      await assertAgreementPartiesAllowed(client, agreementId, 'OTHER_CUSTOMER');

      if (['CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED', 'INVALIDATED'].includes(agreement.status)) {
        throw new Error(
          `INVALID_STATE_FOR_ACCEPTANCE: Agreement status is '${agreement.status}'. Must be 'AGREEMENT_PENDING_ACCEPTANCE' or 'PARTIAL_ACCEPTANCE'.`
        );
      }

      if (!['AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE'].includes(agreement.status)) {
        throw new Error(
          `INVALID_STATE_FOR_ACCEPTANCE: Agreement status is '${agreement.status}'. Must be 'AGREEMENT_PENDING_ACCEPTANCE' or 'PARTIAL_ACCEPTANCE'.`
        );
      }

      if (new Date(agreement.expires_at) <= new Date()) {
        await client.query(
          `UPDATE p2p_loan_agreements
           SET status = 'EXPIRED', is_pre_disbursement_ready = FALSE, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1;`,
          [agreement.id]
        );
        await client.query(
          `INSERT INTO p2p_loan_agreement_audit_events (
              agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
              from_status, to_status, notes, payload
           ) VALUES ($1, $2, 'AGREEMENT_EXPIRED', $3, 'LENDER', $4, 'EXPIRED', $5, $6);`,
          [
            agreement.id,
            agreement.agreement_uuid,
            lenderUserId.toString(),
            agreement.status,
            `Agreement ${agreement.id} expired on ${agreement.expires_at}.`,
            JSON.stringify({ agreementId: agreement.id }),
          ]
        );
        throw new Error(`AGREEMENT_EXPIRED: Agreement expired on ${agreement.expires_at}`);
      }

      // Get active version
      const versionRes = await client.query(
        `SELECT * FROM p2p_loan_agreement_versions
         WHERE agreement_id = $1 AND version_number = $2 AND status = 'ACTIVE';`,
        [agreementId.toString(), agreement.current_version_number]
      );
      if (versionRes.rows.length === 0) {
        throw new Error(`ACTIVE_VERSION_NOT_FOUND: No active version ${agreement.current_version_number} found for agreement ${agreementId}`);
      }
      const activeVersion = versionRes.rows[0];

      // Content Hash Integrity Check
      if (activeVersion.content_hash !== expectedContentHash) {
        throw new Error(
          `CONTENT_HASH_MISMATCH: Provided hash '${expectedContentHash}' does not match active agreement hash '${activeVersion.content_hash}'. Terms may have been modified.`
        );
      }

      // Verify lender participation record exists
      const partRes = await client.query(
        `SELECT * FROM p2p_loan_agreement_lender_participations
         WHERE agreement_version_id = $1 AND lender_id = $2 AND commitment_id = $3;`,
        [activeVersion.id, lenderParticipantId.toString(), commitmentId.toString()]
      );
      if (partRes.rows.length === 0) {
        throw new Error(
          `LENDER_PARTICIPATION_NOT_FOUND: Lender ${lenderParticipantId} with commitment ${commitmentId} is not a registered participant in agreement version ${agreement.current_version_number}.`
        );
      }

      // Check for duplicate acceptance
      const existingAcceptance = await client.query(
        `SELECT * FROM p2p_loan_agreement_acceptances
         WHERE agreement_version_id = $1 AND participant_id = $2;`,
        [activeVersion.id, lenderParticipantId.toString()]
      );
      if (existingAcceptance.rows.length > 0) {
        throw new Error(`DUPLICATE_ACCEPTANCE: Lender ${lenderParticipantId} has already accepted agreement version ${agreement.current_version_number}.`);
      }

      // Record acceptance
      const acceptanceRes = await client.query(
        `INSERT INTO p2p_loan_agreement_acceptances (
            agreement_id, agreement_version_id, version_number, participant_id, auth_user_id,
            participant_role, commitment_id, content_hash, accepted_terms_hash,
            acceptance_status, acceptance_method, ip_address, user_agent
         ) VALUES ($1, $2, $3, $4, $5, 'LENDER', $6, $7, $8, 'ACCEPTED', 'EXPLICIT_AFFIRMATIVE_CLICK', $9, $10)
         RETURNING *;`,
        [
          agreementId.toString(),
          activeVersion.id,
          agreement.current_version_number,
          lenderParticipantId.toString(),
          lenderUserId.toString(),
          commitmentId.toString(),
          activeVersion.content_hash,
          expectedContentHash,
          ipAddress,
          userAgent,
        ]
      );
      const acceptance = acceptanceRes.rows[0];

      // Increment accepted count and determine new status with atomic update
      const updateRes = await client.query(
        `UPDATE p2p_loan_agreements
         SET accepted_lenders_count = accepted_lenders_count + 1,
             status = CASE WHEN (accepted_lenders_count + 1 = participating_lenders_count AND borrower_accepted = TRUE)
                           THEN 'ALL_PARTIES_ACCEPTED' ELSE 'PARTIAL_ACCEPTANCE' END,
             all_parties_accepted = (accepted_lenders_count + 1 = participating_lenders_count AND borrower_accepted = TRUE),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND current_version_number = $2
         RETURNING *;`,
        [agreementId.toString(), agreement.current_version_number]
      );
      if (updateRes.rows.length === 0) {
        throw new Error(`VERSION_CONFLICT: Agreement ${agreementId} was modified or superseded during acceptance.`);
      }
      const updatedAgreement = updateRes.rows[0];
      const newStatus = updatedAgreement.status;
      const newAcceptedCount = updatedAgreement.accepted_lenders_count;

      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'LENDER_ACCEPTED_AGREEMENT', $3, 'LENDER', $4, $5, $6, $7);`,
        [
          agreementId.toString(),
          agreement.agreement_uuid,
          lenderUserId.toString(),
          agreement.status,
          newStatus,
          `Lender ${lenderParticipantId} (commitment ${commitmentId}) accepted agreement v${agreement.current_version_number} (${newAcceptedCount}/${agreement.participating_lenders_count} lenders).`,
          JSON.stringify({ lenderId: lenderParticipantId.toString(), commitmentId: commitmentId.toString(), contentHash: expectedContentHash }),
        ]
      );

      return { agreement: updatedAgreement, acceptance };
    }, dbClient);
  }

  /**
   * Records explicit rejection by a borrower or lender, terminating the agreement
   */
  public static async recordParticipantRejection(
    agreementId: bigint,
    participantId: bigint,
    participantRole: 'BORROWER' | 'LENDER',
    actorUserId: bigint,
    rejectionReason: string,
    dbClient?: DatabaseClient
  ): Promise<P2pLoanAgreementRecord> {
    return this.withTransaction(async (client) => {
      const res = await client.query(
        `SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`,
        [agreementId.toString()]
      );
      if (res.rows.length === 0) {
        throw new Error(`AGREEMENT_NOT_FOUND: No agreement found with ID ${agreementId}`);
      }
      const agreement = res.rows[0];

      if (['CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED', 'INVALIDATED'].includes(agreement.status)) {
        throw new Error(`ALREADY_TERMINATED: Agreement is already in terminal state '${agreement.status}'.`);
      }

      // Authorization / BOLA check: Ensure participant is borrower or assigned lender
      if (participantRole === 'BORROWER') {
        if (BigInt(agreement.borrower_id) !== participantId) {
          throw new Error(`UNAUTHORIZED_PARTICIPANT: Participant ${participantId} is not the borrower for agreement ${agreementId}.`);
        }
      } else if (participantRole === 'LENDER') {
        const partRes = await client.query(
          `SELECT id FROM p2p_loan_agreement_lender_participations
           WHERE agreement_id = $1 AND lender_id = $2;`,
          [agreementId.toString(), participantId.toString()]
        );
        if (partRes.rows.length === 0) {
          throw new Error(`UNAUTHORIZED_PARTICIPANT: Participant ${participantId} is not a participating lender for agreement ${agreementId}.`);
        }
      } else {
        throw new Error(`INVALID_ROLE: Role must be BORROWER or LENDER.`);
      }

      const updateRes = await client.query(
        `UPDATE p2p_loan_agreements
         SET status = 'REJECTED',
             is_pre_disbursement_ready = FALSE,
             cancellation_reason = $1,
             cancelled_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING *;`,
        [`Rejected by ${participantRole} ${participantId}: ${rejectionReason}`, agreementId.toString()]
      );
      const updatedAgreement = updateRes.rows[0];

      // Cancel active repayment schedule and all unpaid installments for this agreement (neutralize delinquency metrics)
      await client.query(
        `UPDATE p2p_repayment_schedules
         SET status = 'CANCELLED',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1 AND status NOT IN ('CANCELLED', 'COMPLETED', 'SETTLED');`,
        [agreementId.toString()]
      );

      await client.query(
        `UPDATE p2p_repayment_installments
         SET status = 'CANCELLED',
             dpd = 0,
             dpd_bucket = 'NOT_DUE',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1 AND status NOT IN ('PAID', 'CANCELLED');`,
        [agreementId.toString()]
      );

      await client.query(
        `UPDATE p2p_servicing_cases
         SET case_status = 'CLOSED',
             current_dpd = 0,
             dpd_bucket = 'NOT_DUE',
             total_overdue_paise = 0,
             oldest_unpaid_due_date = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1;`,
        [agreementId.toString()]
      );

      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'AGREEMENT_REJECTED_BY_PARTICIPANT', $3, $4, $5, 'REJECTED', $6, $7);`,
        [
          agreementId.toString(),
          agreement.agreement_uuid,
          actorUserId.toString(),
          participantRole,
          agreement.status,
          `Agreement rejected by ${participantRole} ${participantId}. Reason: ${rejectionReason}`,
          JSON.stringify({ participantId: participantId.toString(), participantRole, rejectionReason }),
        ]
      );

      return updatedAgreement;
    }, dbClient);
  }

  /**
   * Invalidates current agreement version due to material terms drift, generating a new version
   * and resetting acceptances to require full re-acceptance by all participants.
   */
  public static async invalidateAndReviseAgreement(
    agreementId: bigint,
    revisedTermsOverrides: {
      interestRateBps?: number;
      originationFeePaise?: bigint;
      disclosuresNote?: string;
    },
    actorUserId: bigint,
    actorRole: string = 'OPERATIONS_MAKER',
    invalidationReason: string = 'Material terms modified',
    dbClient?: DatabaseClient
  ): Promise<{ agreement: P2pLoanAgreementRecord; newVersion: P2pLoanAgreementVersionRecord }> {
    if (!['OPERATIONS_MAKER', 'ADMIN', 'OPERATIONS'].includes(actorRole)) {
      throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${actorRole}' is not authorized to revise loan agreements.`);
    }

    return this.withTransaction(async (client) => {
      const res = await client.query(
        `SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`,
        [agreementId.toString()]
      );
      if (res.rows.length === 0) {
        throw new Error(`AGREEMENT_NOT_FOUND: No agreement found with ID ${agreementId}`);
      }
      const agreement = res.rows[0];

      if (['CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED', 'INVALIDATED'].includes(agreement.status)) {
        throw new Error(`CANNOT_REVISE_TERMINAL: Agreement is in terminal state '${agreement.status}' and cannot be revised.`);
      }

      // 1. Invalidate current active version
      const oldVersionRes = await client.query(
        `SELECT * FROM p2p_loan_agreement_versions
         WHERE agreement_id = $1 AND version_number = $2
         FOR UPDATE;`,
        [agreementId.toString(), agreement.current_version_number]
      );
      if (oldVersionRes.rows.length === 0) {
        throw new Error(`VERSION_NOT_FOUND: Version ${agreement.current_version_number} not found.`);
      }
      const oldVersion = oldVersionRes.rows[0];

      await client.query(
        `UPDATE p2p_loan_agreement_versions
         SET status = 'SUPERSEDED',
             invalidation_reason = $1,
             invalidated_at = CURRENT_TIMESTAMP
         WHERE id = $2;`,
        [invalidationReason, oldVersion.id]
      );

      // Invalidate existing acceptance records for the superseded version
      await client.query(
        `UPDATE p2p_loan_agreement_acceptances
         SET acceptance_status = 'INVALIDATED',
             invalidation_reason = $1,
             invalidated_at = CURRENT_TIMESTAMP
         WHERE agreement_version_id = $2;`,
        [invalidationReason, oldVersion.id]
      );

      // 2. Prepare new version terms
      const newVersionNumber = agreement.current_version_number + 1;
      const oldTerms: CanonicalAgreementTerms = oldVersion.agreement_terms;

      const newInterestRateBps = revisedTermsOverrides.interestRateBps ?? oldTerms.interestRateBps;
      const newOriginationFeePaise = revisedTermsOverrides.originationFeePaise ?? BigInt(oldTerms.originationFeePaise);

      // Recalculate if interest rate changed
      const principalPaise = BigInt(oldTerms.principalAmountPaise);
      const tenureMonths = oldTerms.tenureMonths;
      const newMonthlyEmiPaise = Money.calculateMonthlyEMI(principalPaise, newInterestRateBps, tenureMonths);
      const newRawAmortization = Money.generateAmortizationSchedule(principalPaise, newInterestRateBps, tenureMonths);
      const newTotalRepaymentPaise = newRawAmortization.reduce((sum, leg) => sum + leg.totalInstallmentPaise, 0n);

      // Update lender shares
      const newLenderParticipations = oldTerms.lenderParticipations.map((lp) => {
        const monthlyEmiSharePaise = (newMonthlyEmiPaise * BigInt(lp.shareBps)) / 10000n;
        const totalLenderRepaymentPaise = (newTotalRepaymentPaise * BigInt(lp.shareBps)) / 10000n;
        return {
          ...lp,
          lenderId: BigInt(lp.lenderId),
          commitmentId: BigInt(lp.commitmentId),
          committedAmountPaise: BigInt(lp.committedAmountPaise),
          monthlyEmiSharePaise,
          totalLenderRepaymentPaise,
        };
      });

      const baseDateStr = istBusinessDate();
      const newAmortizationSchedule = newRawAmortization.map((leg) => {
        const dueDateStr = addCalendarMonths(baseDateStr, leg.installmentNumber);
        return {
          installmentNumber: leg.installmentNumber,
          dueDate: dueDateStr,
          emiAmountPaise: leg.totalInstallmentPaise,
          principalComponentPaise: leg.principalDuePaise,
          interestComponentPaise: leg.interestDuePaise,
          closingPrincipalBalancePaise: leg.remainingPrincipalPaise,
        };
      });

      const newCanonicalTerms: CanonicalAgreementTerms = {
        ...oldTerms,
        versionNumber: newVersionNumber,
        principalAmountPaise: principalPaise,
        interestRateBps: newInterestRateBps,
        monthlyEmiPaise: newMonthlyEmiPaise,
        totalRepaymentPaise: newTotalRepaymentPaise,
        totalInterestPaise: newTotalRepaymentPaise - principalPaise,
        originationFeePaise: newOriginationFeePaise,
        lenderParticipations: newLenderParticipations,
        amortizationSchedule: newAmortizationSchedule,
        regulatoryDisclosures: {
          ...oldTerms.regulatoryDisclosures,
          rbiParagraph40Disclosures: revisedTermsOverrides.disclosuresNote
            ? `${oldTerms.regulatoryDisclosures.rbiParagraph40Disclosures} [Update: ${revisedTermsOverrides.disclosuresNote}]`
            : oldTerms.regulatoryDisclosures.rbiParagraph40Disclosures,
        },
        createdAt: new Date().toISOString(),
      };

      const newContentHash = hashCanonicalTerms(newCanonicalTerms);
      const newRenderedText = AgreementTemplateRenderer.renderAgreementSummary(newCanonicalTerms);

      // 3. Insert new version
      const newVersionInsertRes = await client.query(
        `INSERT INTO p2p_loan_agreement_versions (
            agreement_id, version_number, content_hash, agreement_terms, rendered_agreement_text, status
         ) VALUES ($1, $2, $3, $4, $5, 'ACTIVE')
         RETURNING *;`,
        [agreement.id, newVersionNumber, newContentHash, safeJsonStringify(canonicalizeTerms(newCanonicalTerms)), newRenderedText]
      );
      const newVersion = newVersionInsertRes.rows[0];

      // 4. Insert new lender participations for the new version
      for (const part of newLenderParticipations) {
        await client.query(
          `INSERT INTO p2p_loan_agreement_lender_participations (
              agreement_id, agreement_version_id, commitment_id, lender_id,
              committed_amount_paise, share_bps, monthly_emi_share_paise
           ) VALUES ($1, $2, $3, $4, $5, $6, $7);`,
          [
            agreement.id,
            newVersion.id,
            part.commitmentId.toString(),
            part.lenderId.toString(),
            part.committedAmountPaise.toString(),
            part.shareBps,
            part.monthlyEmiSharePaise.toString(),
          ]
        );
      }

      // 5. Reset agreement acceptance counters and update status
      const updateAgreementRes = await client.query(
        `UPDATE p2p_loan_agreements
         SET current_version_number = $1,
             status = 'AGREEMENT_PENDING_ACCEPTANCE',
             interest_rate_bps = $2,
             monthly_emi_paise = $3,
             total_repayment_paise = $4,
             origination_fee_paise = $5,
             borrower_accepted = FALSE,
             accepted_lenders_count = 0,
             all_parties_accepted = FALSE,
             is_pre_disbursement_ready = FALSE,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $6 AND current_version_number = $7
         RETURNING *;`,
        [
          newVersionNumber,
          newInterestRateBps,
          newMonthlyEmiPaise.toString(),
          newTotalRepaymentPaise.toString(),
          newOriginationFeePaise.toString(),
          agreement.id,
          agreement.current_version_number,
        ]
      );
      if (updateAgreementRes.rows.length === 0) {
        throw new Error(`VERSION_CONFLICT: Agreement ${agreement.id} was concurrently modified or revised.`);
      }
      const updatedAgreement = updateAgreementRes.rows[0];

      // 5b. Cancel active repayment schedule, unpaid installments, and close servicing cases for the superseded agreement version
      await client.query(
        `UPDATE p2p_repayment_schedules
         SET status = 'CANCELLED',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1 AND status NOT IN ('CANCELLED', 'COMPLETED', 'SETTLED');`,
        [agreement.id.toString()]
      );

      await client.query(
        `UPDATE p2p_repayment_installments
         SET status = 'CANCELLED',
             dpd = 0,
             dpd_bucket = 'NOT_DUE',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1 AND status NOT IN ('PAID', 'CANCELLED');`,
        [agreement.id.toString()]
      );

      await client.query(
        `UPDATE p2p_servicing_cases
         SET case_status = 'CLOSED',
             current_dpd = 0,
             dpd_bucket = 'NOT_DUE',
             total_overdue_paise = 0,
             oldest_unpaid_due_date = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1;`,
        [agreement.id.toString()]
      );

      // 6. Append audit event
      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'AGREEMENT_VERSION_SUPERSEDED', $3, $4, $5, 'AGREEMENT_PENDING_ACCEPTANCE', $6, $7);`,
        [
          agreement.id,
          agreement.agreement_uuid,
          actorUserId.toString(),
          actorRole,
          agreement.status,
          `Superseded v${agreement.current_version_number} -> v${newVersionNumber}. Reason: ${invalidationReason}. Prior acceptances invalidated.`,
          JSON.stringify({
            oldVersionNumber: agreement.current_version_number,
            newVersionNumber,
            oldContentHash: oldVersion.content_hash,
            newContentHash,
            invalidationReason,
          }),
        ]
      );

      return { agreement: updatedAgreement, newVersion };
    }, dbClient);
  }

  /**
   * Cancels an agreement
   */
  public static async cancelAgreement(
    agreementId: bigint,
    actorUserId: bigint,
    actorRole: string,
    cancellationReason: string,
    dbClient?: DatabaseClient
  ): Promise<P2pLoanAgreementRecord> {
    return this.withTransaction(async (client) => {
      const res = await client.query(
        `SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`,
        [agreementId.toString()]
      );
      if (res.rows.length === 0) {
        throw new Error(`AGREEMENT_NOT_FOUND: No agreement found with ID ${agreementId}`);
      }
      const agreement = res.rows[0];

      if (['CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED', 'INVALIDATED'].includes(agreement.status)) {
        throw new Error(`ALREADY_TERMINAL: Agreement is already in terminal state '${agreement.status}'.`);
      }

      const updateRes = await client.query(
        `UPDATE p2p_loan_agreements
         SET status = 'CANCELLED',
             is_pre_disbursement_ready = FALSE,
             cancellation_reason = $1,
             cancelled_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING *;`,
        [cancellationReason, agreementId.toString()]
      );
      const updatedAgreement = updateRes.rows[0];

      // Cancel active repayment schedule and all unpaid installments for this agreement (neutralize delinquency metrics)
      await client.query(
        `UPDATE p2p_repayment_schedules
         SET status = 'CANCELLED',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1 AND status NOT IN ('CANCELLED', 'COMPLETED', 'SETTLED');`,
        [agreementId.toString()]
      );

      await client.query(
        `UPDATE p2p_repayment_installments
         SET status = 'CANCELLED',
             dpd = 0,
             dpd_bucket = 'NOT_DUE',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1 AND status NOT IN ('PAID', 'CANCELLED');`,
        [agreementId.toString()]
      );

      await client.query(
        `UPDATE p2p_servicing_cases
         SET case_status = 'CLOSED',
             current_dpd = 0,
             dpd_bucket = 'NOT_DUE',
             total_overdue_paise = 0,
             oldest_unpaid_due_date = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1;`,
        [agreementId.toString()]
      );

      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'AGREEMENT_CANCELLED', $3, $4, $5, 'CANCELLED', $6, $7);`,
        [
          agreementId.toString(),
          agreement.agreement_uuid,
          actorUserId.toString(),
          actorRole,
          agreement.status,
          `Agreement cancelled: ${cancellationReason}`,
          JSON.stringify({ cancellationReason }),
        ]
      );

      return updatedAgreement;
    }, dbClient);
  }

  /**
   * Directly invalidates an agreement due to regulatory, counterparty, or eligibility reasons,
   * transitioning to terminal INVALIDATED status and revoking pre-disbursement readiness.
   */
  public static async invalidateAgreement(
    agreementId: bigint,
    invalidationReason: string,
    actorUserId: bigint,
    actorRole: string = 'OPERATIONS_MAKER',
    dbClient?: DatabaseClient
  ): Promise<P2pLoanAgreementRecord> {
    if (!['OPERATIONS_MAKER', 'ADMIN', 'OPERATIONS'].includes(actorRole)) {
      throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${actorRole}' is not authorized to invalidate loan agreements.`);
    }

    return this.withTransaction(async (client) => {
      const res = await client.query(
        `SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`,
        [agreementId.toString()]
      );
      if (res.rows.length === 0) {
        throw new Error(`AGREEMENT_NOT_FOUND: No agreement found with ID ${agreementId}`);
      }
      const agreement = res.rows[0];

      if (['CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED', 'INVALIDATED'].includes(agreement.status)) {
        throw new Error(`ALREADY_TERMINAL: Agreement is already in terminal state '${agreement.status}'.`);
      }

      const updateRes = await client.query(
        `UPDATE p2p_loan_agreements
         SET status = 'INVALIDATED',
             is_pre_disbursement_ready = FALSE,
             cancellation_reason = $1,
             cancelled_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING *;`,
        [`Invalidated by ${actorRole}: ${invalidationReason}`, agreementId.toString()]
      );
      const updatedAgreement = updateRes.rows[0];

      // Invalidate existing version acceptances
      await client.query(
        `UPDATE p2p_loan_agreement_acceptances
         SET acceptance_status = 'INVALIDATED',
             invalidation_reason = $1,
             invalidated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $2;`,
        [invalidationReason, agreementId.toString()]
      );

      // Revoke latest readiness evaluation if any
      await client.query(
        `UPDATE p2p_loan_agreement_readiness_evaluations
         SET evaluation_status = 'REVOKED',
             is_ready = FALSE
         WHERE id = (
           SELECT id FROM p2p_loan_agreement_readiness_evaluations
           WHERE agreement_id = $1
           ORDER BY id DESC LIMIT 1
         );`,
        [agreementId.toString()]
      );

      // Cancel active repayment schedule and all unpaid installments for this agreement (neutralize delinquency metrics)
      await client.query(
        `UPDATE p2p_repayment_schedules
         SET status = 'CANCELLED',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1 AND status NOT IN ('CANCELLED', 'COMPLETED', 'SETTLED');`,
        [agreementId.toString()]
      );

      await client.query(
        `UPDATE p2p_repayment_installments
         SET status = 'CANCELLED',
             dpd = 0,
             dpd_bucket = 'NOT_DUE',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1 AND status NOT IN ('PAID', 'CANCELLED');`,
        [agreementId.toString()]
      );

      await client.query(
        `UPDATE p2p_servicing_cases
         SET case_status = 'CLOSED',
             current_dpd = 0,
             dpd_bucket = 'NOT_DUE',
             total_overdue_paise = 0,
             oldest_unpaid_due_date = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1;`,
        [agreementId.toString()]
      );

      await client.query(
        `UPDATE p2p_servicing_cases
         SET case_status = 'CLOSED',
             updated_at = CURRENT_TIMESTAMP
         WHERE agreement_id = $1;`,
        [agreementId.toString()]
      );

      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'AGREEMENT_INVALIDATED', $3, $4, $5, 'INVALIDATED', $6, $7);`,
        [
          agreementId.toString(),
          agreement.agreement_uuid,
          actorUserId.toString(),
          actorRole,
          agreement.status,
          `Agreement invalidated: ${invalidationReason}`,
          JSON.stringify({ invalidationReason, actorUserId: actorUserId.toString(), actorRole }),
        ]
      );

      return updatedAgreement;
    }, dbClient);
  }

  /**
   * Identifies and transitions lapsed agreements to EXPIRED
   */
  public static async expireLapsedAgreements(
    actorUserId?: bigint,
    dbClient?: DatabaseClient
  ): Promise<number> {
    return this.withTransaction(async (client) => {
      const lapsedRes = await client.query(
        `SELECT id, agreement_uuid, status, current_version_number
         FROM p2p_loan_agreements
         WHERE expires_at <= CURRENT_TIMESTAMP
           AND status NOT IN ('CANCELLED', 'EXPIRED', 'REJECTED')
         FOR UPDATE;`
      );

      for (const row of lapsedRes.rows) {
        await client.query(
          `UPDATE p2p_loan_agreements
           SET status = 'EXPIRED',
               is_pre_disbursement_ready = FALSE,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1;`,
          [row.id]
        );

        await client.query(
          `INSERT INTO p2p_loan_agreement_audit_events (
              agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
              from_status, to_status, notes, payload
           ) VALUES ($1, $2, 'AGREEMENT_EXPIRED', $3, 'SYSTEM', $4, 'EXPIRED', $5, $6);`,
          [
            row.id,
            row.agreement_uuid,
            actorUserId ? actorUserId.toString() : null,
            row.status,
            `Agreement ${row.id} automatically marked EXPIRED due to passing expires_at deadline.`,
            JSON.stringify({ agreementId: row.id, previousStatus: row.status }),
          ]
        );
      }

      return lapsedRes.rows.length;
    }, dbClient);
  }
}
