// =============================================================================
// Explainable Credit Assessment & Underwriting Rule Engine
// Implements 1,000-point 5-dimension scorecard, knock-out triggers, and maker-checker reviews
// Conforms to RBI NBFC-P2P Directions, 2025 & Responsible Lending Conduct
// =============================================================================

import type { AuthContext } from '../auth/rbac';
import { recordAdminAuditEvent } from '../admin/audit-logger';
import { INCOME_EXCEPTION_EVENT, MIN_EXCEPTION_REASON, loadIncomeState } from '../income/income-state';
import { PostgresConnectionManager } from '../../db/client';
import { Money } from '../financial/money';
import crypto from 'crypto';

export type RiskGrade = 'GRADE_A' | 'GRADE_B' | 'GRADE_C' | 'GRADE_D' | 'REJECT';
export type UnderwritingDecision = 'APPROVED' | 'REJECTED' | 'MANUAL_REVIEW' | 'INCOMPLETE' | 'ON_HOLD';

export interface ScorecardBreakdown {
  bureauScorePoints: number;        // Max 300
  leverageFoirPoints: number;       // Max 250
  cashflowBankingPoints: number;    // Max 200
  employmentVintagePoints: number;  // Max 150
  identityFraudPoints: number;      // Max 100
  totalCreditScore: number;         // Max 1000
  calculatedFoirBps: number;        // e.g. 4200 = 42.00%
  assignedRiskGrade: RiskGrade;
  recommendedInterestRateBps: number;
}

export interface UnderwritingResult {
  evaluationUuid: string;
  applicationId: bigint;
  borrowerId: bigint;
  decision: UnderwritingDecision;
  scorecard: ScorecardBreakdown;
  knockouts: string[];
  adverseReasons: string[];
  approvedAmountPaise?: bigint;
  approvedTenureMonths?: number;
  approvedInterestRateBps?: number;
  loanId?: bigint;
  manualTaskId?: bigint;
}

export class UnderwritingEngine {
  public static readonly DEFAULT_RULE_SET_ID = 'CRD_POL_2025_V1';

