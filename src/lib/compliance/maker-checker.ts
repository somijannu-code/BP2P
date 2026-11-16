// =============================================================================
// Maker-Checker & Segregation of Duties Compliance Engine
// Enforces: Dual-control authorization on high-risk KYC, PEP, sanctions, and EDD cases.
// Invariant: Maker and Checker MUST be distinct individuals (Self-approval blocked).
// Compliance: RBI KYC Directions 2025 §4 & Enterprise Internal Controls
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';

export type CaseType =
  | 'KYC_REVIEW'
  | 'PEP_EVALUATION'
  | 'SANCTIONS_POTENTIAL_MATCH'
  | 'EDD_ONBOARDING'
  | 'HIGH_RISK_CUSTOMER'
  | 'PERIODIC_REVIEW'
  | 'BENEFICIAL_OWNERSHIP_UNRESOLVED';

export type CaseStatus =
  | 'OPEN'
  | 'ASSIGNED'
  | 'MAKER_RECOMMENDED'
  | 'CHECKER_APPROVED'
  | 'REJECTED'
  | 'ESCALATED'
  | 'CLOSED';

export class MakerCheckerEngine {
  /**
   * Assigns a compliance case to a Maker for evaluation
   */
  public static async assignCase(
    caseId: string,
    makerUserId: number,
    dbClient?: any
  ): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    await db.query(
      `UPDATE compliance_cases
       SET status = 'ASSIGNED', maker_user_id = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 AND status = 'OPEN'`,
      [makerUserId, caseId]
    );

    await db.query(
      `INSERT INTO compliance_case_actions (case_id, action_type, performed_by_user_id, action_payload)
       VALUES ($1, 'ASSIGNED', $2, $3);`,
      [caseId, makerUserId, JSON.stringify({ assignedTo: makerUserId })]
    );
  }

  /**
   * Maker submits recommendation for dual-control approval
   */
  public static async submitMakerRecommendation(
    caseId: string,
    makerUserId: number,
    recommendation: 'APPROVE' | 'REJECT' | 'REQUEST_MORE_DOCS' | 'ESCALATE_TO_GRO',
    notes: string,
    dbClient?: any
  ): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const c = await db.query('SELECT status, maker_user_id FROM compliance_cases WHERE id = $1', [caseId]);
    if (c.rows.length === 0) throw new Error(`Case ${caseId} not found.`);

    await db.query(
      `UPDATE compliance_cases
       SET status = 'MAKER_RECOMMENDED',
           maker_user_id = $1,
           maker_recommendation = $2,
           maker_notes = $3,
           maker_timestamp = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4;`,
      [makerUserId, recommendation, notes, caseId]
    );

    await db.query(
      `INSERT INTO compliance_case_actions (case_id, action_type, performed_by_user_id, action_payload)
       VALUES ($1, 'MAKER_SUBMITTED', $2, $3);`,
      [caseId, makerUserId, JSON.stringify({ recommendation, notes })]
    );
  }

  /**
   * Checker issues final independent approval or rejection.
   * Strictly verifies that Checker != Maker!
   */
  public static async executeCheckerDecision(
    caseId: string,
    checkerUserId: number,
    decision: 'APPROVED' | 'OVERRULED_REJECT' | 'RETURNED_TO_MAKER',
    notes: string,
    dbClient?: any
  ): Promise<{ success: boolean; newStatus: CaseStatus }> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const c = await db.query(
      'SELECT maker_user_id, status, participant_id FROM compliance_cases WHERE id = $1',
      [caseId]
    );

    if (c.rows.length === 0) throw new Error(`Case ${caseId} not found.`);
    const makerId = Number(c.rows[0].maker_user_id);

    // DUAL CONTROL INVARIANT
    if (makerId === checkerUserId) {
      throw new Error(
        `Segregation of Duties Violation: Checker (User ${checkerUserId}) cannot approve ` +
        `their own recommended case decision. Independent second-officer review is mandatory.`
      );
    }

    if (c.rows[0].status !== 'MAKER_RECOMMENDED') {
      throw new Error(`Case ${caseId} is not in 'MAKER_RECOMMENDED' status (current: '${c.rows[0].status}').`);
    }

    let nextStatus: CaseStatus = 'CHECKER_APPROVED';
    if (decision === 'OVERRULED_REJECT') nextStatus = 'REJECTED';
    if (decision === 'RETURNED_TO_MAKER') nextStatus = 'ASSIGNED';

    await db.query(
      `UPDATE compliance_cases
       SET status = $1,
           checker_user_id = $2,
           checker_decision = $3,
           checker_notes = $4,
           checker_timestamp = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $5;`,
      [nextStatus, checkerUserId, decision, notes, caseId]
    );

    await db.query(
      `INSERT INTO compliance_case_actions (case_id, action_type, performed_by_user_id, action_payload)
       VALUES ($1, $2, $3, $4);`,
      [
        caseId,
        decision === 'APPROVED' ? 'CHECKER_APPROVED' : 'CHECKER_REJECTED',
        checkerUserId,
        JSON.stringify({ decision, notes }),
      ]
    );

    // If Checker approved, update customer onboarding application status
    if (nextStatus === 'CHECKER_APPROVED') {
      await db.query(
        `UPDATE customer_onboarding_applications
         SET status = 'KYC_VERIFIED', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE participant_id = $1 AND status IN ('KYC_REVIEW_REQUIRED', 'EDD_IN_PROGRESS', 'KYC_IN_PROGRESS');`,
        [c.rows[0].participant_id]
      );
      await db.query(
        "UPDATE participants SET status = 'ACTIVE', updated_at = CURRENT_TIMESTAMP WHERE id = $1",
        [c.rows[0].participant_id]
      );
    }

    return { success: true, newStatus: nextStatus };
  }
}
