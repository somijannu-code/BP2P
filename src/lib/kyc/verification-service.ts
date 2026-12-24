// =============================================================================
// Bankscart Customer Verification Case Management & Lifecycle Engine
// Phase 18: Provider-Independent KYC, PAN, Bank Account & CKYC Orchestration
// Invariants:
//   - Strict Customer Consent Verification before Initiation (DPDP Act §6)
//   - Invariant: Verification Result != Approval Decision (Server-Controlled)
//   - Segregation of Duties: Maker != Checker on Manual Compliance Reviews
//   - Zero Plaintext Sensitive Coordinate Logging (PAN, Aadhaar, Bank Accounts)
//   - Zero Ledger / Escrow Mutations during Penny-Drop Simulation
// =============================================================================

import { assertContactChangeAllowed } from '@/lib/compliance/account-blocks';
import { liveKycActive, participantEmailFor, PAN_UNAVAILABLE_MESSAGE, BANK_UNAVAILABLE_MESSAGE } from './providers/live-checks';
import crypto from 'crypto';
import { getDb, DatabaseClient } from '@/db/client';
import { SecurityCrypto } from '@/lib/security/crypto';
import { ConsentManagementService } from '@/lib/consent/manager';
import { OnboardingService } from '@/lib/onboarding/onboarding-service';
import { VerificationProviderRegistry } from './providers/provider-registry';
import {
  VerificationType,
  VerificationLifecycleStatus,
  ReviewStatus,
  PANProviderResult,
  BankProviderResult,
  CKYCProviderResult,
  DocumentProviderResult,
} from './providers/types';

export interface VerificationCaseRecord {
  id: string;
  authUserId: number;
  participantId: number | null;
  verificationType: VerificationType;
  providerName: string;
  providerReference: string;
  status: VerificationLifecycleStatus;
  inputIdentifierMasked: string;
  blindIndex?: string;
  matchScore?: number;
  retryCount: number;
  maxRetries: number;
  consentRecordId?: string;
  reviewStatus: ReviewStatus;
  reviewerUserId?: number;
  reviewerDecision?: string;
  reviewerNotes?: string;
  normalizedResult: Record<string, any>;
  errorCode?: string;
  errorMessage?: string;
  isSimulated: boolean;
  createdAt: Date;
  updatedAt: Date;
  completedAt?: Date;
}

export interface VerificationOverview {
  overallStatus: 'NOT_STARTED' | 'IN_PROGRESS' | 'VERIFIED' | 'MANUAL_REVIEW' | 'FAILED';
  onboardingState: string;
  selectedRole: 'BORROWER' | 'LENDER';
  cases: VerificationCaseRecord[];
  consents: Record<string, boolean>;
  nextStep: string;
  disclaimer: string;
}

export class VerificationService {
  /**
   * Retrieves verification overview and case statuses for an authenticated user.
   */
  public static async getVerificationOverview(
    authUserId: number,
    clientDb?: DatabaseClient
  ): Promise<VerificationOverview> {
    const db = clientDb || (await getDb());

    // 1. Fetch onboarding progress
    const progress = await OnboardingService.getProgress(authUserId, db);
    const participantId = progress?.participantId || null;
    const selectedRole = progress?.selectedRole || 'BORROWER';

    // 2. Fetch existing verification cases
    const casesRes = await db.query<any>(
      `SELECT * FROM verification_cases 
       WHERE auth_user_id = $1 
       ORDER BY created_at ASC;`,
      [authUserId]
    );

    const cases: VerificationCaseRecord[] = casesRes.rows.map(this.mapRowToCase);

    // 3. Fetch active consents
    const consents: Record<string, boolean> = {
      PAN_VERIFICATION: false,
      BANK_VERIFICATION: false,
      CKYC_PROCESSING: false,
      KYC_PROCESSING: false,
    };

    if (participantId) {
      for (const purpose of Object.keys(consents)) {
        consents[purpose] = await ConsentManagementService.isConsentActive(participantId, purpose, db);
      }
    }

    // 4. Derive overall verification status
    let overallStatus: VerificationOverview['overallStatus'] = 'NOT_STARTED';
    if (cases.length > 0) {
      const hasFailed = cases.some((c) => c.status === 'FAILED' || c.status === 'REJECTED');
      const hasReview = cases.some((c) => c.status === 'MANUAL_REVIEW');
      const allVerified = cases.length >= 2 && cases.every((c) => c.status === 'VERIFIED');

      if (allVerified) {
        overallStatus = 'VERIFIED';
      } else if (hasReview) {
        overallStatus = 'MANUAL_REVIEW';
      } else if (hasFailed) {
        overallStatus = 'FAILED';
      } else {
        overallStatus = 'IN_PROGRESS';
      }
    }

    // Determine next recommended step
    let nextStep = 'CONSENT';
    const panCase = cases.find((c) => c.verificationType === 'PAN');
    const bankCase = cases.find((c) => c.verificationType === 'BANK_ACCOUNT');

    if (!panCase || panCase.status !== 'VERIFIED') {
      nextStep = 'PAN_VERIFICATION';
    } else if (!bankCase || bankCase.status !== 'VERIFIED') {
      nextStep = 'BANK_VERIFICATION';
    } else {
      nextStep = 'SUMMARY';
    }

    return {
      overallStatus,
      onboardingState: progress?.state || 'PROFILE_COMPLETED',
      selectedRole,
      cases,
      consents,
      nextStep,
      disclaimer: 'SANDBOX / SIMULATED VERIFICATION — NOT A REAL VERIFICATION',
    };
  }

