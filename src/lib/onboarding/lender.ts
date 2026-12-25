// =============================================================================
// Individual Lender Onboarding Workflow Service (Remediated - Phase 7.1)
// Enforces: Paragraph 26 of RBI NBFC-P2P Directions 2025 (RBI/DOR/2025-26/370):
//           - Aggregate lender exposure across all NBFC-P2P platforms: Max ₹50,00,000
//           - Exposure threshold triggering CA Net-Worth Certificate: > ₹10,00,000
//           - Statutory Certified Minimum Net Worth: Minimum ₹50,00,000
//           - Verification evidence: UDIN, CA Membership Number, Issue & Expiry Dates
//           - Distinguishes verified on-platform exposure from unverified customer declarations.
// =============================================================================

import { IdentityVerificationService, VerifiedIdentitySummary } from '../kyc/identity/identity-verification-service';
import { finalizeKycDecision } from './kyc-finalization';
import { resolveSubmitIdentity, resolveIdentityFields, confirmWorkflowBank, defaultReportClient, finalizeWorkflowSubmit, workflowIdentityOutcome } from './workflow-submit';
import type { WorkflowReportClient } from './workflow-identity';
import { PostgresConnectionManager } from '../../db/client';
import { OnboardingLifecycleManager } from './lifecycle';
import { submitTimePanCheck, submitTimeBankCheck, panFailureMessage, bankFailureMessage } from './submit-time-checks';
import { ConsentManagementService } from '../consent/manager';
import { AmlComplianceEngine } from '../compliance/screening';

export interface CaCertificateDetails {
  caMembershipNumber: string;
  caFirmRegistrationNumber?: string;
  caUdin: string;
  certifiedNetWorthPaise: bigint;
  issueDate: string; // YYYY-MM-DD
  documentId?: string;
}

export interface LenderOnboardingInput {
  participantId: number;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  occupationType: string;
  sourceOfFunds: string;
  /** Not needed when identity was verified through the Deepvue identity workflow (Phase 82). */
  pan?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  plannedP2pExposurePaise: bigint;
  declaredOutsideP2pExposurePaise: bigint;
  activePlatformExposurePaise?: bigint;
  hasCaNetWorthCert?: boolean;
  caCertificate?: CaCertificateDetails;
  caCertDocumentId?: string;
  nomineeName?: string;
  nomineeRelationship?: string;
  nomineeContact?: string;
  isPoliticallyExposed?: boolean;
  /** Phase 58: explicit consent to fetch the Aadhaar e-document via DigiLocker (Aadhaar is voluntary). */
  aadhaarConsent?: boolean;
  /** Phase 58: reference to the live selfie captured in-app for face match. */
  livePhotoCaptureRef?: string;
}

export interface ExposureValidationResult {
  isWithinStatutoryCap: boolean;
  totalAggregatedExposurePaise: bigint;
  plannedPlatformExposurePaise: bigint;
  activePlatformExposurePaise: bigint;
  declaredOutsideExposurePaise: bigint;
  caCertificateRequired: boolean;
  hasValidCaCertificate: boolean;
  crossPlatformVerificationStatus: 'SELF_DECLARED_BY_CUSTOMER' | 'VERIFIED_ON_PLATFORM';
  crossPlatformDisclaimer: string;
  caCertificateDetails?: {
    caMembershipNumber: string;
    caUdin: string;
    certifiedNetWorthPaise: bigint;
    issueDate: string;
    expiryDate: string;
    isValid: boolean;
  };
}

/**
 * Phase 70: live (Deepvue) submit-time checks are recorded so staff can see the outcome and the
 * provider's reason; masked identifiers only. Simulated checks keep their previous behaviour (not recorded).
 */
