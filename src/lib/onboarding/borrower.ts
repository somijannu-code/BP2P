// =============================================================================
// Individual Borrower Onboarding Workflow Service
// Orchestrates: Personal profile, PAN verification, Bank verification,
//               Mandatory consents, AML screening, and KYC state progression.
// Compliance: RBI NBFC-P2P Directions 2025 Paragraphs 27, 29 & RBI KYC Directions 2016
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';
import { OnboardingLifecycleManager } from './lifecycle';
import { submitTimePanCheck, submitTimeBankCheck, panFailureMessage, bankFailureMessage } from './submit-time-checks';
import { ConsentManagementService } from '../consent/manager';
import { AmlComplianceEngine } from '../compliance/screening';
import { IdentityVerificationService, VerifiedIdentitySummary } from '../kyc/identity/identity-verification-service';
import { finalizeKycDecision } from './kyc-finalization';
import { resolveSubmitIdentity, resolveIdentityFields, confirmWorkflowBank, defaultReportClient, finalizeWorkflowSubmit, workflowIdentityOutcome } from './workflow-submit';
import type { WorkflowReportClient } from './workflow-identity';

export interface BorrowerOnboardingInput {
  participantId: number;
  firstName: string;
  lastName: string;
  dateOfBirth: string; // YYYY-MM-DD (ignored when a verified identity record exists)
  gender: 'MALE' | 'FEMALE' | 'TRANSGENDER' | 'OTHER';
  occupationType: string;
  sourceOfFunds: string;
  annualIncomePaise: bigint;
  /** Not needed when identity was verified through the Deepvue identity workflow (Phase 82). */
  pan?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
  isPoliticallyExposed?: boolean;
  /** Phase 58: explicit consent to fetch the Aadhaar e-document via DigiLocker (Aadhaar is voluntary). */
  aadhaarConsent?: boolean;
  /** Phase 58: reference to the live selfie captured in-app for face match. */
  livePhotoCaptureRef?: string;
}

export class BorrowerOnboardingService {
  /**
   * Executes complete end-to-end individual borrower onboarding workflow
   */
  public static async completeBorrowerOnboarding(
    input: BorrowerOnboardingInput,
    dbClient?: any,
    opts: { workflowClient?: WorkflowReportClient | null } = {}
  ): Promise<{
    applicationId: number;
    status: string;
    panVerification: any;
    bankVerification: any;
    screeningResult: any;
    riskAssessment: any;
    identityVerification: {
      decision: 'AUTO_VERIFIED' | 'EXCEPTION';
      exceptionReasons: string[];
      reviewReasons: string[];
      complianceCaseId?: string;
      identity?: VerifiedIdentitySummary;
    };
  }> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    // Phase 82: identity verified through the Deepvue workflow is authoritative (blocks while running / failed).
    const submitIdentity = await resolveSubmitIdentity(db, input.participantId);
    const wf = submitIdentity.mode === 'WORKFLOW' ? submitIdentity.state : null;
    const who = wf
      ? resolveIdentityFields(wf, input)
      : { firstName: input.firstName, lastName: input.lastName, dateOfBirth: input.dateOfBirth, fullName: `${input.firstName} ${input.lastName}`.trim() };

    // 1. Initiate or load active onboarding application
    const app = await OnboardingLifecycleManager.initiateApplication(
      input.participantId,
      'BORROWER_INDIVIDUAL',
      {},
      db
    );

    // Advance state to CONTACT_VERIFIED & KYC_IN_PROGRESS
    if (app.status === 'REGISTRATION_STARTED') {
      await OnboardingLifecycleManager.transitionStatus(app.id, 'CONTACT_VERIFICATION_PENDING', undefined, undefined, db);
      await OnboardingLifecycleManager.transitionStatus(app.id, 'CONTACT_VERIFIED', undefined, undefined, db);
      await OnboardingLifecycleManager.transitionStatus(app.id, 'KYC_PENDING', undefined, undefined, db);
      await OnboardingLifecycleManager.transitionStatus(app.id, 'KYC_IN_PROGRESS', undefined, undefined, db);
    } else if (app.status === 'CONTACT_VERIFIED') {
      await OnboardingLifecycleManager.transitionStatus(app.id, 'KYC_PENDING', undefined, undefined, db);
      await OnboardingLifecycleManager.transitionStatus(app.id, 'KYC_IN_PROGRESS', undefined, undefined, db);
    } else if (app.status === 'KYC_PENDING') {
      await OnboardingLifecycleManager.transitionStatus(app.id, 'KYC_IN_PROGRESS', undefined, undefined, db);
    }

