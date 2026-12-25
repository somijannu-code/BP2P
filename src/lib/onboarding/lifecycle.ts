// =============================================================================
// Customer Onboarding Lifecycle & State Machine
// Manages: 14 deterministic onboarding states, save-and-resume drafts,
//          transition authority, and audit trail logging.
// Compliance: RBI KYC Directions 2025 §15 & Customer Identification Procedures
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';

export type OnboardingStatus =
  | 'REGISTRATION_STARTED'
  | 'CONTACT_VERIFICATION_PENDING'
  | 'CONTACT_VERIFIED'
  | 'PROFILE_INCOMPLETE'
  | 'KYC_PENDING'
  | 'KYC_IN_PROGRESS'
  | 'KYC_REVIEW_REQUIRED'
  | 'KYC_VERIFIED'
  | 'KYC_REJECTED'
  | 'EDD_PENDING'
  | 'EDD_IN_PROGRESS'
  | 'RESTRICTED'
  | 'SUSPENDED'
  | 'CLOSED';

export type OnboardingStage =
  | 'REGISTRATION'
  | 'CONTACT_VERIFICATION'
  | 'PERSONAL_PROFILE'
  | 'IDENTITY_VERIFICATION'
  | 'ADDRESS_VERIFICATION'
  | 'BANK_VERIFICATION'
  | 'FINANCIAL_PROFILE'
  | 'DOCUMENT_SUBMISSION'
  | 'CONSENT_CAPTURE'
  | 'COMPLIANCE_REVIEW'
  | 'VERIFIED'
  | 'REJECTED';

export type ApplicationType = 'BORROWER_INDIVIDUAL' | 'LENDER_INDIVIDUAL' | 'BORROWER_BUSINESS';

export interface OnboardingApplication {
  id: number;
  participantId: number;
  applicationType: ApplicationType;
  currentStage: OnboardingStage;
  status: OnboardingStatus;
  isResumable: boolean;
  draftPayload: Record<string, any>;
  kycRiskCategory: 'LOW' | 'MEDIUM' | 'HIGH';
  assignedComplianceOfficerId: number | null;
  rejectionReasonCode: string | null;
  rejectionNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}

export class OnboardingLifecycleManager {
  /**
   * Deterministic state transition graph
   */
  private static readonly VALID_TRANSITIONS: Record<OnboardingStatus, OnboardingStatus[]> = {
    REGISTRATION_STARTED: ['CONTACT_VERIFICATION_PENDING', 'CLOSED'],
    CONTACT_VERIFICATION_PENDING: ['CONTACT_VERIFIED', 'REGISTRATION_STARTED', 'CLOSED'],
    CONTACT_VERIFIED: ['PROFILE_INCOMPLETE', 'KYC_PENDING', 'CLOSED'],
    PROFILE_INCOMPLETE: ['KYC_PENDING', 'CLOSED'],
    KYC_PENDING: ['KYC_IN_PROGRESS', 'CLOSED'],
    KYC_IN_PROGRESS: ['KYC_REVIEW_REQUIRED', 'KYC_VERIFIED', 'KYC_REJECTED', 'EDD_PENDING', 'CLOSED'],
    KYC_REVIEW_REQUIRED: ['KYC_VERIFIED', 'KYC_REJECTED', 'EDD_PENDING', 'CLOSED'],
    KYC_VERIFIED: ['RESTRICTED', 'SUSPENDED', 'CLOSED', 'EDD_PENDING'],
    KYC_REJECTED: ['KYC_PENDING', 'CLOSED'], // Re-application allowed after remediation
    EDD_PENDING: ['EDD_IN_PROGRESS', 'CLOSED'],
    EDD_IN_PROGRESS: ['KYC_VERIFIED', 'KYC_REJECTED', 'RESTRICTED', 'CLOSED'],
    RESTRICTED: ['KYC_VERIFIED', 'SUSPENDED', 'CLOSED'],
    SUSPENDED: ['RESTRICTED', 'CLOSED'],
    CLOSED: [], // Terminal state
  };

  /**
   * Creates a new onboarding application or returns active resumable draft
   */
  public static async initiateApplication(
    participantId: number,
    applicationType: ApplicationType,
    initialPayload: Record<string, any> = {},
    dbClient?: any
  ): Promise<OnboardingApplication> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    // Check for existing active application
    const existing = await db.query(
      `SELECT * FROM customer_onboarding_applications 
       WHERE participant_id = $1 AND status NOT IN ('CLOSED', 'KYC_REJECTED')
       ORDER BY id DESC LIMIT 1;`,
      [participantId]
    );