async function recordSubmitCheck(db: any, participantId: number, kind: 'PAN' | 'BANK', providerName: string, r: any): Promise<void> {
  if (!providerName.startsWith('DEEPVUE')) return;
  if (kind === 'PAN') {
    await db.query(
      `INSERT INTO identity_verification_requests
       (participant_id, verification_type, provider_name, provider_reference_id,
        status, match_score, input_identifier_masked, response_summary)
       VALUES ($1, 'PAN', $2, $3, $4, $5, $6, $7);`,
      [participantId, providerName, r.providerReference, r.status === 'PROVIDER_UNAVAILABLE' ? 'FAILED' : r.status, r.nameMatchScore, r.panMasked, JSON.stringify(r)]
    );
  } else {
    await db.query(
      `INSERT INTO bank_verification_requests
       (participant_id, account_number_masked, ifsc_code, declared_holder_name,
        provider_name, provider_reference_id, penny_drop_status, penny_drop_utr,
        registered_account_name, name_match_score)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
      [participantId, r.accountNumberMasked, r.ifscCode, r.declaredHolderName, providerName, r.providerReference, r.status, r.pennyDropUtr || '', r.registeredAccountName, r.nameMatchScore]
    );
  }
}

export class LenderOnboardingService {
  /**
   * Statutory Cap for Aggregate P2P Lender Exposure across all platforms: Max ₹50,00,000 (Paragraph 26)
   */
  public static readonly STATUTORY_MAX_LENDER_EXPOSURE_PAISE = 500000000n; // ₹50 Lakhs

  /**
   * Threshold triggering requirement of practicing CA Net-Worth Certificate: > ₹10,00,000 (Paragraph 26)
   */
  public static readonly CA_CERTIFICATE_THRESHOLD_PAISE = 100000000n; // ₹10 Lakhs

  /**
   * Minimum Net Worth that the CA Certificate MUST certify: ₹50,00,000 (Paragraph 26)
   */
  public static readonly MINIMUM_CERTIFIED_NET_WORTH_PAISE = 500000000n; // ₹50 Lakhs

  /**
   * Evaluates lender exposure and CA certificate compliance strictly per RBI NBFC-P2P Directions 2025 Paragraph 26
   */
  public static validateLenderExposure(input: {
    plannedP2pExposurePaise: bigint;
    declaredOutsideP2pExposurePaise: bigint;
    activePlatformExposurePaise?: bigint;
    caCertificate?: CaCertificateDetails;
    hasCaNetWorthCert?: boolean;
  }): ExposureValidationResult {
    const verifiedPlatform = input.activePlatformExposurePaise || 0n;
    const totalExposure = input.plannedP2pExposurePaise + input.declaredOutsideP2pExposurePaise + verifiedPlatform;

    // 1. Strict Statutory Exposure Cap Check (₹50 Lakhs)
    if (totalExposure > this.STATUTORY_MAX_LENDER_EXPOSURE_PAISE) {
      throw new Error(
        `Statutory Exposure Limit Breach (EXPOSURE_LIMIT_BREACH): RBI NBFC-P2P Directions 2025 Paragraph 26 caps aggregate lender exposure ` +
        `across all P2P platforms at ₹50,00,000 (${this.STATUTORY_MAX_LENDER_EXPOSURE_PAISE} paise). ` +
        `Aggregated total: ${totalExposure} paise.`
      );
    }

    // 2. CA Net-Worth Certificate Requirement (> ₹10 Lakhs)
    const caCertRequired = totalExposure > this.CA_CERTIFICATE_THRESHOLD_PAISE;
    let hasValidCert = false;
    let certSummary: ExposureValidationResult['caCertificateDetails'];

    if (caCertRequired) {
      // Must provide verified certificate details; bare boolean claims without evidence are blocked
      if (!input.caCertificate) {
        throw new Error(
          `CA Net-Worth Certificate Mandatory (CA_CERTIFICATE_MANDATORY): Under RBI NBFC-P2P Directions 2025 Paragraph 26, when aggregate lending ` +
          `across P2P platforms exceeds ₹10,00,000 (${this.CA_CERTIFICATE_THRESHOLD_PAISE} paise), a certificate ` +
          `from a practicing Chartered Accountant certifying minimum net worth of ₹50,00,000 is mandatory with verifiable UDIN.`
        );
      }

      const cert = input.caCertificate;

      // Verify Net Worth is AT LEAST ₹50 Lakhs
      if (cert.certifiedNetWorthPaise < this.MINIMUM_CERTIFIED_NET_WORTH_PAISE) {
        throw new Error(
          `INSUFFICIENT_CERTIFIED_NET_WORTH: Under RBI NBFC-P2P Directions 2025 Paragraph 26, the CA certificate ` +
          `must certify a minimum net worth of ₹50,00,000 (${this.MINIMUM_CERTIFIED_NET_WORTH_PAISE} paise). ` +
          `Provided certificate certifies: ${cert.certifiedNetWorthPaise} paise.`
        );
      }

      // Validate UDIN (Unique Document Identification Number) format
      // ICAI standard: 2 digits (Year) + 6 digits (Membership) + 10 alphanumeric characters
      const udinClean = cert.caUdin.trim();
      if (!/^[0-9]{2}[0-9]{6}[A-Za-z0-9]{10}$/.test(udinClean)) {
        throw new Error(
          `INVALID_UDIN: ICAI Unique Document Identification Number (UDIN) must be an 18-character alphanumeric string (2-digit year + 6-digit membership + 10 alphanumeric security code).`
        );
      }

      // Validate Membership Number (5-7 digits)
      const memClean = cert.caMembershipNumber.trim();
      if (!/^\d{5,7}$/.test(memClean)) {
        throw new Error(
          `INVALID_CA_MEMBERSHIP: Chartered Accountant membership number must be between 5 and 7 numeric digits.`
        );
      }

      // Validate Date & Expiry (Internal Prudential Policy: 12-month validity window)
      const issue = new Date(cert.issueDate);
      if (isNaN(issue.getTime())) {
        throw new Error(`INVALID_CERTIFICATE_DATE: Malformed CA certificate issue date.`);
      }

      const now = new Date();
      if (issue > now) {
        throw new Error(`FUTURE_CERTIFICATE_DATE: CA certificate issue date cannot be in the future.`);
      }

      // Internal Policy: Expiry is 365 days from issuance (Aligned with annual financial reporting cycles)
      const expiry = new Date(issue.getTime() + 365 * 24 * 3600 * 1000);
      if (now > expiry) {
        throw new Error(
          `EXPIRED_CA_CERTIFICATE: The CA Net-Worth certificate expired on ${expiry.toISOString().slice(0, 10)}. ` +
          `Under platform internal governance policy, certificates must be re-certified every 12 months.`
        );
      }

      hasValidCert = true;
      certSummary = {
        caMembershipNumber: memClean,
        caUdin: udinClean,
        certifiedNetWorthPaise: cert.certifiedNetWorthPaise,
        issueDate: cert.issueDate,
        expiryDate: expiry.toISOString().slice(0, 10),
        isValid: true,
      };
    } else {
      // Exposure <= 10L, certificate not required
      hasValidCert = Boolean(input.hasCaNetWorthCert || input.caCertificate);
    }

    return {
      isWithinStatutoryCap: true,
      totalAggregatedExposurePaise: totalExposure,
      plannedPlatformExposurePaise: input.plannedP2pExposurePaise,
      activePlatformExposurePaise: verifiedPlatform,
      declaredOutsideExposurePaise: input.declaredOutsideP2pExposurePaise,
      caCertificateRequired: caCertRequired,
      hasValidCaCertificate: hasValidCert,
      crossPlatformVerificationStatus: 'SELF_DECLARED_BY_CUSTOMER',
      crossPlatformDisclaimer:
        'Notice: Outside-platform P2P exposure represents an affirmative statutory declaration by the customer. ' +
        'In the absence of a centralized inter-platform P2P credit registry, external exposure cannot be independently queried.',
      caCertificateDetails: certSummary,
    };
  }

  /**
   * Executes complete end-to-end individual lender onboarding workflow
   */
  public static async completeLenderOnboarding(
    input: LenderOnboardingInput,
    dbClient?: any,
    opts: { workflowClient?: WorkflowReportClient | null } = {}
  ): Promise<{
    applicationId: number;
    status: string;
    panVerification: any;
    bankVerification: any;
    statutoryCompliance: ExposureValidationResult;
    identityVerification: {
      decision: 'AUTO_VERIFIED' | 'EXCEPTION';
      exceptionReasons: string[];
      reviewReasons: string[];
      complianceCaseId?: string;
      identity?: VerifiedIdentitySummary;
    };
  }> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    // 1. Strict Exposure and CA Certificate Validation
    const compliance = this.validateLenderExposure({
      plannedP2pExposurePaise: input.plannedP2pExposurePaise,
      declaredOutsideP2pExposurePaise: input.declaredOutsideP2pExposurePaise,
      activePlatformExposurePaise: input.activePlatformExposurePaise,
      caCertificate: input.caCertificate,
      hasCaNetWorthCert: input.hasCaNetWorthCert,
    });

    // Phase 82: identity verified through the Deepvue workflow is authoritative (blocks while running / failed).
    const submitIdentity = await resolveSubmitIdentity(db, input.participantId);
    const wf = submitIdentity.mode === 'WORKFLOW' ? submitIdentity.state : null;

    // 2. Initiate or load active onboarding application
    const app = await OnboardingLifecycleManager.initiateApplication(
      input.participantId,
      'LENDER_INDIVIDUAL',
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

    // 3. PAN Verification (skipped when the identity workflow already verified identity)
    const who = wf
      ? resolveIdentityFields(wf, input)
      : { firstName: input.firstName, lastName: input.lastName, dateOfBirth: input.dateOfBirth, fullName: `${input.firstName} ${input.lastName}`.trim() };
    const fullName = who.fullName;
    // Phase 97: occupation, source of funds and public position were asked for but never kept.
    await db.query(
      `INSERT INTO customer_profiles (participant_id, first_name, last_name, date_of_birth, occupation_type, source_of_funds, is_politically_exposed)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (participant_id) DO UPDATE SET first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, date_of_birth = EXCLUDED.date_of_birth,
         occupation_type = EXCLUDED.occupation_type, source_of_funds = EXCLUDED.source_of_funds, is_politically_exposed = customer_profiles.is_politically_exposed OR EXCLUDED.is_politically_exposed, updated_at = CURRENT_TIMESTAMP;`,
      [input.participantId, who.firstName, who.lastName, who.dateOfBirth, input.occupationType, input.sourceOfFunds, Boolean(input.isPoliticallyExposed)]
    );
    let panResult: any = { status: 'VERIFIED_BY_IDENTITY_WORKFLOW', workflowRunId: wf?.runId ?? null };
    let bankResult: any = null;
    let panPrechecked: any;
    if (!wf) {
      // Phase 70: live Deepvue PAN Basic when the pilot applies; simulated adapter otherwise.
      const panCheck = await submitTimePanCheck(db, input.participantId, String(input.pan || ''), fullName);
      panResult = panCheck.result;
      panPrechecked = panCheck.prechecked;
      await recordSubmitCheck(db, input.participantId, 'PAN', panCheck.providerName, panResult);

      if (panResult.status !== 'SUCCESS') {
        throw new Error(panCheck.live ? panFailureMessage(panResult) : `PAN Verification Failed for Lender: ${panResult.status}.`);
      }

      // 4. Bank Account Verification (Phase 70: live Deepvue penny drop when the pilot applies)
      const bankCheck = await submitTimeBankCheck(db, input.participantId, String(input.bankAccountNumber || ''), String(input.bankIfsc || ''), fullName);
      bankResult = bankCheck.result;
      await recordSubmitCheck(db, input.participantId, 'BANK', bankCheck.providerName, bankResult);

      if (bankResult.status !== 'SUCCESS') {
        throw new Error(bankCheck.live ? bankFailureMessage(bankResult) : `Bank Account Verification Failed for Lender: ${bankResult.status}.`);
      }
    }

    // 5. Capture Mandatory Lender Consents
    const mandatoryPurposes = [
      'TERMS_OF_SERVICE',
      'PRIVACY_POLICY',
      'KYC_PROCESSING',
      'PAN_VERIFICATION',
      'BANK_VERIFICATION',
      'LENDER_MODEL_A_DECLARATION',
      'COMMUNICATION_CHANNELS',
    ];

    for (const code of mandatoryPurposes) {
      await ConsentManagementService.grantConsent(
        {
          participantId: input.participantId,
          purposeCode: code,
          consentText: `Affirmative lender statutory consent captured for ${code}. Model A capital-at-risk acknowledged per RBI Directions.`,
        },
        db
      );
    }

    // Phase 82: payout account for the workflow path (after BANK_VERIFICATION consent).
    if (wf) {
      const client = opts.workflowClient !== undefined ? opts.workflowClient : defaultReportClient();
      bankResult = await confirmWorkflowBank(db, input.participantId, wf, fullName, input, client);
    }

    // 6. Persist lender_profiles with CA Certificate and exposure verification evidence
    // Format validation alone does NOT constitute authoritative ICAI verification (SEC-10)
    // ca_cert_verified_at must remain NULL until verified via maker-checker portal
    const certDetails = compliance.caCertificateDetails;
    await db.query(
      `INSERT INTO lender_profiles
       (participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise,
        unallocated_escrow_float_paise, has_valid_ca_net_worth_cert, ca_cert_document_id,
        ca_cert_verified_at, nominee_name, nominee_relationship, nominee_contact,
        ca_membership_number, ca_firm_registration_number, ca_udin, ca_certified_net_worth_paise,
        ca_cert_issue_date, ca_cert_expiry_date, exposure_verification_evidence)
       VALUES ($1, $2, 0, 0, $3, $4, NULL, $5, $6, $7,
               $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (participant_id) DO UPDATE SET
         declared_outside_p2p_exposure_paise = EXCLUDED.declared_outside_p2p_exposure_paise,
         has_valid_ca_net_worth_cert = EXCLUDED.has_valid_ca_net_worth_cert,
         ca_cert_document_id = EXCLUDED.ca_cert_document_id,
         nominee_name = EXCLUDED.nominee_name,
         nominee_relationship = EXCLUDED.nominee_relationship,
         nominee_contact = EXCLUDED.nominee_contact,
         ca_membership_number = EXCLUDED.ca_membership_number,
         ca_firm_registration_number = EXCLUDED.ca_firm_registration_number,
         ca_udin = EXCLUDED.ca_udin,
         ca_certified_net_worth_paise = EXCLUDED.ca_certified_net_worth_paise,
         ca_cert_issue_date = EXCLUDED.ca_cert_issue_date,
         ca_cert_expiry_date = EXCLUDED.ca_cert_expiry_date,
         exposure_verification_evidence = EXCLUDED.exposure_verification_evidence;`,
      [
        input.participantId,
        input.declaredOutsideP2pExposurePaise,
        false, // Fail-Safe Rule: has_valid_ca_net_worth_cert is strictly FALSE until verified by Operations Maker-Checker
        input.caCertDocumentId || certDetails?.caUdin || null,
        input.nomineeName || null,
        input.nomineeRelationship || null,
        input.nomineeContact || null,
        certDetails?.caMembershipNumber || null,
        input.caCertificate?.caFirmRegistrationNumber || null,
        certDetails?.caUdin || null,
        certDetails?.certifiedNetWorthPaise ? certDetails.certifiedNetWorthPaise.toString() : null,
        certDetails?.issueDate || null,
        certDetails?.expiryDate || null,
        JSON.stringify({
          crossPlatformStatus: compliance.crossPlatformVerificationStatus,
          disclaimer: compliance.crossPlatformDisclaimer,
          verifiedPlatformExposurePaise: compliance.activePlatformExposurePaise.toString(),
          declaredOutsideExposurePaise: compliance.declaredOutsideExposurePaise.toString(),
          totalAggregatedExposurePaise: compliance.totalAggregatedExposurePaise.toString(),
          udinFormatValidated: Boolean(certDetails?.isValid),
          icaiAuthoritativeVerification: 'PENDING_MAKER_CHECKER_VERIFICATION',
        }),
      ]
    );

    // 7. Phase 58 (ADR-001): Verified identity from PAN issuer + Aadhaar e-document (DigiLocker) + face match.
    //    Runs after consent capture. Identity attributes come from verified sources, not typed input.
    const idv = wf
      ? workflowIdentityOutcome(wf)
      : await IdentityVerificationService.verifyAndRecord(
          {
            participantId: input.participantId,
            pan: String(input.pan || ''),
            aadhaarConsent: Boolean(input.aadhaarConsent),
            livePhotoCaptureRef: input.livePhotoCaptureRef,
            precheckedPan: panPrechecked,
          },
          db
        );
    const screeningName = idv.identity?.fullLegalName || fullName;

    // 8. AML & Sanctions Screening on the VERIFIED legal name
    const sanctionsResult = await AmlComplianceEngine.screenSanctions(input.participantId, screeningName, db);
    const pepResult = await AmlComplianceEngine.screenPep(input.participantId, screeningName, Boolean(input.isPoliticallyExposed), db);

    // 9. Single KYC finalisation rule (straight-through when clean; maker-checker case otherwise)
    const final = wf
      ? await finalizeWorkflowSubmit(db, { applicationId: app.id, participantId: input.participantId, state: wf, sanctions: sanctionsResult, pep: pepResult })
      : await finalizeKycDecision(
          { applicationId: app.id, participantId: input.participantId, identity: idv, sanctions: sanctionsResult, pep: pepResult },
          db
        );

    return {
      applicationId: app.id,
      status: final.status,
      panVerification: panResult,
      bankVerification: bankResult,
      statutoryCompliance: compliance,
      identityVerification: {
        decision: idv.decision,
        exceptionReasons: idv.exceptionReasons,
        reviewReasons: final.reviewReasons,
        complianceCaseId: idv.complianceCaseId,
        identity: idv.identity,
      },
    };
  }
}
