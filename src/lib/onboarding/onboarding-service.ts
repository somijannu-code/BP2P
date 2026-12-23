// =============================================================================
// Bankscart Customer Onboarding State Machine & Progress Persistence Service
// Phase 17: Multi-Step Lifecycle, Server-Enforced State Transitions,
// Ownership Validation, Resume Capability & Model A Safeguards
// =============================================================================

import { getDb, DatabaseClient } from '@/db/client';
import { UserRole } from '@/lib/auth/rbac';
import { normalizeIndianMobile } from '@/lib/validation/indian-mobile';

export type OnboardingState =
  | 'ACCOUNT_CREATED'
  | 'EMAIL_VERIFICATION_PENDING'
  | 'EMAIL_VERIFIED'
  | 'ROLE_SELECTED'
  | 'PROFILE_INCOMPLETE'
  | 'PROFILE_COMPLETED'
  | 'KYC_PENDING'
  | 'KYC_IN_PROGRESS'
  | 'KYC_VERIFIED'
  | 'BANK_VERIFICATION_PENDING'
  | 'BANK_VERIFIED'
  | 'REVIEW_PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED';

export type OnboardingStep =
  | 'ROLE_SELECTION'
  | 'ACCOUNT_REGISTRATION'
  | 'EMAIL_VERIFICATION'
  | 'BASIC_PROFILE'
  | 'PROGRESS_SUMMARY';

export interface OnboardingProgressRecord {
  id: number;
  authUserId: number;
  participantId: number | null;
  selectedRole: 'BORROWER' | 'LENDER';
  currentStep: OnboardingStep | string;
  state: OnboardingState;
  stepData: Record<string, any>;
  completedSteps: string[];
  lastActiveAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface BasicProfileInput {
  fullName: string;
  mobileNumber: string;
  preferredCommunication?: 'EMAIL' | 'SMS' | 'WHATSAPP';
  riskAcknowledged?: boolean;
}

// Server-enforced valid forward state transitions
const ALLOWED_STATE_TRANSITIONS: Record<OnboardingState, OnboardingState[]> = {
  ACCOUNT_CREATED: ['EMAIL_VERIFICATION_PENDING', 'ROLE_SELECTED'],
  EMAIL_VERIFICATION_PENDING: ['EMAIL_VERIFIED', 'ACCOUNT_CREATED'],
  EMAIL_VERIFIED: ['ROLE_SELECTED', 'PROFILE_INCOMPLETE', 'PROFILE_COMPLETED'],
  ROLE_SELECTED: ['PROFILE_INCOMPLETE', 'PROFILE_COMPLETED'],
  PROFILE_INCOMPLETE: ['PROFILE_COMPLETED', 'ROLE_SELECTED'],
  PROFILE_COMPLETED: ['KYC_PENDING'],
  KYC_PENDING: ['KYC_IN_PROGRESS'],
  KYC_IN_PROGRESS: ['KYC_VERIFIED', 'REJECTED'],
  KYC_VERIFIED: ['BANK_VERIFICATION_PENDING'],
  BANK_VERIFICATION_PENDING: ['BANK_VERIFIED'],
  BANK_VERIFIED: ['REVIEW_PENDING'],
  REVIEW_PENDING: ['APPROVED', 'REJECTED'],
  APPROVED: ['SUSPENDED'],
  REJECTED: [],
  SUSPENDED: ['APPROVED'],
};

// Client-restricted terminal & privileged states that CANNOT be self-asserted
const RESTRICTED_CLIENT_STATES: ReadonlySet<OnboardingState> = new Set([
  'KYC_VERIFIED',
  'BANK_VERIFIED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
]);

export class OnboardingService {
  /**
   * Initializes or updates onboarding progress for an authenticated user.
   */
  public static async initializeProgress(
    authUserId: number,
    role: 'BORROWER' | 'LENDER',
    initialStep: OnboardingStep = 'EMAIL_VERIFICATION',
    clientDb?: DatabaseClient
  ): Promise<OnboardingProgressRecord> {
    const db = clientDb || (await getDb());

    const res = await db.query<any>(
      `INSERT INTO onboarding_progress
        (auth_user_id, selected_role, current_step, state, step_data, completed_steps)
       VALUES ($1, $2, $3, 'EMAIL_VERIFICATION_PENDING', '{}'::jsonb, '["ROLE_SELECTION", "ACCOUNT_REGISTRATION"]'::jsonb)
       ON CONFLICT (auth_user_id) DO UPDATE
       SET selected_role = EXCLUDED.selected_role,
           current_step = EXCLUDED.current_step,
           last_active_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       RETURNING *;`,
      [authUserId, role, initialStep]
    );

    return this.mapRowToRecord(res.rows[0]);
  }