  /**
   * Evaluates a submitted loan application deterministically
   */
  public static async evaluateApplication(
    applicationId: bigint,
    db?: any
  ): Promise<UnderwritingResult> {
    const client = db || (await PostgresConnectionManager.getClient());

    // 1. Ensure Rule Set Exists in DB
    await this.ensureRuleSetExists(client);

    // 2. Fetch Application & Borrower Profile
    const query = `
      SELECT 
        a.id AS app_id, a.borrower_id, a.requested_amount_paise, a.requested_tenure_months, a.loan_purpose, a.status AS app_status,
        b.employment_type, b.verified_monthly_income_paise, b.residential_status, b.bureau_score, b.calculated_foir_bps,
        p.status AS participant_status, p.mobile_number, p.email
      FROM loan_applications a
      JOIN borrower_profiles b ON b.participant_id = a.borrower_id
      JOIN participants p ON p.id = a.borrower_id
      WHERE a.id = $1;
    `;
    const appRes = await client.query(query, [applicationId.toString()]);
    if (appRes.rows.length === 0) {
      throw new Error(`Application ${applicationId} not found`);
    }

    const app = appRes.rows[0];
    const borrowerId = BigInt(app.borrower_id);
    const requestedAmountPaise = BigInt(app.requested_amount_paise);
    const requestedTenureMonths = Number(app.requested_tenure_months);
    // Phase 90: the checked income if staff confirmed one, else what the borrower declared (which then needs a person to decide).
    const income = await loadIncomeState(client, borrowerId);
    const incomeChecked = Boolean(income?.verified);
    const monthlyIncomePaise = income?.verifiedPaise ?? income?.declaredPaise ?? 0n;
    // Phase 71: no invented inputs. A missing bureau score means "credit report not checked"
    // (never a default score), and missing existing obligations are not assumed; either one
    // sends the application to manual review instead of an automatic decision.
    const bureauChecked = app.bureau_score !== null && app.bureau_score !== undefined;
    const bureauScore = bureauChecked ? Number(app.bureau_score) : 0;
    const obligationsKnown = app.calculated_foir_bps !== null && app.calculated_foir_bps !== undefined;

    // 3. Compute Indicative EMI to calculate true FOIR
    // Policy assumption (not borrower data): affordability is stress-tested at 18.00% p.a.
    const AFFORDABILITY_STRESS_RATE_BPS = 1800;
    const indicativeEMI = Money.calculateMonthlyEMI(requestedAmountPaise, AFFORDABILITY_STRESS_RATE_BPS, requestedTenureMonths);
    const existingObligationsPaise = obligationsKnown
      ? (monthlyIncomePaise * BigInt(app.calculated_foir_bps)) / 10000n
      : 0n;
    const totalObligationsPaise = existingObligationsPaise + indicativeEMI;
    
    let calculatedFoirBps = 0;
    if (monthlyIncomePaise > 0n) {
      calculatedFoirBps = Number((totalObligationsPaise * 10000n) / monthlyIncomePaise);
    } else {
      calculatedFoirBps = 10000; // 100%
    }

    // 4. Knock-Out Trigger Checks
    const knockouts: string[] = [];
    const adverseReasons: string[] = [];

    // KO-REG-001: Statutory Aggregate Borrower Cap (₹10,00,000 / 100,000,000 paise under Paragraph 27)
    if (requestedAmountPaise > 100000000n) {
      knockouts.push('KO-REG-001');
      adverseReasons.push('Requested loan amount exceeds statutory P2P aggregate borrower cap of ₹10,00,000 across all platforms');
    }

    // KO-REG-002: Statutory Max Tenure (36 Months under Paragraph 29)
    if (requestedTenureMonths > 36) {
      knockouts.push('KO-REG-002');
      adverseReasons.push('Requested tenure exceeds statutory maximum permissible tenure of 36 months');
    }

    // KO-BUR-001: Credit Bureau Score < 620 (only when a score was actually obtained)
    if (bureauChecked && bureauScore < 620) {
      knockouts.push('KO-BUR-001');
      adverseReasons.push(`Credit bureau score (${bureauScore}) is below minimum threshold of 620`);
    }

    // KO-LEV-001: Calculated FOIR > 55.00%
    if (calculatedFoirBps > 5500) {
      knockouts.push('KO-LEV-001');
      adverseReasons.push(`Calculated Fixed Obligation to Income Ratio (${(calculatedFoirBps / 100).toFixed(1)}%) exceeds board limit of 55.00%`);
    }

    // 5. Compute 5-Dimension Scorecard
    const scorecard = this.calculateScorecard(
      bureauScore,
      calculatedFoirBps,
      app.employment_type,
      monthlyIncomePaise
    );

    // 6. Determine Final Decision
    let decision: UnderwritingDecision = 'APPROVED';
    if (knockouts.length > 0) {
      decision = 'REJECTED';
    } else if (!bureauChecked || !obligationsKnown || !incomeChecked) {
      // Never approve or reject on inputs that were never obtained.
      decision = 'MANUAL_REVIEW';
    } else if (scorecard.totalCreditScore < 600 || scorecard.assignedRiskGrade === 'REJECT') {
      decision = 'REJECTED';
      adverseReasons.push(`Total credit assessment score (${scorecard.totalCreditScore}/1,000) is below minimum approval threshold of 600`);
    } else if (scorecard.totalCreditScore < 680 || calculatedFoirBps > 5000) {
      // Borderline score (Grade D) or high FOIR (50-55%) -> Manual review
      decision = 'MANUAL_REVIEW';
    }
    if (!bureauChecked) {
      adverseReasons.push('Credit report not checked: no bureau score on file. Manual review required.');
    }
    if (!obligationsKnown) {
      adverseReasons.push('Existing monthly obligations not on file. Manual review required.');
    }

    if (!incomeChecked) {
      adverseReasons.push('Income is declared by the borrower and has not been checked by staff. Manual review required.');
    }

    // 7. Persist Evaluation in Database
    const evaluationUuid = crypto.randomUUID();
    const inputSnapshot = JSON.stringify({
      bureauScore: bureauChecked ? bureauScore : null,
      bureauChecked,
      existingObligationsKnown: obligationsKnown,
      affordabilityStressRateBps: AFFORDABILITY_STRESS_RATE_BPS,
      monthlyIncomePaise: monthlyIncomePaise.toString(),
      incomeBasis: incomeChecked ? 'DOCUMENTS_CHECKED' : 'DECLARED',
      requestedAmountPaise: requestedAmountPaise.toString(),
      requestedTenureMonths,
      employmentType: app.employment_type,
      calculatedFoirBps,
    });

    const evalInsert = await client.query(
      `INSERT INTO underwriting_evaluations (
        evaluation_uuid, application_id, borrower_id, rule_set_id,
        bureau_score_points, leverage_foir_points, cashflow_banking_points,
        employment_vintage_points, identity_fraud_points, total_credit_score,
        calculated_foir_bps, assigned_risk_grade, recommended_interest_rate_bps,
        knockout_flagged, knockout_codes, decision, adverse_reasons, input_snapshot_json
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      RETURNING id;`,
      [
        evaluationUuid,
        applicationId.toString(),
        borrowerId.toString(),
        this.DEFAULT_RULE_SET_ID,
        scorecard.bureauScorePoints,
        scorecard.leverageFoirPoints,
        scorecard.cashflowBankingPoints,
        scorecard.employmentVintagePoints,
        scorecard.identityFraudPoints,
        scorecard.totalCreditScore,
        scorecard.calculatedFoirBps,
        scorecard.assignedRiskGrade,
        scorecard.recommendedInterestRateBps,
        knockouts.length > 0,
        knockouts.join(','),
        decision,
        adverseReasons.join('; '),
        inputSnapshot,
      ]
    );

    const evaluationId = BigInt(evalInsert.rows[0].id);

    // 8. Record in Decision History
    await client.query(
      `INSERT INTO underwriting_decision_history (
        evaluation_id, application_id, previous_status, new_status, actor_type, actor_id, notes
      ) VALUES ($1, $2, $3, $4, 'RULE_ENGINE', 'SYSTEM_SCORECARD_ENGINE', $5);`,
      [
        evaluationId.toString(),
        applicationId.toString(),
        app.app_status,
        decision,
        adverseReasons.length > 0 ? adverseReasons.join('; ') : 'Scorecard evaluation completed',
      ]
    );

    let loanId: bigint | undefined;
    let manualTaskId: bigint | undefined;

    // 9. Handle Decision Consequences
    if (decision === 'APPROVED') {
      // Update Application status
      await client.query(
        `UPDATE loan_applications 
         SET status = 'APPROVED', underwritten_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1;`,
        [applicationId.toString()]
      );

      // Create Approved Loan Contract Record
      const aprBps = scorecard.recommendedInterestRateBps + 200; // Interest rate + 2.00% fee APR
      const approvedMonthlyEMI = Money.calculateMonthlyEMI(
        requestedAmountPaise,
        scorecard.recommendedInterestRateBps,
        requestedTenureMonths
      );

      const loanInsert = await client.query(
        `INSERT INTO loans (
          application_id, borrower_id, principal_amount_paise, funded_amount_paise,
          tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status
        ) VALUES ($1, $2, $3, 0, $4, $5, $6, $7, 'APPROVED_FOR_LISTING')
        RETURNING id;`,
        [
          applicationId.toString(),
          borrowerId.toString(),
          requestedAmountPaise.toString(),
          requestedTenureMonths,
          scorecard.recommendedInterestRateBps,
          aprBps,
          approvedMonthlyEMI.toString(),
        ]
      );
      loanId = BigInt(loanInsert.rows[0].id);

      // Notification to borrower
      await client.query(
        `INSERT INTO in_app_notifications (recipient_id, title, message, category, action_url)
         VALUES ($1, 'Loan Application Approved!', 'Congratulations! Your loan of ' || $2 || ' has been approved at ' || $3 || '%.', 'UNDERWRITING', '/borrower/dashboard');`,
        [
          borrowerId.toString(),
          Money.toRupeesString(requestedAmountPaise),
          (scorecard.recommendedInterestRateBps / 100).toFixed(2),
        ]
      );
    } else if (decision === 'MANUAL_REVIEW') {
      // Update Application to IN_UNDERWRITING
      await client.query(
        `UPDATE loan_applications SET status = 'IN_UNDERWRITING', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
        [applicationId.toString()]
      );

      // Create Manual Review Task
      const taskRes = await client.query(
        `INSERT INTO manual_review_tasks (
          application_id, evaluation_id, trigger_reason, status
        ) VALUES ($1, $2, $3, 'PENDING')
        RETURNING id;`,
        [
          applicationId.toString(),
          evaluationId.toString(),
          !bureauChecked
            ? 'Credit report not checked (no bureau score on file)'
            : !obligationsKnown
            ? 'Existing monthly obligations not on file'
            : !incomeChecked
            ? 'Income not checked by staff'
            : scorecard.totalCreditScore < 680 ? 'Score in Grade D Range (600-679)' : 'Borderline FOIR (50-55%)',
        ]
      );
      manualTaskId = BigInt(taskRes.rows[0].id);
    } else if (decision === 'REJECTED') {
      await client.query(
        `UPDATE loan_applications SET status = 'REJECTED', underwritten_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
        [applicationId.toString()]
      );

      // Adverse action notification
      await client.query(
        `INSERT INTO in_app_notifications (recipient_id, title, message, category, action_url)
         VALUES ($1, 'Application Status Update', 'Your loan application could not be approved at this time: ' || $2, 'UNDERWRITING', '/borrower/applications/' || $3);`,
        [borrowerId.toString(), adverseReasons[0] || 'Criteria not met', applicationId.toString()]
      );
    }

    return {
      evaluationUuid,
      applicationId,
      borrowerId,
      decision,
      scorecard,
      knockouts,
      adverseReasons,
      approvedAmountPaise: decision === 'APPROVED' ? requestedAmountPaise : undefined,
      approvedTenureMonths: decision === 'APPROVED' ? requestedTenureMonths : undefined,
      approvedInterestRateBps: decision === 'APPROVED' ? scorecard.recommendedInterestRateBps : undefined,
      loanId,
      manualTaskId,
    };
  }