  /**
   * Records affirmative consent for a verification purpose.
   */
  public static async recordConsent(params: {
    authUserId: number;
    participantId: number;
    purposeCode: string;
    consentText: string;
    ipAddress?: string;
    userAgent?: string;
    clientDb?: DatabaseClient;
  }): Promise<{ success: boolean; consentRecordId: string }> {
    SecurityCrypto.assertNoRawAadhaar(params);
    const db = params.clientDb || (await getDb());

    const consentRecord = await ConsentManagementService.grantConsent(
      {
        participantId: params.participantId,
        authenticatedUserId: params.participantId,
        purposeCode: params.purposeCode,
        consentText: params.consentText,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        isAffirmativeOptIn: true,
      },
      db
    );

    return { success: true, consentRecordId: consentRecord.id };
  }

  /**
   * Executes PAN verification workflow.
   * Strictly verifies explicit consent, masks sensitive coordinates, and normalizes result.
   */
  public static async initiatePANVerification(params: {
    authUserId: number;
    participantId?: number;
    pan: string;
    declaredName: string;
    dateOfBirth?: string;
    ipAddress?: string;
    clientDb?: DatabaseClient;
  }): Promise<VerificationCaseRecord> {
    SecurityCrypto.assertNoRawAadhaar(params);
    const db = params.clientDb || (await getDb());
    const authUserId = params.authUserId;
    const participantId = params.participantId || null;

    // 1. Verify consent was explicitly granted
    if (participantId) {
      const hasConsent = await ConsentManagementService.isConsentActive(participantId, 'PAN_VERIFICATION', db);
      if (!hasConsent) {
        throw new Error('CONSENT_REQUIRED: Active PAN_VERIFICATION consent is required before initiating PAN verification.');
      }
    }

    // 2. Fetch existing case to check retry limits and prevent downgrade of VERIFIED status
    const existingCase = await this.getCase(authUserId, 'PAN', db);
    if (existingCase) {
      if (existingCase.status === 'VERIFIED') {
        return existingCase; // Idempotent return if already verified
      }
      if (existingCase.retryCount >= existingCase.maxRetries) {
        throw new Error('MAX_RETRIES_EXCEEDED: Maximum PAN verification retry attempts reached (3/3).');
      }
    }

    const currentRetryCount = existingCase ? existingCase.retryCount + 1 : 0;
    const panClean = params.pan.trim().toUpperCase();
    const maskedPan = SecurityCrypto.maskPan(panClean);
    const blindIndex = SecurityCrypto.generateBlindIndex(panClean);
    const encryptedData = SecurityCrypto.encrypt(panClean);

    // 3. Dispatch to Provider Abstraction (Phase 70: live Deepvue PAN Basic when the pilot applies)
    const live = liveKycActive(await participantEmailFor(db, { authUserId }));
    const provider = VerificationProviderRegistry.getPANProvider({ live, participantId, db });
    const result: PANProviderResult = await provider.verifyPAN({
      pan: panClean,
      declaredName: params.declaredName,
      dateOfBirth: params.dateOfBirth,
      authUserId,
    });

    // 4. Map provider status to lifecycle status
    let lifecycleStatus: VerificationLifecycleStatus = 'PROCESSING';
    let reviewStatus: ReviewStatus = 'NOT_REQUIRED';

    if (result.status === 'SUCCESS') {
      lifecycleStatus = 'VERIFIED';
    } else if (result.status === 'MANUAL_REVIEW') {
      lifecycleStatus = 'MANUAL_REVIEW';
      reviewStatus = 'REVIEW_PENDING';
    } else {
      lifecycleStatus = 'FAILED';
    }

    // 5. Upsert verification_cases record (Protecting VERIFIED state against downgrade)
    const upsertRes = await db.query<any>(
      `INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name,
        provider_reference, status, input_identifier_masked, blind_index,
        encrypted_data, match_score, retry_count, review_status,
        normalized_result, error_code, is_simulated, updated_at,
        completed_at
      ) VALUES ($1, $2, 'PAN', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $15, CURRENT_TIMESTAMP, $14)
      ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET
        provider_name = EXCLUDED.provider_name,
        provider_reference = EXCLUDED.provider_reference,
        status = CASE WHEN verification_cases.status = 'VERIFIED' THEN 'VERIFIED' ELSE EXCLUDED.status END,
        input_identifier_masked = EXCLUDED.input_identifier_masked,
        blind_index = EXCLUDED.blind_index,
        encrypted_data = EXCLUDED.encrypted_data,
        match_score = EXCLUDED.match_score,
        retry_count = EXCLUDED.retry_count,
        review_status = CASE WHEN verification_cases.status = 'VERIFIED' THEN verification_cases.review_status ELSE EXCLUDED.review_status END,
        normalized_result = EXCLUDED.normalized_result,
        error_code = EXCLUDED.error_code,
        is_simulated = CASE WHEN verification_cases.status = 'VERIFIED' THEN verification_cases.is_simulated ELSE EXCLUDED.is_simulated END,
        updated_at = CURRENT_TIMESTAMP,
        completed_at = CASE WHEN verification_cases.status = 'VERIFIED' THEN verification_cases.completed_at ELSE EXCLUDED.completed_at END
      RETURNING *;`,
      [
        authUserId,
        participantId,
        result.providerName,
        result.providerReferenceId,
        lifecycleStatus,
        maskedPan,
        blindIndex,
        JSON.stringify(encryptedData),
        result.nameMatchScore,
        // A live provider outage doesn't use up one of the customer's attempts.
        result.status === 'UNAVAILABLE' && result.isSimulated === false ? (existingCase?.retryCount ?? 0) : currentRetryCount,
        reviewStatus,
        JSON.stringify(result),
        lifecycleStatus === 'FAILED' ? result.status : null,
        lifecycleStatus === 'VERIFIED' ? new Date() : null,
        result.isSimulated !== false,
      ]
    );

    const savedCase = this.mapRowToCase(upsertRes.rows[0]);
    if (result.status === 'UNAVAILABLE' && result.isSimulated === false) {
      throw new Error(PAN_UNAVAILABLE_MESSAGE);
    }

    // 6. Update onboarding state machine progress if verified
    // CRITICAL INVARIANT: Verification != Approval. State advances to KYC_VERIFIED, NOT APPROVED.
    if (lifecycleStatus === 'VERIFIED') {
      await this.syncOnboardingState(authUserId, db);
    }

    return savedCase;
  }