  /**
   * Retrieves saved onboarding progress for an authenticated user.
   */
  public static async getProgress(
    authUserId: number,
    clientDb?: DatabaseClient
  ): Promise<OnboardingProgressRecord | null> {
    const db = clientDb || (await getDb());

    const res = await db.query<any>(
      `SELECT op.*, au.email_verified, au.email, au.participant_id AS auth_participant_id
       FROM onboarding_progress op
       JOIN auth_users au ON au.id = op.auth_user_id
       WHERE op.auth_user_id = $1
       LIMIT 1;`,
      [authUserId]
    );

    if (res.rows.length === 0) {
      return null;
    }

    const row = res.rows[0];
    const record = this.mapRowToRecord(row);

    // Auto-synchronize email_verified flag if updated by email verification service
    if (row.email_verified && record.state === 'EMAIL_VERIFICATION_PENDING') {
      record.state = 'EMAIL_VERIFIED';
      record.currentStep = 'BASIC_PROFILE';
      if (!record.completedSteps.includes('EMAIL_VERIFICATION')) {
        record.completedSteps.push('EMAIL_VERIFICATION');
      }
      await db.query(
        `UPDATE onboarding_progress
         SET state = 'EMAIL_VERIFIED',
             current_step = 'BASIC_PROFILE',
             completed_steps = $1::jsonb,
             updated_at = CURRENT_TIMESTAMP
         WHERE auth_user_id = $2;`,
        [JSON.stringify(record.completedSteps), authUserId]
      );
    }

    return record;
  }

  /**
   * Alias for getProgress to ensure API compatibility across test runners and callers.
   */
  public static async getOnboardingProgress(
    authUserId: number,
    clientDb?: DatabaseClient
  ): Promise<OnboardingProgressRecord | null> {
    return this.getProgress(authUserId, clientDb);
  }

  /**
   * Persists step-level progress updates and validated form data for a user.
   */
  public static async saveProgress(
    authUserId: number,
    update: {
      currentStep?: OnboardingStep | string;
      targetState?: OnboardingState;
      stepData?: Record<string, any>;
      completedStep?: string;
    },
    clientDb?: DatabaseClient
  ): Promise<OnboardingProgressRecord> {
    const db = clientDb || (await getDb());

    const current = await this.getProgress(authUserId, db);
    if (!current) {
      throw new Error('ONBOARDING_NOT_FOUND: No active onboarding session found for user.');
    }

    // Enforce transition rules if targetState is provided
    let nextState = current.state;
    if (update.targetState && update.targetState !== current.state) {
      if (RESTRICTED_CLIENT_STATES.has(update.targetState)) {
        throw new Error(
          `FORBIDDEN_TRANSITION: State '${update.targetState}' cannot be set directly by client.`
        );
      }
      const allowed = ALLOWED_STATE_TRANSITIONS[current.state] || [];
      if (!allowed.includes(update.targetState)) {
        throw new Error(
          `INVALID_STATE_TRANSITION: Cannot transition from '${current.state}' to '${update.targetState}'.`
        );
      }
      nextState = update.targetState;
    }

    const mergedData = { ...current.stepData, ...(update.stepData || {}) };
    const completedSet = new Set(current.completedSteps);
    if (update.completedStep) {
      completedSet.add(update.completedStep);
    }

    const nextStep = update.currentStep || current.currentStep;
    const completedArr = Array.from(completedSet);

    const res = await db.query<any>(
      `UPDATE onboarding_progress
       SET state = $1,
           current_step = $2,
           step_data = $3::jsonb,
           completed_steps = $4::jsonb,
           last_active_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE auth_user_id = $5
       RETURNING *;`,
      [nextState, nextStep, JSON.stringify(mergedData), JSON.stringify(completedArr), authUserId]
    );

    return this.mapRowToRecord(res.rows[0]);
  }

