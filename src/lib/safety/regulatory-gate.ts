// =============================================================================
// Central Regulatory Execution Gate & Identity Verification Safety Policy
// Enforces: Strict fail-closed boundary preventing any unauthorized live KYC,
//           bureau pulls, or live regulatory reporting during sandbox execution.
// Compliance: Phase 7 Sandbox-First Mandate & Regulatory Source Register
// =============================================================================

import { RbiRegistrationGovernance } from './rbi-governance';
import { NetOwnedFundGovernance } from './nof-governance';

export class RegulatorySecurityException extends Error {
  public readonly code: string;
  public readonly attemptedOperation: string;
  public readonly timestamp: string;

  constructor(operation: string, reason: string) {
    super(`[REGULATORY_SECURITY_GATE_BREACH] Live regulatory operation '${operation}' strictly blocked: ${reason}`);
    this.name = 'RegulatorySecurityException';
    this.code = 'LIVE_REGULATORY_EXECUTION_BLOCKED';
    this.attemptedOperation = operation;
    this.timestamp = new Date().toISOString();
  }
}

export interface RegulatoryGateStatus {
  environment: 'sandbox' | 'production' | 'unknown';
  rbiRegistrationStatus: 'GRANTED' | 'APPLICATION_PENDING' | 'PRE_REGISTRATION_SANDBOX' | 'UNKNOWN';
  isRbiApproved: boolean;
  nofStatus: 'COMPLIANT' | 'BELOW_MINIMUM' | 'PENDING_AUDIT' | 'PRE_REGISTRATION_SANDBOX' | 'UNKNOWN';
  isNofCompliant: boolean;
  livePanVerificationEnabled: boolean;
  liveAadhaarKycEnabled: boolean;
  liveCkycrEnabled: boolean;
  liveBureauPullEnabled: boolean;
  liveSanctionsScreeningEnabled: boolean;
  liveRegulatoryReportingEnabled: boolean;
  allowSyntheticData: boolean;
  isCompletelyLocked: boolean;
}

export class RegulatoryExecutionGate {
  /**
   * Evaluates the current runtime regulatory environment safely.
   * If unset or unrecognized, defaults strictly to 'sandbox'.
   */
  public static getEnvironment(): 'sandbox' | 'production' | 'unknown' {
    const env = (process.env.REGULATORY_ENVIRONMENT || process.env.FINANCIAL_ENVIRONMENT || '').trim().toLowerCase();
    if (env === 'production') return 'production';
    if (env === 'sandbox' || env === '' || !env) return 'sandbox';
    return 'unknown';
  }

  /**
   * Evaluates whether the entity holds a valid, documented RBI Certificate of Registration (CoR)
   * and Board-approved regulatory permission to commence live commercial P2P lending.
   * Under Section 45-IA of the RBI Act, 1934 and Paragraph 12 of RBI Master Direction – NBFC-P2P Directions, 2025,
   * conducting live P2P business without a CoR is illegal.
   * Anti-Bypass Rule: Environment variables alone CANNOT grant live operation.
   * Requires verified multi-key database record with dual-control maker-checker approval.
   */
  public static isRbiRegistrationGranted(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;

    const status = (process.env.RBI_REGISTRATION_STATUS || '').trim().toUpperCase();
    const corNumber = (process.env.RBI_COR_NUMBER || '').trim();
    const commencementApproval = (process.env.RBI_COMMENCEMENT_APPROVAL || '').trim().toUpperCase();

    const envMatches = status === 'GRANTED' && corNumber.length >= 8 && commencementApproval === 'GRANTED';
    if (!envMatches) return false;

    return RbiRegistrationGovernance.isGrantedSync();
  }

  /**
   * Evaluates whether the entity holds a verified Statutory Auditor Certificate
   * confirming Minimum Net Owned Fund (NOF) >= ₹2 Crore under Paragraph 13 of
   * RBI Master Direction – NBFC-P2P Directions, 2025.
   * Paragraph 13 is a strictly separate statutory release gate from Paragraph 12 (CoR).
   * Anti-Bypass Rule: Environment variables or simulators CANNOT satisfy NOF in production.
   * Requires verified multi-key database record with dual-control maker-checker approval.
   */
  public static isNetOwnedFundCompliant(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;

    const nofStatus = (process.env.RBI_NOF_STATUS || '').trim().toUpperCase();
    const nofUdin = (process.env.STATUTORY_AUDITOR_UDIN || '').trim();
    if (nofStatus !== 'COMPLIANT' || nofUdin.length < 15) return false;

    return NetOwnedFundGovernance.isNofCompliantSync();
  }

