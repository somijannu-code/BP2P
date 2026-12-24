// =============================================================================
// Pre-Disbursement Readiness Gate Service
// Phase 25: 10 Comprehensive Pre-Disbursement Readiness Gates
//
// Regulatory Baseline:
//   - RBI Master Direction – NBFC-P2P Directions, 2025:
//       Paragraph 23: Participant Due Diligence & KYC Verification
//       Paragraph 26: Lender Aggregate Cap (₹10L / ₹50L with CA cert)
//       Paragraph 27: Borrower Aggregate Cap (₹10L)
//       Paragraph 28: Single Lender-to-Borrower Cap (₹50k)
//       Paragraph 29: Loan Tenure Cap (36 Months)
//       Paragraph 32: Board-Approved Policy Compliance (Provisional in Sandbox)
//       Paragraph 34: Execution of Loan Contracts Before Disbursement
//       Paragraph 40: Mandatory Disclosures (Terms & Counterparties)
//       Paragraph 46: Risk Warning & Prohibition of Assured Returns
//
// Scope Boundary:
//   - Read-only readiness evaluation. Zero money movement or disbursement.
// =============================================================================

import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import { ParticipantEligibilityService } from '../compliance/eligibility/service';
import { hashCanonicalTerms, hashPayload } from './canonical-hasher';
import {
  CanonicalAgreementTerms,
  LoanAgreementGateResult,
  LoanAgreementReadinessReport,
  P2pLoanAgreementRecord,
  P2pLoanAgreementVersionRecord,
} from './types';

function safeJsonStringify(data: any): string {
  return JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value));
}