    // 2. Save personal profile
    await db.query(
      `INSERT INTO customer_profiles
       (participant_id, first_name, last_name, date_of_birth, gender,
        occupation_type, source_of_funds, annual_income_paise, is_politically_exposed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (participant_id) DO UPDATE SET
         first_name = EXCLUDED.first_name,
         last_name = EXCLUDED.last_name,
         date_of_birth = EXCLUDED.date_of_birth,
         gender = EXCLUDED.gender,
         occupation_type = EXCLUDED.occupation_type,
         source_of_funds = EXCLUDED.source_of_funds,
         annual_income_paise = EXCLUDED.annual_income_paise,
         -- A "yes" given on an earlier try stays until staff have looked at it.
         is_politically_exposed = customer_profiles.is_politically_exposed OR EXCLUDED.is_politically_exposed,
         updated_at = CURRENT_TIMESTAMP;`,
      [
        input.participantId,
        who.firstName,
        who.lastName,
        who.dateOfBirth,
        input.gender,
        input.occupationType,
        input.sourceOfFunds,
        input.annualIncomePaise,
        input.isPoliticallyExposed || false,
      ]
    );

    // 3. Save address
    await db.query(
      `INSERT INTO customer_addresses
       (participant_id, address_type, line_1, city, state, pincode, is_verified)
       VALUES ($1, 'CURRENT', $2, $3, $4, $5, TRUE)
       ON CONFLICT (id) DO NOTHING;`,
      [input.participantId, input.addressLine1, input.city, input.state, input.pincode]
    );

    if (wf) return this.finishWithWorkflow(db, app.id, input, wf, who.fullName, opts);

    // 4. PAN Verification
    const fullName = `${input.firstName} ${input.lastName}`.trim();
    const pan = String(input.pan || '');
    const bankAccountNumber = String(input.bankAccountNumber || '');
    const bankIfsc = String(input.bankIfsc || '');
    // Phase 70: live Deepvue PAN Basic when the pilot applies; simulated adapter otherwise.
    const panCheck = await submitTimePanCheck(db, input.participantId, pan, fullName);
    const panResult = panCheck.result;

    await db.query(
      `INSERT INTO identity_verification_requests
       (participant_id, verification_type, provider_name, provider_reference_id,
        status, match_score, input_identifier_masked, response_summary)
       VALUES ($1, 'PAN', $7, $2, $3, $4, $5, $6);`,
      [
        input.participantId,
        panResult.providerReference,
        // The table's status check has no PROVIDER_UNAVAILABLE; the reason stays in response_summary.
        panResult.status === 'PROVIDER_UNAVAILABLE' ? 'FAILED' : panResult.status,
        panResult.nameMatchScore,
        panResult.panMasked,
        JSON.stringify(panResult),
        panCheck.providerName,
      ]
    );

    if (panResult.status !== 'SUCCESS') {
      await OnboardingLifecycleManager.saveDraft(
        app.id,
        'IDENTITY_VERIFICATION',
        { panError: panResult.status },
        db
      );
      throw new Error(panCheck.live ? panFailureMessage(panResult) : `PAN Verification Failed: ${panResult.status}. Identity cannot be verified.`);
    }

    // 5. Bank Account Penny-Drop Verification
    // Phase 70: live Deepvue penny drop when the pilot applies; simulated adapter otherwise.
    const bankCheck = await submitTimeBankCheck(db, input.participantId, bankAccountNumber, bankIfsc, fullName);
    const bankResult = bankCheck.result;

    await db.query(
      `INSERT INTO bank_verification_requests
       (participant_id, account_number_masked, ifsc_code, declared_holder_name,
        provider_name, provider_reference_id, penny_drop_status, penny_drop_utr,
        registered_account_name, name_match_score)
       VALUES ($1, $2, $3, $4, $10, $5, $6, $7, $8, $9);`,
      [
        input.participantId,
        bankResult.accountNumberMasked,
        bankResult.ifscCode,
        fullName,
        bankResult.providerReference,
        bankResult.status,
        bankResult.pennyDropUtr,
        bankResult.registeredAccountName,
        bankResult.nameMatchScore,
        bankCheck.providerName,
      ]
    );

    if (bankResult.status !== 'SUCCESS') {
      await OnboardingLifecycleManager.saveDraft(
        app.id,
        'BANK_VERIFICATION',
        { bankError: bankResult.status, ...(bankResult.staffReason ? { bankStaffReason: bankResult.staffReason } : {}) },
        db
      );
      throw new Error(bankCheck.live ? bankFailureMessage(bankResult) : `Bank Account Verification Failed: ${bankResult.status}. Account holder name mismatch.`);
    }

    // 6. Capture Mandatory Borrower Consents
    await grantBorrowerConsents(input.participantId, db);

    // 7a. Phase 58 (ADR-001): Verified identity from PAN issuer + Aadhaar e-document (DigiLocker) + face match.
    const idv = await IdentityVerificationService.verifyAndRecord(
      {
        participantId: input.participantId,
        pan,
        aadhaarConsent: Boolean(input.aadhaarConsent),
        livePhotoCaptureRef: input.livePhotoCaptureRef,
        precheckedPan: panCheck.prechecked,
      },
      db
    );
    const screeningName = idv.identity?.fullLegalName || fullName;

