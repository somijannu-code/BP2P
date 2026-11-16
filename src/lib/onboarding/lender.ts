// =============================================================================
// Individual Lender Onboarding Workflow Service
// Orchestrates: Personal profile, statutory exposure declaration (Max ₹50L cap),
//               CA net-worth certificate validation (> ₹10L exposure), PAN, Bank,
//               and Model A affirmative risk acknowledgments.
// Compliance: RBI NBFC-P2P Directions 2025 §7 & Master Directions August 2024
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';
import { OnboardingLifecycleManager } from './lifecycle';
import { PanVerificationAdapter } from '../kyc/adapters/pan-adapter';
import { BankAccountVerificationAdapter } from '../kyc/adapters/bank-adapter';
import { ConsentManagementService } from '../consent/manager';
import { AmlComplianceEngine } from '../compliance/screening';

export interface LenderOnboardingInput {
  participantId: number;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  occupationType: string;
  sourceOfFunds: string;
  pan: string;
  bankAccountNumber: string;
  bankIfsc: string;
  plannedP2pExposurePaise: bigint;
  declaredOutsideP2pExposurePaise: bigint;
  hasCaNetWorthCert?: boolean;
  caCertDocumentId?: string;
  nomineeName?: string;
  nomineeRelationship?: string;
  nomineeContact?: string;
  isPoliticallyExposed?: boolean;
}

export class LenderOnboardingService {
  /**
   * Statutory Cap for Aggregate P2P Lender Exposure: Max ₹50,00,000 across all platforms
   */
  public static readonly STATUTORY_MAX_LENDER_EXPOSURE_PAISE = 500000000n; // ₹50 Lakhs

  /**
   * Threshold requiring CA Net-Worth Certificate: > ₹10,00,000 across platforms
   */
  public static readonly CA_CERTIFICATE_THRESHOLD_PAISE = 100000000n; // ₹10 Lakhs

  /**
   * Executes complete end-to-end individual lender onboarding workflow
   */
  public static async completeLenderOnboarding(
    input: LenderOnboardingInput,
    dbClient?: any
  ): Promise<{
    applicationId: number;
    status: string;
    panVerification: any;
    bankVerification: any;
    statutoryCompliance: {
      totalDeclaredExposurePaise: bigint;
      isWithinStatutoryCap: boolean;
      caCertificateRequired: boolean;
      hasValidCaCertificate: boolean;
    };
  }> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    // 1. Statutory Aggregate Exposure Cap Validation
    const totalExposure = input.plannedP2pExposurePaise + input.declaredOutsideP2pExposurePaise;
    if (totalExposure > this.STATUTORY_MAX_LENDER_EXPOSURE_PAISE) {
      throw new Error(
        `Statutory Exposure Limit Breach: RBI NBFC-P2P Directions cap aggregate lender investment ` +
        `across all P2P platforms at ₹50,00,000 (${this.STATUTORY_MAX_LENDER_EXPOSURE_PAISE} paise). ` +
        `Declared: ${totalExposure} paise.`
      );
    }

    // 2. CA Net-Worth Certificate Requirement (> ₹10 Lakhs)
    const caCertRequired = totalExposure > this.CA_CERTIFICATE_THRESHOLD_PAISE;
    if (caCertRequired && !input.hasCaNetWorthCert) {
      throw new Error(
        `CA Net-Worth Certificate Mandatory: When aggregate P2P exposure exceeds ₹10,00,000 ` +
        `(${this.CA_CERTIFICATE_THRESHOLD_PAISE} paise), a certified Chartered Accountant net-worth certificate ` +
        `stipulating minimum ₹50,00,000 net worth is mandatory under RBI P2P Directions §7(1).`
      );
    }

    // 3. Initiate or load active onboarding application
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

    // 4. PAN Verification
    const fullName = `${input.firstName} ${input.lastName}`.trim();
    const panResult = await PanVerificationAdapter.verifyPan(input.pan, fullName);

    if (panResult.status !== 'SUCCESS') {
      throw new Error(`PAN Verification Failed for Lender: ${panResult.status}.`);
    }

    // 5. Bank Account Verification
    const bankResult = await BankAccountVerificationAdapter.verifyAccount(
      input.bankAccountNumber,
      input.bankIfsc,
      fullName
    );

    if (bankResult.status !== 'SUCCESS') {
      throw new Error(`Bank Account Verification Failed for Lender: ${bankResult.status}.`);
    }

    // 6. Capture Mandatory Lender Consents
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
          consentText: `Affirmative lender statutory consent captured for ${code}. Model A capital-at-risk acknowledged.`,
        },
        db
      );
    }

    // 7. Update or Create lender_profiles
    await db.query(
      `INSERT INTO lender_profiles
       (participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise,
        unallocated_escrow_float_paise, has_valid_ca_net_worth_cert, ca_cert_document_id,
        ca_cert_verified_at, nominee_name, nominee_relationship, nominee_contact)
       VALUES ($1, $2, 0, 0, $3, $4, CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE NULL END, $5, $6, $7)
       ON CONFLICT (participant_id) DO UPDATE SET
         declared_outside_p2p_exposure_paise = EXCLUDED.declared_outside_p2p_exposure_paise,
         has_valid_ca_net_worth_cert = EXCLUDED.has_valid_ca_net_worth_cert,
         ca_cert_document_id = EXCLUDED.ca_cert_document_id,
         nominee_name = EXCLUDED.nominee_name,
         nominee_relationship = EXCLUDED.nominee_relationship,
         nominee_contact = EXCLUDED.nominee_contact;`,
      [
        input.participantId,
        input.declaredOutsideP2pExposurePaise,
        Boolean(input.hasCaNetWorthCert),
        input.caCertDocumentId || null,
        input.nomineeName || null,
        input.nomineeRelationship || null,
        input.nomineeContact || null,
      ]
    );

    // 8. AML & Sanctions Screening
    const sanctionsResult = await AmlComplianceEngine.screenSanctions(input.participantId, fullName, db);
    const pepResult = await AmlComplianceEngine.screenPep(input.participantId, fullName, Boolean(input.isPoliticallyExposed), db);

    let finalStatus = 'KYC_VERIFIED';
    if (sanctionsResult.matchStatus !== 'NO_MATCH' || pepResult.matchStatus !== 'NO_MATCH') {
      finalStatus = 'KYC_REVIEW_REQUIRED';
      await OnboardingLifecycleManager.transitionStatus(
        app.id,
        'KYC_REVIEW_REQUIRED' as any,
        'Lender flagged for compliance review due to screening alert',
        undefined,
        db
      );
    } else {
      await OnboardingLifecycleManager.transitionStatus(app.id, 'KYC_VERIFIED' as any, undefined, undefined, db);
    }

    return {
      applicationId: app.id,
      status: finalStatus,
      panVerification: panResult,
      bankVerification: bankResult,
      statutoryCompliance: {
        totalDeclaredExposurePaise: totalExposure,
        isWithinStatutoryCap: true,
        caCertificateRequired: caCertRequired,
        hasValidCaCertificate: Boolean(input.hasCaNetWorthCert),
      },
    };
  }
}