  /**
   * Executes Bank Account Penny-Drop verification workflow.
   * Strictly verifies explicit consent, masks account numbers, and ensures ZERO money moved.
   */
  public static async initiateBankVerification(params: {
    authUserId: number;
    participantId?: number;
    accountNumber: string;
    ifscCode: string;
    declaredName: string;
    ipAddress?: string;
    clientDb?: DatabaseClient;
  }): Promise<VerificationCaseRecord> {
    SecurityCrypto.assertNoRawAadhaar(params);
    const db = params.clientDb || (await getDb());
    const authUserId = params.authUserId;
    const participantId = params.participantId || null;
    await assertContactChangeAllowed(db, { participantId, authUserId });

    // 1. Verify consent
    if (participantId) {
      const hasConsent = await ConsentManagementService.isConsentActive(participantId, 'BANK_VERIFICATION', db);
      if (!hasConsent) {
        throw new Error('CONSENT_REQUIRED: Active BANK_VERIFICATION consent is required before initiating bank verification.');
      }
    }

    // 2. Fetch existing case to check retry limits
    const existingCase = await this.getCase(authUserId, 'BANK_ACCOUNT', db);
    if (existingCase) {
      if (existingCase.status === 'VERIFIED') {
        return existingCase; // Idempotent return
      }
      if (existingCase.retryCount >= existingCase.maxRetries) {
        throw new Error('MAX_RETRIES_EXCEEDED: Maximum Bank verification retry attempts reached (3/3).');
      }
    }

    const currentRetryCount = existingCase ? existingCase.retryCount + 1 : 0;
    const accountClean = params.accountNumber.trim();
    const ifscClean = params.ifscCode.trim().toUpperCase();
    const maskedAccount = `XXXX-XXXX-${accountClean.slice(-4)}`;
    const blindIndex = SecurityCrypto.generateBlindIndex(accountClean);
    const encryptedData = SecurityCrypto.encrypt(accountClean);

    // 3. Dispatch to Provider Abstraction (Phase 70: live Deepvue penny drop when the pilot applies)
    const live = liveKycActive(await participantEmailFor(db, { authUserId }));
    const provider = VerificationProviderRegistry.getBankProvider({ live, participantId });
    const result: BankProviderResult = await provider.verifyBankAccount({
      accountNumber: accountClean,
      ifscCode: ifscClean,
      declaredName: params.declaredName,
      authUserId,
    });

    // 4. Map provider status to lifecycle status
    let lifecycleStatus: VerificationLifecycleStatus = 'PROCESSING';
    let reviewStatus: ReviewStatus = 'NOT_REQUIRED';

    if (result.status === 'SUCCESS') {
      lifecycleStatus = 'VERIFIED';
    } else if (result.status === 'MANUAL_REVIEW') {
      lifecycleStatus = 'MANUAL_REVIEW';
      reviewStatus = 'REVIEW_PENDING';
    } else {
      lifecycleStatus = 'FAILED';
    }

    // 5. Upsert verification_cases record (Protecting VERIFIED state against downgrade)
    const upsertRes = await db.query<any>(
      `INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name,
        provider_reference, status, input_identifier_masked, blind_index,
        encrypted_data, match_score, retry_count, review_status,
        normalized_result, error_code, is_simulated, updated_at,
        completed_at
      ) VALUES ($1, $2, 'BANK_ACCOUNT', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $15, CURRENT_TIMESTAMP, $14)
      ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET
        provider_name = EXCLUDED.provider_name,
        provider_reference = EXCLUDED.provider_reference,
        status = CASE WHEN verification_cases.status = 'VERIFIED' THEN 'VERIFIED' ELSE EXCLUDED.status END,
        input_identifier_masked = EXCLUDED.input_identifier_masked,
        blind_index = EXCLUDED.blind_index,
        encrypted_data = EXCLUDED.encrypted_data,
        match_score = EXCLUDED.match_score,
        retry_count = EXCLUDED.retry_count,
        review_status = CASE WHEN verification_cases.status = 'VERIFIED' THEN verification_cases.review_status ELSE EXCLUDED.review_status END,
        normalized_result = EXCLUDED.normalized_result,
        error_code = EXCLUDED.error_code,
        is_simulated = CASE WHEN verification_cases.status = 'VERIFIED' THEN verification_cases.is_simulated ELSE EXCLUDED.is_simulated END,
        updated_at = CURRENT_TIMESTAMP,
        completed_at = CASE WHEN verification_cases.status = 'VERIFIED' THEN verification_cases.completed_at ELSE EXCLUDED.completed_at END
      RETURNING *;`,
      [
        authUserId,
        participantId,
        result.providerName,
        result.providerReferenceId,
        lifecycleStatus,
        maskedAccount,
        blindIndex,
        JSON.stringify(encryptedData),
        result.nameMatchScore,
        // A live provider outage doesn't use up one of the customer's attempts.
        result.status === 'UNAVAILABLE' && result.isSimulated === false ? (existingCase?.retryCount ?? 0) : currentRetryCount,
        reviewStatus,
        JSON.stringify(result),
        lifecycleStatus === 'FAILED' ? result.status : null,
        lifecycleStatus === 'VERIFIED' ? new Date() : null,
        result.isSimulated !== false,
      ]
    );

    const savedCase = this.mapRowToCase(upsertRes.rows[0]);
    if (result.status === 'UNAVAILABLE' && result.isSimulated === false) {
      throw new Error(BANK_UNAVAILABLE_MESSAGE);
    }

    // 6. Update onboarding progress if verified
    // CRITICAL INVARIANT: Verification != Approval. State advances to BANK_VERIFIED, NOT APPROVED.
    if (lifecycleStatus === 'VERIFIED') {
      await this.syncOnboardingState(authUserId, db);
    }

    return savedCase;
  }