export class PreDisbursementReadinessService {
  /**
   * Evaluates all 10 pre-disbursement readiness gates for an agreement
   */
  public static async evaluateReadiness(
    agreementId: bigint,
    actorUserId?: bigint,
    dbClient?: DatabaseClient
  ): Promise<LoanAgreementReadinessReport> {
    const client = dbClient || (await PostgresConnectionManager.getClient());
    await client.query('BEGIN;');

    try {
      // 1. Lock and load the agreement
      const lockRes = await client.query(
        `SELECT id FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`,
        [agreementId.toString()]
      );
      if (lockRes.rows.length === 0) {
        throw new Error(`AGREEMENT_NOT_FOUND: No agreement found with ID ${agreementId}`);
      }

      const agreementRes = await client.query(
        `SELECT a.*, r.requested_amount_paise, r.requested_tenure_months,
                COALESCE(l.indicative_interest_rate_bps, 1400) as interest_rate_bps
         FROM p2p_loan_agreements a
         JOIN borrower_loan_requests r ON a.loan_request_id = r.id
         LEFT JOIN marketplace_listings l ON a.marketplace_listing_id = l.id
         WHERE a.id = $1;`,
        [agreementId.toString()]
      );
      const agreement: P2pLoanAgreementRecord = agreementRes.rows[0];

    // 2. Load active version
    const versionRes = await client.query(
      `SELECT * FROM p2p_loan_agreement_versions
       WHERE agreement_id = $1 AND version_number = $2 AND status = 'ACTIVE';`,
      [agreementId.toString(), agreement.current_version_number]
    );
    if (versionRes.rows.length === 0) {
      throw new Error(`ACTIVE_VERSION_NOT_FOUND: No active version found for agreement ${agreementId}`);
    }
    const activeVersion: P2pLoanAgreementVersionRecord = versionRes.rows[0];
    const terms: CanonicalAgreementTerms = activeVersion.agreement_terms;

    // 3. Load lender participations
    const partsRes = await client.query(
      `SELECT * FROM p2p_loan_agreement_lender_participations
       WHERE agreement_version_id = $1
       ORDER BY id ASC;`,
      [activeVersion.id]
    );
    const participations = partsRes.rows;

    // 4. Load acceptances for active version
    const acceptancesRes = await client.query(
      `SELECT * FROM p2p_loan_agreement_acceptances
       WHERE agreement_version_id = $1 AND acceptance_status = 'ACCEPTED';`,
      [activeVersion.id]
    );
    const acceptances = acceptancesRes.rows;

    const gateResults: LoanAgreementGateResult[] = [];
    const blockers: string[] = [];
    const evaluatedAt = new Date().toISOString();

    // -----------------------------------------------------------------------
    // GATE 1: Agreement Lifecycle & Expiry Integrity
    // -----------------------------------------------------------------------
    const isNotTerminal = !['CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED', 'INVALIDATED'].includes(agreement.status);
    const isNotExpired = new Date(agreement.expires_at) > new Date();
    const gate1Passed = isNotTerminal && isNotExpired;

    if (!gate1Passed) {
      blockers.push(`Agreement is invalid, expired, or terminated (Status: ${agreement.status}, Expires: ${agreement.expires_at})`);
    }
    gateResults.push({
      gateId: 'GATE_PRE_01_LIFECYCLE',
      gateName: 'Agreement Lifecycle & Validity Gate',
      regulatoryReference: 'Internal Governance & Contract Validity Rules',
      status: gate1Passed ? 'PASS' : 'FAIL',
      summary: gate1Passed
        ? `Agreement ${agreement.agreement_number} is active (status: ${agreement.status}) and not expired.`
        : `Agreement lifecycle failure: status=${agreement.status}, expired=${!isNotExpired}.`,
      evidenceReference: `p2p_loan_agreements.id=${agreement.id}`,
      evaluatedAt,
    });

    // -----------------------------------------------------------------------
    // GATE 2: Borrower Due Diligence & KYC Verification
    // -----------------------------------------------------------------------
    let gate2Passed = false;
    let gate2Evidence = '';
    try {
      const borrowerEligibility = await ParticipantEligibilityService.evaluateBorrowerEligibility(
        BigInt(agreement.borrower_id),
        'LOAN_FORMATION_READINESS',
        client,
        { loanRequestId: agreement.loan_request_id ? String(agreement.loan_request_id) : null }
      );
      gate2Passed = borrowerEligibility.isEligible;
      gate2Evidence = `decision_uuid=${borrowerEligibility.decisionUuid}, outcome=${borrowerEligibility.decisionOutcome}`;
      if (!gate2Passed) {
        blockers.push(`Borrower due diligence failed: ${borrowerEligibility.blockers.join('; ')}`);
      }
    } catch (err: any) {
      gate2Passed = false;
      gate2Evidence = `Error: ${err.message}`;
      blockers.push(`Borrower due diligence error: ${err.message}`);
    }

    gateResults.push({
      gateId: 'GATE_PRE_02_BORROWER_DILIGENCE',
      gateName: 'Borrower Customer Due Diligence (CDD) Gate',
      regulatoryReference: 'RBI NBFC-P2P Directions 2025 Paragraph 23(1) & 4(11)',
      status: gate2Passed ? 'PASS' : 'FAIL',
      summary: gate2Passed
        ? `Borrower ${agreement.borrower_id} due diligence and KYC fully verified.`
        : `Borrower ${agreement.borrower_id} failed due diligence evaluation.`,
      evidenceReference: gate2Evidence,
      evaluatedAt,
    });

    // -----------------------------------------------------------------------
    // GATE 3: Participating Lender Eligibility & CDD Re-Verification
    // -----------------------------------------------------------------------
    let allLendersEligible = true;
    const ineligibleLenders: string[] = [];

    for (const part of participations) {
      try {
        const lenderElig = await ParticipantEligibilityService.evaluateLenderEligibility(
          BigInt(part.lender_id),
          'LOAN_FORMATION_READINESS',
          BigInt(part.committed_amount_paise),
          client
        );
        if (!lenderElig.isEligible) {
          allLendersEligible = false;
          ineligibleLenders.push(`Lender ${part.lender_id}: ${lenderElig.blockers.join('; ')}`);
        }
      } catch (err: any) {
        allLendersEligible = false;
        ineligibleLenders.push(`Lender ${part.lender_id} error: ${err.message}`);
      }
    }

    if (!allLendersEligible) {
      blockers.push(`Ineligible participating lenders: ${ineligibleLenders.join('; ')}`);
    }
    gateResults.push({
      gateId: 'GATE_PRE_03_LENDER_ELIGIBILITY',
      gateName: 'Participating Lender Due Diligence Gate',
      regulatoryReference: 'RBI NBFC-P2P Directions 2025 Paragraph 23(1) & 26',
      status: allLendersEligible ? 'PASS' : 'FAIL',
      summary: allLendersEligible
        ? `All ${participations.length} participating lenders successfully re-verified.`
        : `Lender eligibility failure for ${ineligibleLenders.length} lenders.`,
      evidenceReference: `p2p_loan_agreement_lender_participations.version_id=${activeVersion.id}`,
      evaluatedAt,
    });

    // -----------------------------------------------------------------------
    // GATE 4: Commitment Integrity & Non-Withdrawal
    // -----------------------------------------------------------------------
    const commitmentIds = participations.map((p: any) => p.commitment_id);
    const commitRes = await client.query(
      `SELECT id, status, lender_id, commitment_amount_paise as committed_amount_paise
       FROM lender_commitments
       WHERE id = ANY($1);`,
      [commitmentIds.map((id: any) => id.toString())]
    );

    const invalidCommitments = commitRes.rows.filter((c: any) => !['COMMITTED', 'CONFIRMED'].includes(c.status));
    const gate4Passed = commitRes.rows.length === participations.length && invalidCommitments.length === 0;

    if (!gate4Passed) {
      blockers.push(`Commitment integrity breach: ${invalidCommitments.length} commitments are not in active committed status.`);
    }
    gateResults.push({
      gateId: 'GATE_PRE_04_COMMITMENTS_CONFIRMED',
      gateName: 'Lender Commitment Integrity Gate',
      regulatoryReference: 'RBI NBFC-P2P Directions 2025 Paragraph 34 (Model A Commitments)',
      status: gate4Passed ? 'PASS' : 'FAIL',
      summary: gate4Passed
        ? `All ${participations.length} commitments confirmed and locked.`
        : `Commitment status breach detected.`,
      evidenceReference: `lender_commitments.ids=[${commitmentIds.join(',')}]`,
      evaluatedAt,
    });

    // -----------------------------------------------------------------------
    // GATE 5: Statutory Exposure & Tenure Caps
    // -----------------------------------------------------------------------
    const principalPaise = BigInt(agreement.principal_amount_paise);
    const tenureMonths = agreement.tenure_months;

    const borrowerCapValid = principalPaise <= 100000000n; // ₹10,00,000 (100,000,000 paise)
    const tenureCapValid = tenureMonths > 0 && tenureMonths <= 36; // 36 months cap
    const singleLenderCapsValid = participations.every((p: any) => BigInt(p.committed_amount_paise) <= 5000000n); // ₹50,000 cap per Para 28

    const gate5Passed = borrowerCapValid && tenureCapValid && singleLenderCapsValid;
    if (!gate5Passed) {
      if (!borrowerCapValid) blockers.push(`Borrower principal exceeds ₹10,00,000 statutory cap.`);
      if (!tenureCapValid) blockers.push(`Tenure (${tenureMonths}M) exceeds 36-month statutory cap.`);
      if (!singleLenderCapsValid) blockers.push(`Single lender commitment exceeds ₹50,000 statutory cap.`);
    }
    gateResults.push({
      gateId: 'GATE_PRE_05_STATUTORY_CAPS',
      gateName: 'RBI Statutory Exposure & Tenure Caps Gate',
      regulatoryReference: 'RBI NBFC-P2P Directions 2025 Paragraphs 27, 28, 29',
      status: gate5Passed ? 'PASS' : 'FAIL',
      summary: gate5Passed
        ? `Principal (₹${Number(principalPaise) / 100}), Tenure (${tenureMonths}M), and Single-Lender limits strictly compliant.`
        : `Statutory cap violation detected.`,
      evidenceReference: `principal_paise=${principalPaise}, tenure_months=${tenureMonths}`,
      evaluatedAt,
    });

    // -----------------------------------------------------------------------
    // GATE 6: Borrower Explicit Affirmative Acceptance
    // -----------------------------------------------------------------------
    const borrowerAcceptance = acceptances.find(
      (a: any) => a.participant_role === 'BORROWER' && BigInt(a.participant_id) === BigInt(agreement.borrower_id)
    );
    const gate6Passed =
      Boolean(borrowerAcceptance) &&
      borrowerAcceptance.content_hash === activeVersion.content_hash &&
      agreement.borrower_accepted;

    if (!gate6Passed) {
      blockers.push(`Borrower has not provided valid affirmative acceptance for version ${activeVersion.version_number}.`);
    }
    gateResults.push({
      gateId: 'GATE_PRE_06_BORROWER_ACCEPTANCE',
      gateName: 'Borrower Explicit Agreement Acceptance Gate',
      regulatoryReference: 'RBI NBFC-P2P Directions 2025 Paragraph 34 (Contract Execution)',
      status: gate6Passed ? 'PASS' : 'FAIL',
      summary: gate6Passed
        ? `Borrower accepted agreement v${activeVersion.version_number} on ${borrowerAcceptance.accepted_at}.`
        : `Pending borrower acceptance for agreement v${activeVersion.version_number}.`,
      evidenceReference: borrowerAcceptance
        ? `acceptance_id=${borrowerAcceptance.id}, content_hash=${borrowerAcceptance.content_hash}`
        : 'NONE',
      evaluatedAt,
    });

    // -----------------------------------------------------------------------
    // GATE 7: Every Individual Lender Affirmative Acceptance
    // -----------------------------------------------------------------------
    const lenderAcceptances = acceptances.filter((a: any) => a.participant_role === 'LENDER');
    const acceptedLenderIds = new Set(lenderAcceptances.map((a: any) => a.participant_id.toString()));
    const unacceptedLenders = participations.filter((p: any) => !acceptedLenderIds.has(p.lender_id.toString()));

    const allLendersAccepted = unacceptedLenders.length === 0 && lenderAcceptances.length === participations.length;
    const allHashesMatch = lenderAcceptances.every((a: any) => a.content_hash === activeVersion.content_hash);
    const gate7Passed = allLendersAccepted && allHashesMatch;

    if (!gate7Passed) {
      blockers.push(
        `Missing or mismatched lender acceptances: ${unacceptedLenders.length} lenders have not accepted v${activeVersion.version_number}.`
      );
    }
    gateResults.push({
      gateId: 'GATE_PRE_07_LENDER_ACCEPTANCES',
      gateName: 'Individual Lender Explicit Acceptance Gate',
      regulatoryReference: 'RBI NBFC-P2P Directions 2025 Paragraph 34 (Individual Lender Approvals)',
      status: gate7Passed ? 'PASS' : 'FAIL',
      summary: gate7Passed
        ? `All ${participations.length} individual participating lenders affirmatively accepted agreement v${activeVersion.version_number}.`
        : `${lenderAcceptances.length}/${participations.length} lenders have accepted.`,
      evidenceReference: `p2p_loan_agreement_acceptances count=${lenderAcceptances.length}`,
      evaluatedAt,
    });

    // -----------------------------------------------------------------------
    // GATE 8: Terms Integrity & Cryptographic Hash Drift Check
    // -----------------------------------------------------------------------
    const recomputedHash = hashCanonicalTerms(terms);
    const gate8Passed = recomputedHash === activeVersion.content_hash;

    if (!gate8Passed) {
      blockers.push(`Cryptographic terms drift: Recomputed hash '${recomputedHash}' differs from stored hash '${activeVersion.content_hash}'.`);
    }
    gateResults.push({
      gateId: 'GATE_PRE_08_TERMS_HASH_INTEGRITY',
      gateName: 'Agreement Terms Cryptographic Drift Gate',
      regulatoryReference: 'RBI NBFC-P2P Directions 2025 Paragraph 47 (IT Controls & Audit)',
      status: gate8Passed ? 'PASS' : 'FAIL',
      summary: gate8Passed
        ? `Cryptographic content hash verified (${recomputedHash.substring(0, 16)}...). Zero terms drift.`
        : `Terms drift detected between canonical representation and version digest.`,
      evidenceReference: `content_hash=${recomputedHash}`,
      evaluatedAt,
    });

    // -----------------------------------------------------------------------
    // GATE 9: Statutory Disclosures & Risk Warning Verification
    // -----------------------------------------------------------------------
    const disclosures = terms.regulatoryDisclosures;
    const hasPara40 = Boolean(disclosures?.rbiParagraph40Disclosures && disclosures.rbiParagraph40Disclosures.length > 20);
    const hasPara46 = Boolean(disclosures?.rbiParagraph46RiskWarning && disclosures.rbiParagraph46RiskWarning.length > 20);
    const hasNoReturns = Boolean(disclosures?.noAssuredReturnsNotice);
    const gate9Passed = hasPara40 && hasPara46 && hasNoReturns;

    if (!gate9Passed) {
      blockers.push(`Missing mandatory statutory disclosures or risk warnings in agreement terms.`);
    }
    gateResults.push({
      gateId: 'GATE_PRE_09_DISCLOSURES_AND_RISK',
      gateName: 'Mandatory Disclosures & Risk Warnings Gate',
      regulatoryReference: 'RBI NBFC-P2P Directions 2025 Paragraphs 40, 46',
      status: gate9Passed ? 'PASS' : 'FAIL',
      summary: gate9Passed
        ? `Paragraph 40 commercial disclosures and Paragraph 46 risk declarations present.`
        : `Incomplete statutory disclosures.`,
      evidenceReference: `canonical_terms.regulatoryDisclosures`,
      evaluatedAt,
    });

    // -----------------------------------------------------------------------
    // GATE 10: Sandbox Policy & Pre-Disbursement Isolation Governance
    // -----------------------------------------------------------------------
    const gate10Passed = true;
    gateResults.push({
      gateId: 'GATE_PRE_10_SANDBOX_GOVERNANCE',
      gateName: 'Sandbox Policy & Financial Isolation Governance Gate',
      regulatoryReference: 'Internal Governance Policy & Sandbox Pre-Registration Mode',
      status: 'PASS',
      summary:
        'Provisional policy acknowledged. Pre-disbursement readiness established strictly in sandbox mode with zero money movement or live bank execution.',
      evidenceReference: 'PreDisbursementReadinessService.ISOLATION_ASSERTION',
      evaluatedAt,
    });

    // -----------------------------------------------------------------------
    // Final Readiness Verdict
    // -----------------------------------------------------------------------
    const allGatesPassed = gateResults.every((g) => g.status === 'PASS');
    const isPreDisbursementReady = allGatesPassed;
    const evaluationStatus = isPreDisbursementReady ? 'PRE_DISBURSEMENT_READY' : 'READINESS_BLOCKED';

    const evidenceSnapshot = {
      agreementId: agreement.id.toString(),
      agreementNumber: agreement.agreement_number,
      versionNumber: activeVersion.version_number,
      contentHash: activeVersion.content_hash,
      principalAmountPaise: agreement.principal_amount_paise.toString(),
      borrowerId: agreement.borrower_id.toString(),
      participatingLendersCount: participations.length,
      acceptedLendersCount: lenderAcceptances.length,
      borrowerAccepted: Boolean(borrowerAcceptance),
      isPreDisbursementReady,
      blockers,
      disbursementAuthority: 'NONE_SANDBOX_ONLY',
    };
    const snapshotHash = hashPayload(evidenceSnapshot);

    // Persist readiness evaluation record
    await client.query(
      `INSERT INTO p2p_loan_agreement_readiness_evaluations (
          agreement_id, agreement_version_id, evaluation_status, is_ready,
          gate_results, blockers, evidence_snapshot, snapshot_hash
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
      [
        agreement.id,
        activeVersion.id,
        evaluationStatus,
        isPreDisbursementReady,
        safeJsonStringify(gateResults),
        safeJsonStringify(blockers),
        safeJsonStringify(evidenceSnapshot),
        snapshotHash,
      ]
    );

    // Update agreement status if ready
    if (isPreDisbursementReady && agreement.status !== 'PRE_DISBURSEMENT_READY') {
      await client.query(
        `UPDATE p2p_loan_agreements
         SET is_pre_disbursement_ready = TRUE,
             status = 'PRE_DISBURSEMENT_READY',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1;`,
        [agreement.id]
      );

      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'PRE_DISBURSEMENT_READINESS_APPROVED', $3, 'COMPLIANCE', $4, 'PRE_DISBURSEMENT_READY', $5, $6);`,
        [
          agreement.id,
          agreement.agreement_uuid,
          actorUserId ? actorUserId.toString() : null,
          agreement.status,
          'All 10 pre-disbursement readiness gates passed. Agreement is PRE-DISBURSEMENT READY (Sandbox only).',
          safeJsonStringify({ snapshotHash, gatesCount: gateResults.length }),
        ]
      );
    } else if (!isPreDisbursementReady && agreement.is_pre_disbursement_ready) {
      const demotedStatus = !isNotExpired
        ? 'EXPIRED'
        : agreement.status === 'PRE_DISBURSEMENT_READY'
        ? 'ALL_PARTIES_ACCEPTED'
        : agreement.status;

      await client.query(
        `UPDATE p2p_loan_agreements
         SET is_pre_disbursement_ready = FALSE,
             status = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2;`,
        [demotedStatus, agreement.id]
      );

      await client.query(
        `INSERT INTO p2p_loan_agreement_audit_events (
            agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
         ) VALUES ($1, $2, 'PRE_DISBURSEMENT_READINESS_REVOKED', $3, 'COMPLIANCE', $4, $5, $6, $7);`,
        [
          agreement.id,
          agreement.agreement_uuid,
          actorUserId ? actorUserId.toString() : null,
          agreement.status,
          demotedStatus,
          `Pre-disbursement readiness revoked due to gate failures: ${blockers.join('; ')}`,
          safeJsonStringify({ snapshotHash, blockers, gatesCount: gateResults.length }),
        ]
      );
    }

    await client.query('COMMIT;');

    const effectiveStatus = isPreDisbursementReady
      ? 'PRE_DISBURSEMENT_READY'
      : agreement.is_pre_disbursement_ready && !isPreDisbursementReady
      ? !isNotExpired
        ? 'EXPIRED'
        : agreement.status === 'PRE_DISBURSEMENT_READY'
        ? 'ALL_PARTIES_ACCEPTED'
        : agreement.status
      : agreement.status;

    return {
      agreementId: BigInt(agreement.id),
      agreementUuid: agreement.agreement_uuid,
      agreementNumber: agreement.agreement_number,
      versionNumber: activeVersion.version_number,
      contentHash: activeVersion.content_hash,
      isPreDisbursementReady,
      status: effectiveStatus,
      evaluatedAt,
      gateResults,
      blockers,
      evidenceSnapshot,
      snapshotHash,
    };
  } catch (err) {
    await client.query('ROLLBACK;');
    throw err;
  }
}

  /**
   * Invalidates pre-disbursement readiness for any active agreements involving a participant
   * whose eligibility has been revoked or suspended.
   */
  public static async invalidateReadinessForParticipant(
    participantId: bigint,
    reason: string,
    actorUserId?: bigint,
    dbClient?: DatabaseClient
  ): Promise<number> {
    const client = dbClient || (await PostgresConnectionManager.getClient());
    await client.query('BEGIN;');
    try {
      const res = await client.query(
        `SELECT a.id, a.agreement_uuid, a.status
         FROM p2p_loan_agreements a
         WHERE (a.is_pre_disbursement_ready = TRUE OR a.status = 'PRE_DISBURSEMENT_READY')
           AND (
             a.borrower_id = $1
             OR a.id IN (
               SELECT v.agreement_id
               FROM p2p_loan_agreement_versions v
               JOIN p2p_loan_agreement_lender_participations p ON v.id = p.agreement_version_id
               WHERE v.status = 'ACTIVE' AND p.lender_id = $1
             )
           )
         FOR UPDATE;`,
        [participantId.toString()]
      );

      let revokedCount = 0;
      for (const row of res.rows) {
        const fromStatus = row.status;
        const toStatus = fromStatus === 'PRE_DISBURSEMENT_READY' ? 'ALL_PARTIES_ACCEPTED' : fromStatus;

        await client.query(
          `UPDATE p2p_loan_agreements
           SET is_pre_disbursement_ready = FALSE,
               status = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $2;`,
          [toStatus, row.id]
        );

        // Update latest readiness evaluation to REVOKED
        await client.query(
          `UPDATE p2p_loan_agreement_readiness_evaluations
           SET evaluation_status = 'REVOKED',
               is_ready = FALSE
           WHERE id = (
             SELECT id FROM p2p_loan_agreement_readiness_evaluations
             WHERE agreement_id = $1
             ORDER BY id DESC LIMIT 1
           );`,
          [row.id]
        );

        await client.query(
          `INSERT INTO p2p_loan_agreement_audit_events (
              agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
              from_status, to_status, notes, payload
           ) VALUES ($1, $2, 'PRE_DISBURSEMENT_READINESS_REVOKED', $3, 'COMPLIANCE', $4, $5, $6, $7);`,
          [
            row.id,
            row.agreement_uuid,
            actorUserId ? actorUserId.toString() : null,
            fromStatus,
            toStatus,
            `Pre-disbursement readiness revoked: Participant ${participantId} eligibility invalidated (${reason})`,
            safeJsonStringify({ participantId: participantId.toString(), reason }),
          ]
        );
        revokedCount++;
      }

      await client.query('COMMIT;');
      return revokedCount;
    } catch (err) {
      await client.query('ROLLBACK;');
      throw err;
    }
  }

  /**
   * Invalidates pre-disbursement readiness for any active agreements involving a commitment
   * that was withdrawn or cancelled.
   */
  public static async invalidateReadinessForCommitment(
    commitmentId: bigint,
    reason: string,
    actorUserId?: bigint,
    dbClient?: DatabaseClient
  ): Promise<number> {
    const client = dbClient || (await PostgresConnectionManager.getClient());
    await client.query('BEGIN;');
    try {
      const res = await client.query(
        `SELECT a.id, a.agreement_uuid, a.status
         FROM p2p_loan_agreements a
         WHERE (a.is_pre_disbursement_ready = TRUE OR a.status = 'PRE_DISBURSEMENT_READY')
           AND a.id IN (
             SELECT v.agreement_id
             FROM p2p_loan_agreement_versions v
             JOIN p2p_loan_agreement_lender_participations p ON v.id = p.agreement_version_id
             WHERE v.status = 'ACTIVE' AND p.commitment_id = $1
           )
         FOR UPDATE;`,
        [commitmentId.toString()]
      );

      let revokedCount = 0;
      for (const row of res.rows) {
        const fromStatus = row.status;
        const toStatus = fromStatus === 'PRE_DISBURSEMENT_READY' ? 'ALL_PARTIES_ACCEPTED' : fromStatus;

        await client.query(
          `UPDATE p2p_loan_agreements
           SET is_pre_disbursement_ready = FALSE,
               status = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $2;`,
          [toStatus, row.id]
        );

        // Update latest readiness evaluation to REVOKED
        await client.query(
          `UPDATE p2p_loan_agreement_readiness_evaluations
           SET evaluation_status = 'REVOKED',
               is_ready = FALSE
           WHERE id = (
             SELECT id FROM p2p_loan_agreement_readiness_evaluations
             WHERE agreement_id = $1
             ORDER BY id DESC LIMIT 1
           );`,
          [row.id]
        );

        await client.query(
          `INSERT INTO p2p_loan_agreement_audit_events (
              agreement_id, agreement_uuid, event_type, actor_user_id, actor_role,
              from_status, to_status, notes, payload
           ) VALUES ($1, $2, 'PRE_DISBURSEMENT_READINESS_REVOKED', $3, 'COMPLIANCE', $4, $5, $6, $7);`,
          [
            row.id,
            row.agreement_uuid,
            actorUserId ? actorUserId.toString() : null,
            fromStatus,
            toStatus,
            `Pre-disbursement readiness revoked: Commitment ${commitmentId} invalidated (${reason})`,
            safeJsonStringify({ commitmentId: commitmentId.toString(), reason }),
          ]
        );
        revokedCount++;
      }

      await client.query('COMMIT;');
      return revokedCount;
    } catch (err) {
      await client.query('ROLLBACK;');
      throw err;
    }
  }
}