  /**
   * Gate: Live PAN Verification (NSDL / Income Tax API)
   */
  public static isLivePanVerificationAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
    return (process.env.LIVE_PAN_VERIFICATION_ENABLED || '').trim().toLowerCase() === 'true';
  }

  /**
   * Gate: Live Aadhaar OTP / e-KYC (UIDAI AUA/KUA Gateway)
   */
  public static isLiveAadhaarKycAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
    return (process.env.LIVE_AADHAAR_KYC_ENABLED || '').trim().toLowerCase() === 'true';
  }

  /**
   * Gate: Live CKYCR Registry Access (CERSAI)
   */
  public static isLiveCkycrAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
    return (process.env.LIVE_CKYCR_ENABLED || '').trim().toLowerCase() === 'true';
  }

  /**
   * Gate: Live Credit Bureau Inquiry (CIBIL / Experian / CRIF)
   */
  public static isLiveBureauPullAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
    return (process.env.LIVE_BUREAU_PULL_ENABLED || '').trim().toLowerCase() === 'true';
  }

  /**
   * Gate: Live Sanctions / PEP Commercial Screening API
   */
  public static isLiveSanctionsScreeningAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
    return (process.env.LIVE_SANCTIONS_SCREENING_ENABLED || '').trim().toLowerCase() === 'true';
  }

  /**
   * Gate: Live Regulatory Reporting (FIU-IND FINnet / RBI ORFS)
   */
  public static isLiveRegulatoryReportingAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
    return (process.env.LIVE_REGULATORY_REPORTING_ENABLED || '').trim().toLowerCase() === 'true';
  }

  /**
   * Gate: Synthetic Customer Data
   */
  public static isSyntheticDataAllowed(): boolean {
    const flag = (process.env.ALLOW_SYNTHETIC_REGULATORY_DATA || 'true').trim().toLowerCase();
    return flag === 'true' || this.getEnvironment() === 'sandbox';
  }

  /**
   * Asserts that a live regulatory operation is permitted.
   * Throws RegulatorySecurityException if the gate is locked.
   */
  public static assertOperationAllowed(
    operation: 'PAN_VERIFICATION' | 'AADHAAR_KYC' | 'CKYCR_ACCESS' | 'BUREAU_PULL' | 'SANCTIONS_SCREENING' | 'REGULATORY_REPORTING'
  ): void {
    const env = this.getEnvironment();

    if (env === 'production') {
      if (!this.isRbiRegistrationGranted()) {
        throw new RegulatorySecurityException(
          operation,
          `Unapproved Production Execution Blocked (UNAPPROVED_PRODUCTION_REGULATORY_EXECUTION): Real-world KYC/AML, credit bureau pull, or regulatory reporting requires an active RBI Certificate of Registration (CoR) under Section 45-IA / Paragraph 12. Entity registration status: '${process.env.RBI_REGISTRATION_STATUS || 'NOT_CONFIGURED'}'.`
        );
      }
      if (!this.isNetOwnedFundCompliant()) {
        throw new RegulatorySecurityException(
          operation,
          `Statutory Capital Deficiency Blocked (UNAPPROVED_PRODUCTION_NOF_DEFICIENCY): Real-world KYC/AML, credit bureau pull, or regulatory reporting requires verified Net Owned Fund >= ₹2 Crore under Paragraph 13 of RBI Directions 2025. NOF status: '${process.env.RBI_NOF_STATUS || 'NOT_CONFIGURED'}'.`
        );
      }
    }

    let allowed = false;

    switch (operation) {
      case 'PAN_VERIFICATION':
        allowed = this.isLivePanVerificationAllowed();
        break;
      case 'AADHAAR_KYC':
        allowed = this.isLiveAadhaarKycAllowed();
        break;
      case 'CKYCR_ACCESS':
        allowed = this.isLiveCkycrAllowed();
        break;
      case 'BUREAU_PULL':
        allowed = this.isLiveBureauPullAllowed();
        break;
      case 'SANCTIONS_SCREENING':
        allowed = this.isLiveSanctionsScreeningAllowed();
        break;
      case 'REGULATORY_REPORTING':
        allowed = this.isLiveRegulatoryReportingAllowed();
        break;
    }

    if (!allowed) {
      throw new RegulatorySecurityException(
        operation,
        `Phase 7 regulatory execution gate is locked (Env: ${env}, RBI Approved: ${this.isRbiRegistrationGranted()}, Allowed: false). Real-world identity or regulatory filing is prohibited in sandbox mode.`
      );
    }
  }

  /**
   * Returns current gate status for monitoring and compliance screens
   */
  public static getGateStatus(): RegulatoryGateStatus {
    const env = this.getEnvironment();
    const isApproved = this.isRbiRegistrationGranted();
    const isNofCompliant = this.isNetOwnedFundCompliant();
    const livePan = this.isLivePanVerificationAllowed();
    const liveAadhaar = this.isLiveAadhaarKycAllowed();
    const liveCkycr = this.isLiveCkycrAllowed();
    const liveBureau = this.isLiveBureauPullAllowed();
    const liveSanctions = this.isLiveSanctionsScreeningAllowed();
    const liveReporting = this.isLiveRegulatoryReportingAllowed();

    return {
      environment: env,
      rbiRegistrationStatus: isApproved ? 'GRANTED' : (process.env.RBI_REGISTRATION_STATUS as any) || 'PRE_REGISTRATION_SANDBOX',
      isRbiApproved: isApproved,
      nofStatus: isNofCompliant ? 'COMPLIANT' : (process.env.RBI_NOF_STATUS as any) || 'PRE_REGISTRATION_SANDBOX',
      isNofCompliant,
      livePanVerificationEnabled: livePan,
      liveAadhaarKycEnabled: liveAadhaar,
      liveCkycrEnabled: liveCkycr,
      liveBureauPullEnabled: liveBureau,
      liveSanctionsScreeningEnabled: liveSanctions,
      liveRegulatoryReportingEnabled: liveReporting,
      allowSyntheticData: this.isSyntheticDataAllowed(),
      isCompletelyLocked: !livePan && !liveAadhaar && !liveCkycr && !liveBureau && !liveSanctions && !liveReporting,
    };
  }
}