  /**
   * Executes CKYC search simulation.
   */
  public static async initiateCKYCSearch(params: {
    authUserId: number;
    participantId?: number;
    identifier: string;
    identifierType: 'PAN' | 'MOBILE';
    fullName: string;
    clientDb?: DatabaseClient;
  }): Promise<VerificationCaseRecord> {
    SecurityCrypto.assertNoRawAadhaar(params);
    const db = params.clientDb || (await getDb());
    const authUserId = params.authUserId;
    const participantId = params.participantId || null;

    if (participantId) {
      const hasConsent = await ConsentManagementService.isConsentActive(participantId, 'CKYC_PROCESSING', db);
      if (!hasConsent) {
        throw new Error('CONSENT_REQUIRED: Active CKYC_PROCESSING consent is required.');
      }
    }

    const provider = VerificationProviderRegistry.getCKYCProvider();
    const result: CKYCProviderResult = await provider.searchCKYC({
      identifier: params.identifier,
      identifierType: params.identifierType,
      fullName: params.fullName,
      authUserId,
    });

    const status: VerificationLifecycleStatus = result.recordFound ? 'VERIFIED' : 'FAILED';
    const maskedId = params.identifier.length === 10 ? SecurityCrypto.maskPan(params.identifier) : 'XXXX-XXXX';

    const upsertRes = await db.query<any>(
      `INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name,
        provider_reference, status, input_identifier_masked, retry_count,
        normalized_result, is_simulated, updated_at, completed_at
      ) VALUES ($1, $2, 'CKYC', $3, $4, $5, $6, 0, $7, TRUE, CURRENT_TIMESTAMP, $8)
      ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET
        provider_reference = EXCLUDED.provider_reference,
        status = CASE WHEN verification_cases.status = 'VERIFIED' THEN 'VERIFIED' ELSE EXCLUDED.status END,
        normalized_result = EXCLUDED.normalized_result,
        updated_at = CURRENT_TIMESTAMP,
        completed_at = CASE WHEN verification_cases.status = 'VERIFIED' THEN verification_cases.completed_at ELSE EXCLUDED.completed_at END
      RETURNING *;`,
      [
        authUserId,
        participantId,
        result.providerName,
        result.providerReferenceId,
        status,
        maskedId,
        JSON.stringify(result),
        status === 'VERIFIED' ? new Date() : null,
      ]
    );

    return this.mapRowToCase(upsertRes.rows[0]);
  }