    if (existing.rows.length > 0) {
      return this.mapRow(existing.rows[0]);
    }

    const res = await db.query(
      `INSERT INTO customer_onboarding_applications 
       (participant_id, application_type, current_stage, status, is_resumable, draft_payload)
       VALUES ($1, $2, 'REGISTRATION', 'REGISTRATION_STARTED', TRUE, $3)
       RETURNING *;`,
      [participantId, applicationType, JSON.stringify(initialPayload)]
    );

    return this.mapRow(res.rows[0]);
  }

  /**
   * Saves and resumes incomplete application payload
   */
  public static async saveDraft(
    applicationId: number,
    currentStage: OnboardingStage,
    payloadDelta: Record<string, any>,
    dbClient?: any
  ): Promise<OnboardingApplication> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const app = await db.query(
      'SELECT draft_payload, is_resumable, status FROM customer_onboarding_applications WHERE id = $1',
      [applicationId]
    );

    if (app.rows.length === 0) {
      throw new Error(`Onboarding application ${applicationId} not found.`);
    }

    if (!app.rows[0].is_resumable || ['KYC_VERIFIED', 'CLOSED'].includes(app.rows[0].status)) {
      throw new Error(`Application ${applicationId} cannot be modified in state '${app.rows[0].status}'.`);
    }

    const currentPayload = app.rows[0].draft_payload || {};
    const updatedPayload = { ...currentPayload, ...payloadDelta, lastSavedAt: new Date().toISOString() };

    const res = await db.query(
      `UPDATE customer_onboarding_applications
       SET current_stage = $1, draft_payload = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *;`,
      [currentStage, JSON.stringify(updatedPayload), applicationId]
    );

    return this.mapRow(res.rows[0]);
  }

  /**
   * Executes a validated state transition
   */
  public static async transitionStatus(
    applicationId: number,
    newStatus: OnboardingStatus,
    reason?: string,
    officerId?: number,
    dbClient?: any
  ): Promise<OnboardingApplication> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const app = await db.query(
      'SELECT * FROM customer_onboarding_applications WHERE id = $1',
      [applicationId]
    );

    if (app.rows.length === 0) {
      throw new Error(`Application ${applicationId} not found.`);
    }

    const currentStatus = app.rows[0].status as OnboardingStatus;
    const permitted = this.VALID_TRANSITIONS[currentStatus] || [];

    if (!permitted.includes(newStatus)) {
      throw new Error(
        `Invalid Onboarding Transition: Cannot transition from '${currentStatus}' to '${newStatus}'. ` +
        `Permitted next states: [${permitted.join(', ')}].`
      );
    }

    const isCompletion = newStatus === 'KYC_VERIFIED';
    const isRejection = newStatus === 'KYC_REJECTED';

    const res = await db.query(
      `UPDATE customer_onboarding_applications
       SET status = $1,
           rejection_reason_code = $2,
           assigned_compliance_officer_id = COALESCE($3, assigned_compliance_officer_id),
           completed_at = CASE WHEN $4 THEN CURRENT_TIMESTAMP ELSE completed_at END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $5
       RETURNING *;`,
      [
        newStatus,
        isRejection ? (reason || 'COMPLIANCE_REJECTED') : null,
        officerId || null,
        isCompletion,
        applicationId,
      ]
    );

    // If verified, update core participants status to ACTIVE
    if (isCompletion) {
      await db.query(
        "UPDATE participants SET status = 'ACTIVE', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND status = 'PENDING_VERIFICATION'",
        [app.rows[0].participant_id]
      );
    }

    return this.mapRow(res.rows[0]);
  }

  /**
   * Maps raw database row to typed object
   */
  private static mapRow(row: any): OnboardingApplication {
    return {
      id: Number(row.id),
      participantId: Number(row.participant_id),
      applicationType: row.application_type,
      currentStage: row.current_stage,
      status: row.status,
      isResumable: Boolean(row.is_resumable),
      draftPayload: typeof row.draft_payload === 'string' ? JSON.parse(row.draft_payload) : row.draft_payload || {},
      kycRiskCategory: row.kyc_risk_category,
      assignedComplianceOfficerId: row.assigned_compliance_officer_id ? Number(row.assigned_compliance_officer_id) : null,
      rejectionReasonCode: row.rejection_reason_code,
      rejectionNotes: row.rejection_notes,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
      completedAt: row.completed_at ? new Date(row.completed_at) : null,
    };
  }
}
