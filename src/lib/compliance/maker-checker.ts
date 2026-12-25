// =============================================================================
// Maker-Checker & Segregation of Duties Compliance Engine
// Enforces: Dual-control authorization on high-risk KYC, PEP, sanctions, and EDD cases.
// Invariant: Maker and Checker MUST be distinct individuals (Self-approval blocked).
// Compliance: RBI KYC Directions 2025 §4 & Enterprise Internal Controls
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';
import { assessAndSaveRisk } from './customer-risk';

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

/** Possible sanctions matches: ADMIN and COMPLIANCE only, on every route and list. */
export const seesSanctionsCases = (role: string) => role === 'ADMIN' || role === 'COMPLIANCE';

/** Refuses any other role a sanctions case, whichever route it came through. */
export async function assertMayActOnCase(db: any, caseId: unknown, role: string): Promise<void> {
  if (seesSanctionsCases(role)) return;
  const c = (await db.query(`SELECT case_type FROM compliance_cases WHERE id::text = $1;`, [String(caseId ?? '').toLowerCase()])).rows[0];
  if (c?.case_type === 'SANCTIONS_POTENTIAL_MATCH') throw new Error('Unauthorized: Only compliance officers and administrators can act on this case.');
}

/**
 * Phase 98: possible matches are decided on Customer re-checks only. There a decision is tied to the matches and the opinion the
 * person read; the general case routes can't tell "agree" from the opposite.
 */
export async function refuseSanctionsHere(db: any, caseId: unknown): Promise<void> {
  const c = (await db.query(`SELECT case_type FROM compliance_cases WHERE id::text = $1;`, [String(caseId ?? '').toLowerCase()])).rows[0];
  if (c?.case_type === 'SANCTIONS_POTENTIAL_MATCH') throw new Error('USE_RESCREENING: Decide possible sanctions matches on the Customer re-checks screen.');
}

const OPEN_CASE_STATUSES = ['OPEN', 'ASSIGNED', 'MAKER_RECOMMENDED', 'ESCALATED'];

/** Actor id recorded for system-initiated case actions (no human user). */
export const SYSTEM_ACTOR_USER_ID = 0;

export class MakerCheckerEngine {
  /**
   * Phase 58 (ADR-001): Opens a compliance case for an automated KYC exception, or reuses the
   * participant's existing open case of the same type (at most one open case per type is
   * enforced by a partial unique index). New reasons are merged into case_details.
   */
  public static async openOrReuseCase(
    params: {
      participantId: number;
      caseType: CaseType;
      priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
      reasons: string[];
      source: string;
      details?: Record<string, unknown>;
    },
    dbClient?: any
  ): Promise<{ caseId: string; created: boolean }> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const detailsJson = JSON.stringify({
      source: params.source,
      reasons: params.reasons,
      ...(params.details || {}),
    });

    const inserted = await db.query(
      `INSERT INTO compliance_cases (participant_id, case_type, priority, status, case_details)
       VALUES ($1, $2, $3, 'OPEN', $4::jsonb)
       ON CONFLICT (participant_id, case_type)
         WHERE status IN ('OPEN', 'ASSIGNED', 'MAKER_RECOMMENDED', 'ESCALATED')
       DO NOTHING
       RETURNING id;`,
      [params.participantId, params.caseType, params.priority, detailsJson]
    );

    if (inserted.rows.length > 0) {
      const caseId = String(inserted.rows[0].id);
      await db.query(
        `INSERT INTO compliance_case_actions (case_id, action_type, performed_by_user_id, action_payload)
         VALUES ($1, 'CASE_CREATED', $2, $3);`,
        [caseId, SYSTEM_ACTOR_USER_ID, JSON.stringify({ actor: `SYSTEM:${params.source}`, reasons: params.reasons })]
      );
      return { caseId, created: true };
    }