  /**
   * Executes Document Verification simulation.
   */
  public static async initiateDocumentVerification(params: {
    authUserId: number;
    participantId?: number;
    documentType: string;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    fileHashSha256: string;
    storageVaultPath: string;
    clientDb?: DatabaseClient;
  }): Promise<VerificationCaseRecord> {
    SecurityCrypto.assertNoRawAadhaar(params);
    const db = params.clientDb || (await getDb());
    const authUserId = params.authUserId;
    const participantId = params.participantId || null;

    if (participantId) {
      const hasConsent = await ConsentManagementService.isConsentActive(participantId, 'KYC_PROCESSING', db);
      if (!hasConsent) {
        throw new Error('CONSENT_REQUIRED: Active KYC_PROCESSING consent is required.');
      }
    }

    const provider = VerificationProviderRegistry.getDocumentProvider();
    const result: DocumentProviderResult = await provider.verifyDocument({
      documentType: params.documentType,
      fileName: params.fileName,
      mimeType: params.mimeType,
      fileSizeBytes: params.fileSizeBytes,
      fileHashSha256: params.fileHashSha256,
      storageVaultPath: params.storageVaultPath,
      authUserId,
    });

    const status: VerificationLifecycleStatus = result.status === 'SUCCESS' ? 'VERIFIED' : 'FAILED';

    const upsertRes = await db.query<any>(
      `INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name,
        provider_reference, status, input_identifier_masked, retry_count,
        normalized_result, is_simulated, updated_at, completed_at
      ) VALUES ($1, $2, 'DOCUMENT', $3, $4, $5, $6, 0, $7, TRUE, CURRENT_TIMESTAMP, $8)
      ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET
        provider_reference = EXCLUDED.provider_reference,
        status = EXCLUDED.status,
        normalized_result = EXCLUDED.normalized_result,
        updated_at = CURRENT_TIMESTAMP,
        completed_at = EXCLUDED.completed_at
      RETURNING *;`,
      [
        authUserId,
        participantId,
        result.providerName,
        result.providerReferenceId,
        status,
        params.fileName,
        JSON.stringify(result),
        status === 'VERIFIED' ? new Date() : null,
      ]
    );

    return this.mapRowToCase(upsertRes.rows[0]);
  }