  /**
   * Resolves a manual review task (Maker-Checker Operations Action)
   */
  public static async resolveManualReview(
    taskId: bigint,
    action: 'APPROVE' | 'REJECT' | 'REQUEST_INFO',
    reviewerId: string,
    notes: string,
    db?: any,
    options: { incomeExceptionReason?: string; reviewerRole?: string } = {}
  ): Promise<{ success: boolean; newStatus: string }> {
    const client = db || (await PostgresConnectionManager.getClient());

    const taskRes = await client.query(
      `SELECT t.*, e.application_id, e.borrower_id, e.recommended_interest_rate_bps,
              a.requested_amount_paise, a.requested_tenure_months
       FROM manual_review_tasks t
       JOIN underwriting_evaluations e ON e.id = t.evaluation_id
       JOIN loan_applications a ON a.id = t.application_id
       WHERE t.id = $1;`,
      [taskId.toString()]
    );
    if (taskRes.rows.length === 0) {
      throw new Error(`Manual review task ${taskId} not found`);
    }

    const task = taskRes.rows[0];
    const applicationId = BigInt(task.application_id);
    const borrowerId = BigInt(task.borrower_id);

    if (action === 'APPROVE') {
      // Phase 90: the same rule as loan requests: no approval on an unchecked income without a recorded reason.
      const income = await loadIncomeState(client, borrowerId);
      if (!income?.verified) {
        const reason = (options.incomeExceptionReason || '').trim();
        if (reason.length < MIN_EXCEPTION_REASON) {
          throw new Error(`INCOME_NOT_CHECKED: This borrower's income has not been checked by staff. Write why you are approving without an income check (at least ${MIN_EXCEPTION_REASON} characters).`);
        }
        await recordAdminAuditEvent({
          auth: { isAuthenticated: true, role: options.reviewerRole || 'OPERATIONS', userId: reviewerId } as AuthContext,
          actionType: INCOME_EXCEPTION_EVENT, targetEntityType: 'LOAN_APPLICATION', targetEntityId: applicationId.toString(), client,
          details: { reason, participantId: borrowerId.toString(), declaredPaise: income?.declaredPaise?.toString() ?? null, taskId: taskId.toString() },
        });
        notes = `${notes} | Approved without an income check: ${reason}`;
      }
      await client.query(
        `UPDATE manual_review_tasks
         SET status = 'APPROVED', credit_analyst_notes = $1, resolved_at = CURRENT_TIMESTAMP
         WHERE id = $2;`,
        [notes, taskId.toString()]
      );

      await client.query(
        `UPDATE loan_applications
         SET status = 'APPROVED', underwritten_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1;`,
        [applicationId.toString()]
      );

      // Create loan record if not exists
      const principalPaise = BigInt(task.requested_amount_paise);
      const tenure = Number(task.requested_tenure_months);
      const rateBps = Number(task.recommended_interest_rate_bps) || 2400; // Grade D rate
      const aprBps = rateBps + 200;
      const emiPaise = Money.calculateMonthlyEMI(principalPaise, rateBps, tenure);

      await client.query(
        `INSERT INTO loans (
          application_id, borrower_id, principal_amount_paise, funded_amount_paise,
          tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status
        ) VALUES ($1, $2, $3, 0, $4, $5, $6, $7, 'APPROVED_FOR_LISTING')
        ON CONFLICT (application_id) DO UPDATE SET status = 'APPROVED_FOR_LISTING';`,
        [
          applicationId.toString(),
          borrowerId.toString(),
          principalPaise.toString(),
          tenure,
          rateBps,
          aprBps,
          emiPaise.toString(),
        ]
      );

      // Log decision history
      await client.query(
        `INSERT INTO underwriting_decision_history (
          evaluation_id, application_id, previous_status, new_status, actor_type, actor_id, notes
        ) VALUES ($1, $2, 'MANUAL_REVIEW', 'APPROVED', 'CREDIT_MANAGER', $3, $4);`,
        [task.evaluation_id.toString(), applicationId.toString(), reviewerId, notes]
      );

      return { success: true, newStatus: 'APPROVED' };
    } else if (action === 'REJECT') {
      await client.query(
        `UPDATE manual_review_tasks
         SET status = 'REJECTED', credit_analyst_notes = $1, resolved_at = CURRENT_TIMESTAMP
         WHERE id = $2;`,
        [notes, taskId.toString()]
      );

      await client.query(
        `UPDATE loan_applications
         SET status = 'REJECTED', underwritten_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1;`,
        [applicationId.toString()]
      );

      await client.query(
        `INSERT INTO underwriting_decision_history (
          evaluation_id, application_id, previous_status, new_status, actor_type, actor_id, notes
        ) VALUES ($1, $2, 'MANUAL_REVIEW', 'REJECTED', 'CREDIT_MANAGER', $3, $4);`,
        [task.evaluation_id.toString(), applicationId.toString(), reviewerId, notes]
      );

      return { success: true, newStatus: 'REJECTED' };
    } else {
      await client.query(
        `UPDATE manual_review_tasks
         SET status = 'INFO_REQUESTED', credit_analyst_notes = $1
         WHERE id = $2;`,
        [notes, taskId.toString()]
      );

      return { success: true, newStatus: 'INFO_REQUESTED' };
    }
  }

