// =============================================================================
// Central Financial Execution Gate & Live-Money Safety Policy
// Enforces: Strict fail-closed boundary preventing any live customer funds movement
// Compliance: Phase 5 Sandbox-First Mandate & Anti-Bypass Security Architecture
// =============================================================================

import { RbiRegistrationGovernance } from './rbi-governance';

export class FinancialSecurityException extends Error {
  public readonly code: string;
  public readonly attemptedOperation: string;
  public readonly timestamp: string;

  constructor(operation: string, reason: string) {
    super(`[FINANCIAL_SECURITY_GATE_BREACH] Live operation '${operation}' strictly blocked: ${reason}`);
    this.name = 'FinancialSecurityException';
    this.code = 'LIVE_FINANCIAL_EXECUTION_BLOCKED';
    this.attemptedOperation = operation;
    this.timestamp = new Date().toISOString();
  }
}

export interface FinancialGateStatus {
  environment: 'sandbox' | 'production' | 'unknown';
  rbiRegistrationStatus: 'GRANTED' | 'APPLICATION_PENDING' | 'PRE_REGISTRATION_SANDBOX' | 'UNKNOWN';
  rbiCorNumber?: string;
  isRbiApproved: boolean;
  liveEscrowEnabled: boolean;
  liveDisbursementEnabled: boolean;
  liveCollectionsEnabled: boolean;
  liveESignEnabled: boolean;
  liveFineractPostingEnabled: boolean;
  allowSyntheticData: boolean;
  isCompletelyLocked: boolean;
}

export class FinancialExecutionGate {
  /**
   * Evaluates the current runtime environment safely.
   * If unset or unrecognized, defaults strictly to 'sandbox'.
   */
  public static getEnvironment(): 'sandbox' | 'production' | 'unknown' {
    const env = (process.env.FINANCIAL_ENVIRONMENT || '').trim().toLowerCase();
    if (env === 'production') return 'production';
    if (env === 'sandbox' || env === '' || !process.env.FINANCIAL_ENVIRONMENT) return 'sandbox';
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

    // Check authoritative governance state
    return RbiRegistrationGovernance.isGrantedSync();
  }

  /**
   * Returns current RBI regulatory status for compliance tracking
   */
  public static getRbiRegistrationStatus(): 'GRANTED' | 'APPLICATION_PENDING' | 'PRE_REGISTRATION_SANDBOX' | 'UNKNOWN' {
    if (this.isRbiRegistrationGranted()) return 'GRANTED';
    const status = (process.env.RBI_REGISTRATION_STATUS || '').trim().toUpperCase();
    if (status === 'APPLICATION_PENDING') return 'APPLICATION_PENDING';
    return 'PRE_REGISTRATION_SANDBOX';
  }

  /**
   * Gate: Live Escrow Transfers (ICICI Trustee)
   * Must fail closed unless environment is strictly 'production', RBI CoR is granted, AND LIVE_ESCROW_ENABLED is 'true'
   */
  public static isLiveEscrowAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted()) return false;
    const flag = (process.env.LIVE_ESCROW_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Borrower Disbursements
   * Must fail closed unless environment is strictly 'production', RBI CoR is granted, AND LIVE_DISBURSEMENT_ENABLED is 'true'
   */
  public static isLiveDisbursementAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted()) return false;
    const flag = (process.env.LIVE_DISBURSEMENT_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Repayment Collections (NACH / eNACH debit instructions)
   * Must fail closed unless environment is strictly 'production', RBI CoR is granted, AND LIVE_COLLECTIONS_ENABLED is 'true'
   */
  public static isLiveCollectionsAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted()) return false;
    const flag = (process.env.LIVE_COLLECTIONS_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Digital Contract Signing (NeSL / Aadhaar OTP production eSign)
   * Must fail closed unless environment is strictly 'production', RBI CoR is granted, AND LIVE_ESIGN_ENABLED is 'true'
   */
  public static isLiveESignAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted()) return false;
    const flag = (process.env.LIVE_ESIGN_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Apache Fineract Accounting Posting
   * Must fail closed unless environment is strictly 'production', RBI CoR is granted, AND LIVE_FINERACT_POSTING_ENABLED is 'true'
   */
  public static isLiveFineractPostingAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted()) return false;
    const flag = (process.env.LIVE_FINERACT_POSTING_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Synthetic Financial Data
   * Permitted in sandbox and local development mode
   */
  public static isSyntheticDataAllowed(): boolean {
    const flag = (process.env.ALLOW_SYNTHETIC_FINANCIAL_DATA || 'true').trim().toLowerCase();
    return flag === 'true' || this.getEnvironment() === 'sandbox';
  }

  /**
   * Asserts that a live financial execution is permitted.
   * Throws FinancialSecurityException if the gate is locked or RBI CoR is unapproved.
   */
  public static assertOperationAllowed(
    operation: 'ESCROW_TRANSFER' | 'DISBURSEMENT' | 'COLLECTION' | 'ESIGN' | 'FINERACT_POSTING'
  ): void {
    const env = this.getEnvironment();

    // Check 1: Hard Operating Boundary Gate - Check RBI Registration for Production
    if (env === 'production' && !this.isRbiRegistrationGranted()) {
      throw new FinancialSecurityException(
        operation,
        `Unapproved Production Execution Blocked (UNAPPROVED_PRODUCTION_EXECUTION): Operating live P2P financial operations without a verified RBI Certificate of Registration (CoR) and formal commencement approval is prohibited under Section 45-IA of the RBI Act, 1934. Entity registration status: '${this.getRbiRegistrationStatus()}'.`
      );
    }

    let allowed = false;

    switch (operation) {
      case 'ESCROW_TRANSFER':
        allowed = this.isLiveEscrowAllowed();
        break;
      case 'DISBURSEMENT':
        allowed = this.isLiveDisbursementAllowed();
        break;
      case 'COLLECTION':
        allowed = this.isLiveCollectionsAllowed();
        break;
      case 'ESIGN':
        allowed = this.isLiveESignAllowed();
        break;
      case 'FINERACT_POSTING':
        allowed = this.isLiveFineractPostingAllowed();
        break;
    }

    if (!allowed) {
      throw new FinancialSecurityException(
        operation,
        `Financial execution gate is locked (Env: ${env}, RBI Approved: ${this.isRbiRegistrationGranted()}, Allowed: false). Live financial execution is prohibited.`
      );
    }
  }

  /**
   * Returns current gate status for monitoring and audit screens
   */
  public static getGateStatus(): FinancialGateStatus {
    const env = this.getEnvironment();
    const isApproved = this.isRbiRegistrationGranted();
    const liveEscrow = this.isLiveEscrowAllowed();
    const liveDisb = this.isLiveDisbursementAllowed();
    const liveColl = this.isLiveCollectionsAllowed();
    const liveESign = this.isLiveESignAllowed();
    const liveFin = this.isLiveFineractPostingAllowed();

    return {
      environment: env,
      rbiRegistrationStatus: this.getRbiRegistrationStatus(),
      rbiCorNumber: process.env.RBI_COR_NUMBER,
      isRbiApproved: isApproved,
      liveEscrowEnabled: liveEscrow,
      liveDisbursementEnabled: liveDisb,
      liveCollectionsEnabled: liveColl,
      liveESignEnabled: liveESign,
      liveFineractPostingEnabled: liveFin,
      allowSyntheticData: this.isSyntheticDataAllowed(),
      isCompletelyLocked: !liveEscrow && !liveDisb && !liveColl && !liveESign && !liveFin,
    };
  }
}