  /**
   * Safely retries a failed or expired verification case.
   * Hardened: Strictly rejects retrying VERIFIED cases, cases under MANUAL_REVIEW, or exceeding MAX_RETRIES.
   * Concurrency-safe atomic conditional query prevents retry race conditions.
   */
  public static async retryVerification(params: {
    authUserId: number;
    caseId: string;
    clientDb?: DatabaseClient;
  }): Promise<VerificationCaseRecord> {
    SecurityCrypto.assertNoRawAadhaar(params);
    const db = params.clientDb || (await getDb());

    // 1. Fetch case and verify tenant ownership (anti-IDOR)
    const caseRes = await db.query<any>(
      'SELECT * FROM verification_cases WHERE id = $1',
      [params.caseId]
    );

    if (caseRes.rows.length === 0) {
      throw new Error('NOT_FOUND: Verification case not found.');
    }

    const row = caseRes.rows[0];
    if (Number(row.auth_user_id) !== params.authUserId) {
      throw new Error('FORBIDDEN_IDOR: Cannot retry verification case belonging to another user.');
    }

    if (row.status === 'VERIFIED') {
      throw new Error('CANNOT_RETRY: Cannot retry an already verified case.');
    }

    if (row.status === 'MANUAL_REVIEW') {
      throw new Error('CANNOT_RETRY: Cannot retry a case currently undergoing compliance manual review.');
    }

    if (row.status !== 'FAILED' && row.status !== 'EXPIRED') {
      throw new Error(`CANNOT_RETRY: Only cases in FAILED or EXPIRED status can be retried. Current status is ${row.status}.`);
    }

    if (row.retry_count >= row.max_retries) {
      throw new Error('MAX_RETRIES_EXCEEDED: Maximum retry attempts reached for this case.');
    }

    // 2. Concurrency-safe atomic increment of retry count and reset to INITIATED
    const updatedRes = await db.query<any>(
      `UPDATE verification_cases
       SET status = 'INITIATED',
           retry_count = retry_count + 1,
           review_status = 'NOT_REQUIRED',
           error_code = NULL,
           error_message = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND retry_count < max_retries AND status IN ('FAILED', 'EXPIRED')
       RETURNING *;`,
      [params.caseId]
    );

    if (updatedRes.rows.length === 0) {
      // Check if race condition caused max retries or status change
      const refreshed = await db.query<any>('SELECT retry_count, max_retries, status FROM verification_cases WHERE id = $1', [params.caseId]);
      if (refreshed.rows.length > 0 && refreshed.rows[0].retry_count >= refreshed.rows[0].max_retries) {
        throw new Error('MAX_RETRIES_EXCEEDED: Maximum retry attempts reached for this case.');
      }
      throw new Error('CANNOT_RETRY: Case state changed concurrently and cannot be retried.');
    }

    return this.mapRowToCase(updatedRes.rows[0]);
  }

  /**
   * Manual Review Foundation: Maker Recommendation
   * Fulfills Maker-Checker segregation of duties.
   * Hardened: Strictly enforces case is in MANUAL_REVIEW status and not already decided.
   */
  public static async submitMakerReview(params: {
    caseId: string;
    makerUserId: number;
    recommendation: 'APPROVE' | 'REJECT' | 'ESCALATE';
    notes: string;
    clientDb?: DatabaseClient;
  }): Promise<{ success: boolean; case: VerificationCaseRecord }> {
    SecurityCrypto.assertNoRawAadhaar(params);
    const db = params.clientDb || (await getDb());

    const caseRes = await db.query<any>(
      'SELECT * FROM verification_cases WHERE id = $1',
      [params.caseId]
    );

    if (caseRes.rows.length === 0) {
      throw new Error('NOT_FOUND: Verification case not found.');
    }

    const currentCase = caseRes.rows[0];

    // Status validation: Case must be in MANUAL_REVIEW
    if (currentCase.status !== 'MANUAL_REVIEW') {
      throw new Error(`INVALID_STATE: Only cases in MANUAL_REVIEW status can receive maker recommendations. Current status is ${currentCase.status}.`);
    }

    // Review status validation: Prevent overwriting an already submitted recommendation or decision
    if (currentCase.review_status !== 'REVIEW_PENDING' && currentCase.review_status !== 'NOT_REQUIRED') {
      throw new Error(`INVALID_STATE: Maker recommendation has already been submitted or case is already decided. Current review status is ${currentCase.review_status}.`);
    }

    // Anti-Self-Review: Maker cannot review their own verification case
    if (Number(currentCase.auth_user_id) === params.makerUserId) {
      throw new Error('SEGREGATION_OF_DUTIES_VIOLATION: Reviewers cannot perform verification review on their own account.');
    }

    const previousStatus = currentCase.review_status;
    const newReviewStatus: ReviewStatus = 'REVIEW_IN_PROGRESS';

    // Record review event
    await db.query(
      `INSERT INTO verification_review_events (
        case_id, action_type, actor_user_id, actor_role,
        previous_status, new_status, reason, action_payload
      ) VALUES ($1, 'MAKER_RECOMMENDED', $2, 'OPERATIONS', $3, $4, $5, $6);`,
      [
        params.caseId,
        params.makerUserId,
        previousStatus,
        newReviewStatus,
        params.notes,
        JSON.stringify({ recommendation: params.recommendation }),
      ]
    );

    // Atomic conditional update ensuring no race conditions
    const updateRes = await db.query<any>(
      `UPDATE verification_cases
       SET review_status = $1,
           reviewer_user_id = $2,
           reviewer_decision = $3,
           reviewer_notes = $4,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $5 AND status = 'MANUAL_REVIEW' AND (review_status = 'REVIEW_PENDING' OR review_status = 'NOT_REQUIRED')
       RETURNING *;`,
      [
        newReviewStatus,
        params.makerUserId,
        `MAKER_${params.recommendation}`,
        params.notes,
        params.caseId,
      ]
    );

    if (updateRes.rows.length === 0) {
      throw new Error('CONCURRENT_MODIFICATION: Maker recommendation was already recorded concurrently or case status changed.');
    }

    return { success: true, case: this.mapRowToCase(updateRes.rows[0]) };
  }