    const existing = await db.query(
      `SELECT id, case_details FROM compliance_cases
       WHERE participant_id = $1 AND case_type = $2 AND status = ANY($3::text[])
       ORDER BY created_at DESC LIMIT 1;`,
      [params.participantId, params.caseType, OPEN_CASE_STATUSES]
    );
    if (existing.rows.length === 0) {
      throw new Error(`COMPLIANCE_CASE_RESOLUTION_FAILED: Could not open or locate a ${params.caseType} case.`);
    }
    const caseId = String(existing.rows[0].id);
    const prior = existing.rows[0].case_details || {};
    const priorReasons: string[] = Array.isArray(prior.reasons) ? prior.reasons : [];
    const merged = Array.from(new Set([...priorReasons, ...params.reasons]));
    await db.query(
      `UPDATE compliance_cases
       SET case_details = COALESCE(case_details, '{}'::jsonb) || $2::jsonb,
           priority = CASE WHEN $3 = 'CRITICAL' OR (priority = 'LOW' AND $3 IN ('MEDIUM','HIGH'))
                             OR (priority = 'MEDIUM' AND $3 = 'HIGH') THEN $3 ELSE priority END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1;`,
      [caseId, JSON.stringify({ reasons: merged, lastSource: params.source }), params.priority]
    );
    return { caseId, created: false };
  }

  /** The first opinion no longer covers what is now on the case, so it has to be given again. */
  public static async resetRecommendation(db: any, caseId: string, why: string): Promise<void> {
    const back = await db.query(`UPDATE compliance_cases SET status = 'ASSIGNED', maker_recommendation = NULL, updated_at = NOW() WHERE id = $1 AND status = 'MAKER_RECOMMENDED' RETURNING id;`, [caseId]);
    if (back.rows.length) await db.query(`INSERT INTO compliance_case_actions (case_id, action_type, performed_by_user_id, action_payload) VALUES ($1, 'ASSIGNED', $2, $3);`, [caseId, SYSTEM_ACTOR_USER_ID, JSON.stringify({ why })]);
  }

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

    const c = await db.query('SELECT status FROM compliance_cases WHERE id = $1', [caseId]);
    if (c.rows.length === 0) throw new Error(`Case ${caseId} not found.`);

    // Phase 98: only a case still waiting for a first opinion. A decided case can't be pulled back, nor a waiting opinion replaced.
    const saved = await db.query(
      `UPDATE compliance_cases
       SET status = 'MAKER_RECOMMENDED',
           maker_user_id = $1,
           maker_recommendation = $2,
           maker_notes = $3,
           maker_timestamp = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4 AND status IN ('OPEN', 'ASSIGNED', 'ESCALATED') RETURNING id;`,
      [makerUserId, recommendation, notes, caseId]
    );
    if (saved.rows.length === 0) throw new Error('CASE_CHANGED: Someone else has already acted on this case. Refresh and look again.');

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

    // Phase 98: one decision at a time per customer. The locks hold when the caller runs this in a transaction (every route does).
    await db.query('SELECT id FROM participants WHERE id = (SELECT participant_id FROM compliance_cases WHERE id = $1) FOR UPDATE', [caseId]);
    const c = await db.query(
      'SELECT maker_user_id, maker_recommendation, status, participant_id FROM compliance_cases WHERE id = $1 FOR UPDATE',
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

    // Approving accepts the customer, so it takes two people who both say yes.
    if (decision === 'APPROVED' && c.rows[0].maker_recommendation !== 'APPROVE') {
      throw new Error('CASE_CHANGED: The first reviewer did not recommend approval. Send it back to them, or reject it.');
    }

    let nextStatus: CaseStatus = 'CHECKER_APPROVED';
    if (decision === 'OVERRULED_REJECT') nextStatus = 'REJECTED';
    if (decision === 'RETURNED_TO_MAKER') nextStatus = 'ASSIGNED';

    const decided = await db.query(
      `UPDATE compliance_cases
       SET status = $1,
           checker_user_id = $2,
           checker_decision = $3,
           checker_notes = $4,
           checker_timestamp = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $5 AND status = 'MAKER_RECOMMENDED' RETURNING id;`,
      [nextStatus, checkerUserId, decision, notes, caseId]
    );
    if (decided.rows.length === 0) throw new Error('CASE_CHANGED: Someone else has already decided this case. Refresh and look again.');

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

    // Phase 97: a cleared match no longer counts towards the customer's risk level, and a confirmed one always does.
    if (nextStatus !== 'ASSIGNED') await assessAndSaveRisk(db, c.rows[0].participant_id);

    // Phase 58: KYC is verified only when NO other compliance case for this participant remains open.
    const otherOpen = await db.query(
      `SELECT COUNT(*)::int AS n FROM compliance_cases
       WHERE participant_id = $1 AND id <> $2 AND status = ANY($3::text[]);`,
      [c.rows[0].participant_id, caseId, OPEN_CASE_STATUSES]
    );
    const hasOtherOpenCases = Number(otherOpen.rows[0]?.n || 0) > 0;

    // Phase 58: A checker rejection is recorded on the onboarding application with its reason
    // (RBI KYC Directions: rejections must be reasoned and recorded).
    if (nextStatus === 'REJECTED') {
      await db.query(
        `UPDATE customer_onboarding_applications
         SET status = 'KYC_REJECTED', rejection_reason_code = 'COMPLIANCE_CASE_REJECTED',
             rejection_notes = $2, updated_at = CURRENT_TIMESTAMP
         WHERE participant_id = $1 AND status IN ('KYC_REVIEW_REQUIRED', 'EDD_PENDING', 'EDD_IN_PROGRESS', 'KYC_IN_PROGRESS');`,
        [c.rows[0].participant_id, notes]
      );
    }

    // If Checker approved, update customer onboarding application status
    if (nextStatus === 'CHECKER_APPROVED' && !hasOtherOpenCases) {
      const verified = await db.query(
        `UPDATE customer_onboarding_applications
         SET status = 'KYC_VERIFIED', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE participant_id = $1 AND status IN ('KYC_REVIEW_REQUIRED', 'EDD_PENDING', 'EDD_IN_PROGRESS', 'KYC_IN_PROGRESS') RETURNING id;`,
        [c.rows[0].participant_id]
      );
      // A rejected application stays rejected, whatever else is approved later: nothing to activate.
      if (verified.rows.length > 0) await db.query(
        // Phase 93: cases now also open for existing customers, so approving one must not reactivate a suspended account.
        "UPDATE participants SET status = 'ACTIVE', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND status = 'PENDING_VERIFICATION'",
        [c.rows[0].participant_id]
      );
    }

    return { success: true, newStatus: nextStatus };
  }
}