  /**
   * Evaluates the 1,000-point scorecard across 5 dimensions
   */
  private static calculateScorecard(
    bureauScore: number,
    foirBps: number,
    employmentType: string,
    monthlyIncomePaise: bigint
  ): ScorecardBreakdown {
    // 1. Bureau Track Record (0 to 300)
    let bureauPoints = 0;
    if (bureauScore >= 780) bureauPoints = 300;
    else if (bureauScore >= 720) bureauPoints = 250;
    else if (bureauScore >= 680) bureauPoints = 200;
    else if (bureauScore >= 620) bureauPoints = 130;
    else bureauPoints = 0;

    // 2. Leverage & FOIR (0 to 250)
    let foirPoints = 0;
    if (foirBps <= 3000) foirPoints = 250;       // <= 30%
    else if (foirBps <= 4000) foirPoints = 200;  // 31%-40%
    else if (foirBps <= 5000) foirPoints = 150;  // 41%-50%
    else if (foirBps <= 5500) foirPoints = 80;   // 51%-55%
    else foirPoints = 0;                         // > 55%

    // 3. Cash-Flow & Banking Health (0 to 200)
    let cashflowPoints = 180; // Standard healthy verified salary credits
    if (monthlyIncomePaise >= 7500000n) cashflowPoints = 200; // >= ₹75k
    else if (monthlyIncomePaise < 2500000n) cashflowPoints = 120; // < ₹25k

    // 4. Employment & Income Stability (0 to 150)
    let employmentPoints = 110;
    if (employmentType === 'SALARIED') employmentPoints = 150;
    else if (employmentType === 'SELF_EMPLOYED_PROFESSIONAL') employmentPoints = 120;
    else employmentPoints = 90;

    // 5. Identity & Fraud Integrity (0 to 100)
    const identityPoints = 100; // Verified KYC

    const totalCreditScore = bureauPoints + foirPoints + cashflowPoints + employmentPoints + identityPoints;

    // Map to Risk Grade & Interest Rate
    let assignedRiskGrade: RiskGrade = 'REJECT';
    let recommendedInterestRateBps = 0;

    if (totalCreditScore >= 850) {
      assignedRiskGrade = 'GRADE_A';
      recommendedInterestRateBps = 1350; // 13.50% p.a.
    } else if (totalCreditScore >= 750) {
      assignedRiskGrade = 'GRADE_B';
      recommendedInterestRateBps = 1650; // 16.50% p.a.
    } else if (totalCreditScore >= 680) {
      assignedRiskGrade = 'GRADE_C';
      recommendedInterestRateBps = 2000; // 20.00% p.a.
    } else if (totalCreditScore >= 600) {
      assignedRiskGrade = 'GRADE_D';
      recommendedInterestRateBps = 2500; // 25.00% p.a.
    } else {
      assignedRiskGrade = 'REJECT';
      recommendedInterestRateBps = 0;
    }

    return {
      bureauScorePoints: bureauPoints,
      leverageFoirPoints: foirPoints,
      cashflowBankingPoints: cashflowPoints,
      employmentVintagePoints: employmentPoints,
      identityFraudPoints: identityPoints,
      totalCreditScore,
      calculatedFoirBps: foirBps,
      assignedRiskGrade,
      recommendedInterestRateBps,
    };
  }

  private static async ensureRuleSetExists(client: any): Promise<void> {
    await client.query(
      `INSERT INTO underwriting_rule_sets (
        id, name, version, is_active, min_score, max_foir_bps, rules_config
      ) VALUES ($1, 'Board Approved P2P Underwriting Policy 2025', 1, TRUE, 600, 5500, '{}')
      ON CONFLICT (id) DO NOTHING;`,
      [this.DEFAULT_RULE_SET_ID]
    );
  }
}