  /**
   * Manual Review Foundation: Checker Decision
   * Enforces Checker != Maker segregation of duties.
   * Hardened: Strictly enforces case is in MANUAL_REVIEW status, requires prior Maker review, and prevents overwriting final decisions.
   */
  public static async submitCheckerDecision(params: {
    caseId: string;
    checkerUserId: number;
    decision: 'APPROVED' | 'REJECTED';
    notes: string;
    clientDb?: DatabaseClient;
  }): Promise<{ success: boolean; case: VerificationCaseRecord }> {
    SecurityCrypto.assertNoRawAadhaar(params);
    const db = params.clientDb || (await getDb());

    const caseRes = await db.query<any>(
      'SELECT * FROM verification_cases WHERE id = $1',
      [params.caseId]
    );

    if (caseRes.rows.length === 0) {
      throw new Error('NOT_FOUND: Verification case not found.');
    }

    const currentCase = caseRes.rows[0];

    // Decision Overwrite Protection: Never allow overwriting an already finalized decision
    if (
      currentCase.status === 'VERIFIED' ||
      currentCase.status === 'REJECTED' ||
      currentCase.review_status === 'VERIFIED_BY_REVIEW' ||
      currentCase.review_status === 'REJECTED_BY_REVIEW'
    ) {
      throw new Error('ALREADY_DECIDED: Verification case has already received a final decision and cannot be overwritten.');
    }

    // Status validation: Case must be in MANUAL_REVIEW
    if (currentCase.status !== 'MANUAL_REVIEW') {
      throw new Error(`INVALID_STATE: Only cases in MANUAL_REVIEW status can receive checker decisions. Current status is ${currentCase.status}.`);
    }

    // Strict Maker-Checker Dual Control: Prior Maker recommendation required
    if (currentCase.review_status !== 'REVIEW_IN_PROGRESS') {
      throw new Error(
        `MAKER_RECOMMENDATION_REQUIRED: A Maker recommendation must be recorded before Checker decision can be made. Current review status is '${currentCase.review_status}'.`
      );
    }

    // Segregation of Duties: Checker cannot be the same user as Maker
    if (currentCase.reviewer_user_id && Number(currentCase.reviewer_user_id) === params.checkerUserId) {
      throw new Error('MAKER_CHECKER_COLLISION: Checker cannot be the same user as the Maker who submitted the recommendation.');
    }

    // Anti-Self-Review: Checker cannot review their own account
    if (Number(currentCase.auth_user_id) === params.checkerUserId) {
      throw new Error('SEGREGATION_OF_DUTIES_VIOLATION: Reviewers cannot perform checker decisions on their own account.');
    }

    const previousStatus = currentCase.status;
    const newStatus: VerificationLifecycleStatus = params.decision === 'APPROVED' ? 'VERIFIED' : 'REJECTED';
    const newReviewStatus: ReviewStatus = params.decision === 'APPROVED' ? 'VERIFIED_BY_REVIEW' : 'REJECTED_BY_REVIEW';

    // Record review event
    await db.query(
      `INSERT INTO verification_review_events (
        case_id, action_type, actor_user_id, actor_role,
        previous_status, new_status, reason, action_payload
      ) VALUES ($1, $2, $3, 'COMPLIANCE', $4, $5, $6, $7);`,
      [
        params.caseId,
        params.decision === 'APPROVED' ? 'CHECKER_APPROVED' : 'CHECKER_REJECTED',
        params.checkerUserId,
        previousStatus,
        newStatus,
        params.notes,
        JSON.stringify({ decision: params.decision }),
      ]
    );

    // Concurrency-safe atomic conditional update
    const updateRes = await db.query<any>(
      `UPDATE verification_cases
       SET status = $1,
           review_status = $2,
           reviewer_user_id = $3,
           reviewer_decision = $4,
           reviewer_notes = $5,
           updated_at = CURRENT_TIMESTAMP,
           completed_at = CURRENT_TIMESTAMP
       WHERE id = $6 AND status = 'MANUAL_REVIEW' AND review_status = 'REVIEW_IN_PROGRESS'
       RETURNING *;`,
      [
        newStatus,
        newReviewStatus,
        params.checkerUserId,
        `CHECKER_${params.decision}`,
        params.notes,
        params.caseId,
      ]
    );

    if (updateRes.rows.length === 0) {
      throw new Error('CONCURRENT_MODIFICATION: Checker decision was already recorded concurrently or case status changed.');
    }

    const updatedCase = this.mapRowToCase(updateRes.rows[0]);

    if (newStatus === 'VERIFIED') {
      await this.syncOnboardingState(Number(currentCase.auth_user_id), db);
    }

    return { success: true, case: updatedCase };
  }