  /**
   * Saves foundational profile information (name, mobile, preferences)
   * and advances state to PROFILE_COMPLETED without requiring PAN/KYC.
   */
  public static async saveBasicProfile(
    authUserId: number,
    input: BasicProfileInput,
    clientDb?: DatabaseClient
  ): Promise<OnboardingProgressRecord> {
    const fullName = (input.fullName || '').trim();
    if (!fullName || fullName.length < 2) {
      throw new Error('VALIDATION_ERROR: Full legal name is required (minimum 2 characters).');
    }

    const mobile = normalizeIndianMobile(input.mobileNumber);
    if (!mobile) {
      throw new Error('VALIDATION_ERROR: A valid 10-digit Indian mobile number is required.');
    }

    const current = await this.getProgress(authUserId, clientDb);
    if (!current) {
      throw new Error('ONBOARDING_NOT_FOUND: Active onboarding record not found.');
    }

    // For lenders, affirmative risk acknowledgement must be provided
    if (current.selectedRole === 'LENDER' && !input.riskAcknowledged) {
      throw new Error(
        'RISK_ACKNOWLEDGEMENT_REQUIRED: Lenders must explicitly acknowledge that peer-to-peer lending carries capital risk under Model A.'
      );
    }

    const db = clientDb || (await getDb());
    let targetParticipantId = current.participantId;
    if (!targetParticipantId) {
      const userRes = await db.query<{ participant_id: string | null }>(
        `SELECT participant_id FROM auth_users WHERE id = $1;`,
        [authUserId]
      );
      if (userRes.rows[0]?.participant_id) {
        targetParticipantId = Number(userRes.rows[0].participant_id);
      }
    }
    if (targetParticipantId) {
      try {
        await db.query(
          `UPDATE participants
           SET mobile_number = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $2;`,
          [mobile, targetParticipantId]
        );
      } catch (err: any) {
        if (err?.code === '23505' || String(err?.message || '').includes('participants_mobile_number_key')) {
          throw new Error('VALIDATION_ERROR: This mobile number is already registered with another account.');
        }
        throw err;
      }
    }

    const basicProfile = {
      fullName,
      mobileNumber: mobile,
      preferredCommunication: input.preferredCommunication || 'EMAIL',
      riskAcknowledged: Boolean(input.riskAcknowledged),
      profileCompletedAt: new Date().toISOString(),
    };

    const stepData = {
      ...basicProfile,
      basicProfile,
    };

    return this.saveProgress(
      authUserId,
      {
        currentStep: 'PROGRESS_SUMMARY',
        targetState: 'PROFILE_COMPLETED',
        stepData,
        completedStep: 'BASIC_PROFILE',
      },
      clientDb
    );
  }

  private static mapRowToRecord(row: any): OnboardingProgressRecord {
    return {
      id: Number(row.id),
      authUserId: Number(row.auth_user_id),
      participantId: row.participant_id ? Number(row.participant_id) : null,
      selectedRole: row.selected_role,
      currentStep: row.current_step,
      state: row.state,
      stepData: typeof row.step_data === 'string' ? JSON.parse(row.step_data) : row.step_data || {},
      completedSteps:
        typeof row.completed_steps === 'string'
          ? JSON.parse(row.completed_steps)
          : row.completed_steps || [],
      lastActiveAt: new Date(row.last_active_at),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }
}