    // 7b. AML & Sanctions Screening on the VERIFIED legal name
    const sanctionsResult = await AmlComplianceEngine.screenSanctions(input.participantId, screeningName, db);
    const pepResult = await AmlComplianceEngine.screenPep(input.participantId, screeningName, Boolean(input.isPoliticallyExposed), db);

    // 8. Risk Assessment Engine
    const risk = AmlComplianceEngine.assessCustomerRisk({
      participantId: input.participantId,
      customerType: 'INDIVIDUAL_BORROWER',
      occupationType: input.occupationType,
      annualIncomePaise: input.annualIncomePaise,
      sourceOfFunds: input.sourceOfFunds,
      isPoliticallyExposed: Boolean(input.isPoliticallyExposed) || pepResult.matchStatus !== 'NO_MATCH',
      sanctionsMatchStatus: sanctionsResult.matchStatus,
    });

    // 9. Single KYC finalisation rule (straight-through when clean; maker-checker case otherwise)
    const final = await finalizeKycDecision(
      {
        applicationId: app.id,
        participantId: input.participantId,
        identity: idv,
        sanctions: sanctionsResult,
        pep: pepResult,
        eddRequired: Boolean(risk.eddRequired),
      },
      db
    );
    const finalStatus = final.status;

    return {
      applicationId: app.id,
      status: finalStatus,
      panVerification: panResult,
      bankVerification: bankResult,
      screeningResult: { sanctions: sanctionsResult, pep: pepResult },
      riskAssessment: risk,
      identityVerification: {
        decision: idv.decision,
        exceptionReasons: idv.exceptionReasons,
        reviewReasons: final.reviewReasons,
        complianceCaseId: idv.complianceCaseId,
        identity: idv.identity,
      },
    };
  }

  /** Phase 82: submit after the Deepvue identity workflow — no PAN / Aadhaar re-check, no KYC reset. */
  private static async finishWithWorkflow(
    db: any,
    applicationId: number,
    input: BorrowerOnboardingInput,
    wf: import('./workflow-identity').WorkflowIdentityState,
    verifiedName: string,
    opts: { workflowClient?: WorkflowReportClient | null }
  ) {
    await grantBorrowerConsents(input.participantId, db);
    const client = opts.workflowClient !== undefined ? opts.workflowClient : defaultReportClient();
    const bank = await confirmWorkflowBank(db, input.participantId, wf, verifiedName, input, client);

    const sanctionsResult = await AmlComplianceEngine.screenSanctions(input.participantId, verifiedName, db);
    const pepResult = await AmlComplianceEngine.screenPep(input.participantId, verifiedName, Boolean(input.isPoliticallyExposed), db);
    const risk = AmlComplianceEngine.assessCustomerRisk({
      participantId: input.participantId,
      customerType: 'INDIVIDUAL_BORROWER',
      occupationType: input.occupationType,
      annualIncomePaise: input.annualIncomePaise,
      sourceOfFunds: input.sourceOfFunds,
      isPoliticallyExposed: Boolean(input.isPoliticallyExposed) || pepResult.matchStatus !== 'NO_MATCH',
      sanctionsMatchStatus: sanctionsResult.matchStatus,
    });
    const final = await finalizeWorkflowSubmit(db, {
      applicationId, participantId: input.participantId, state: wf, sanctions: sanctionsResult, pep: pepResult, eddRequired: Boolean(risk.eddRequired),
    });
    const idv = workflowIdentityOutcome(wf);
    return {
      applicationId,
      status: final.status,
      panVerification: { status: 'VERIFIED_BY_IDENTITY_WORKFLOW', workflowRunId: wf.runId },
      bankVerification: bank,
      screeningResult: { sanctions: sanctionsResult, pep: pepResult },
      riskAssessment: risk,
      identityVerification: {
        decision: idv.decision,
        exceptionReasons: idv.exceptionReasons,
        reviewReasons: final.reviewReasons,
        identity: idv.identity,
      },
    };
  }
}

const BORROWER_CONSENTS = ['TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'KYC_PROCESSING', 'PAN_VERIFICATION', 'BANK_VERIFICATION', 'BUREAU_INQUIRY', 'CREDIT_REPORTING', 'MARKETPLACE_ANONYMOUS_LISTING'];

async function grantBorrowerConsents(participantId: number, db: any): Promise<void> {
  for (const code of BORROWER_CONSENTS) {
    await ConsentManagementService.grantConsent(
      { participantId, purposeCode: code, consentText: `Affirmative consent captured for ${code} during borrower onboarding.` },
      db
    );
  }
}