  // ---------------------------------------------------------------------------
  // Internal Helpers
  // ---------------------------------------------------------------------------

  private static async getCase(
    authUserId: number,
    verificationType: VerificationType,
    db: DatabaseClient
  ): Promise<VerificationCaseRecord | null> {
    const res = await db.query<any>(
      'SELECT * FROM verification_cases WHERE auth_user_id = $1 AND verification_type = $2;',
      [authUserId, verificationType]
    );
    if (res.rows.length === 0) return null;
    return this.mapRowToCase(res.rows[0]);
  }

  /**
   * Synchronizes onboarding progress state based on active verified cases.
   * Invariant: Never marks user 'APPROVED' (requires final credit underwriting & board approval).
   */
  private static async syncOnboardingState(authUserId: number, db: DatabaseClient): Promise<void> {
    const casesRes = await db.query<any>(
      'SELECT verification_type, status FROM verification_cases WHERE auth_user_id = $1;',
      [authUserId]
    );

    const panVerified = casesRes.rows.some((c: any) => c.verification_type === 'PAN' && c.status === 'VERIFIED');
    const bankVerified = casesRes.rows.some((c: any) => c.verification_type === 'BANK_ACCOUNT' && c.status === 'VERIFIED');

    if (panVerified && bankVerified) {
      await db.query(
        `UPDATE onboarding_progress
         SET state = 'BANK_VERIFIED',
             current_step = 'VERIFICATION_COMPLETE',
             completed_steps = completed_steps || '["KYC_VERIFICATION", "BANK_VERIFICATION"]'::jsonb,
             last_active_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE auth_user_id = $1;`,
        [authUserId]
      );
    } else if (panVerified) {
      await db.query(
        `UPDATE onboarding_progress
         SET state = 'KYC_VERIFIED',
             current_step = 'BANK_VERIFICATION',
             completed_steps = completed_steps || '["KYC_VERIFICATION"]'::jsonb,
             last_active_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE auth_user_id = $1;`,
        [authUserId]
      );
    }
  }

  private static mapRowToCase(r: any): VerificationCaseRecord {
    return {
      id: r.id,
      authUserId: Number(r.auth_user_id),
      participantId: r.participant_id ? Number(r.participant_id) : null,
      verificationType: r.verification_type,
      providerName: r.provider_name,
      providerReference: r.provider_reference,
      status: r.status,
      inputIdentifierMasked: r.input_identifier_masked,
      blindIndex: r.blind_index,
      matchScore: r.match_score !== null ? Number(r.match_score) : undefined,
      retryCount: Number(r.retry_count || 0),
      maxRetries: Number(r.max_retries || 3),
      consentRecordId: r.consent_record_id,
      reviewStatus: r.review_status,
      reviewerUserId: r.reviewer_user_id ? Number(r.reviewer_user_id) : undefined,
      reviewerDecision: r.reviewer_decision,
      reviewerNotes: r.reviewer_notes,
      normalizedResult: typeof r.normalized_result === 'string' ? JSON.parse(r.normalized_result) : (r.normalized_result || {}),
      errorCode: r.error_code,
      errorMessage: r.error_message,
      isSimulated: Boolean(r.is_simulated),
      createdAt: new Date(r.created_at),
      updatedAt: new Date(r.updated_at),
      completedAt: r.completed_at ? new Date(r.completed_at) : undefined,
    };
  }
}
