// =============================================================================
// Central Financial Execution Gate & Live-Money Safety Policy
// Enforces: Strict fail-closed boundary preventing any live customer funds movement
// Compliance: Phase 5 Sandbox-First Mandate & Anti-Bypass Security Architecture
// =============================================================================

import { RbiRegistrationGovernance } from './rbi-governance';
import { NetOwnedFundGovernance } from './nof-governance';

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
  nofStatus: 'COMPLIANT' | 'BELOW_MINIMUM' | 'PENDING_AUDIT' | 'PRE_REGISTRATION_SANDBOX' | 'UNKNOWN';
  isNofCompliant: boolean;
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
   * NOTE: Infrastructure deployment mode (APP_ENV=production) NEVER implies
   * FINANCIAL_ENVIRONMENT=production.
   */
  public static getEnvironment(envMap: NodeJS.ProcessEnv = process.env): 'sandbox' | 'production' | 'unknown' {
    const env = (envMap.FINANCIAL_ENVIRONMENT || '').trim().toLowerCase();
    if (env === 'production') return 'production';
    if (env === 'sandbox' || env === '' || !envMap.FINANCIAL_ENVIRONMENT) return 'sandbox';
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
   * Gate: Live Escrow Transfers (escrow trustee — to be appointed)
   * Must fail closed unless environment is strictly 'production', RBI CoR is granted, NOF >= ₹2 Cr, AND LIVE_ESCROW_ENABLED is 'true'
   */
  public static isLiveEscrowAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
    const flag = (process.env.LIVE_ESCROW_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Borrower Disbursements
   * Must fail closed unless environment is strictly 'production', RBI CoR is granted, NOF >= ₹2 Cr, AND LIVE_DISBURSEMENT_ENABLED is 'true'
   */
  public static isLiveDisbursementAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
    const flag = (process.env.LIVE_DISBURSEMENT_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Repayment Collections (NACH / eNACH debit instructions)
   * Must fail closed unless environment is strictly 'production', RBI CoR is granted, NOF >= ₹2 Cr, AND LIVE_COLLECTIONS_ENABLED is 'true'
   */
  public static isLiveCollectionsAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
    const flag = (process.env.LIVE_COLLECTIONS_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Digital Contract Signing (NeSL / Aadhaar OTP production eSign)
   * Must fail closed unless environment is strictly 'production', RBI CoR is granted, NOF >= ₹2 Cr, AND LIVE_ESIGN_ENABLED is 'true'
   */
  public static isLiveESignAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
    const flag = (process.env.LIVE_ESIGN_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Apache Fineract Accounting Posting
   * Must fail closed unless environment is strictly 'production', RBI CoR is granted, NOF >= ₹2 Cr, AND LIVE_FINERACT_POSTING_ENABLED is 'true'
   */
  public static isLiveFineractPostingAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    if (!this.isRbiRegistrationGranted() || !this.isNetOwnedFundCompliant()) return false;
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
   * Throws FinancialSecurityException if the gate is locked, RBI CoR is unapproved, or NOF is deficient.
   */
  public static assertOperationAllowed(
    operation: 'ESCROW_TRANSFER' | 'DISBURSEMENT' | 'COLLECTION' | 'ESIGN' | 'FINERACT_POSTING'
  ): void {
    const env = this.getEnvironment();

    // Check 1: Hard Operating Boundary Gate - Check RBI Registration for Production (Paragraph 12)
    if (env === 'production') {
      if (!this.isRbiRegistrationGranted()) {
        throw new FinancialSecurityException(
          operation,
          `Unapproved Production Execution Blocked (UNAPPROVED_PRODUCTION_EXECUTION): Operating live P2P financial operations without a verified RBI Certificate of Registration (CoR) and formal commencement approval is prohibited under Section 45-IA of the RBI Act, 1934 and Paragraph 12 of RBI Directions 2025. Entity registration status: '${this.getRbiRegistrationStatus()}'.`
        );
      }
      // Check 2: Hard Operating Boundary Gate - Check Minimum Net Owned Fund (Paragraph 13)
      if (!this.isNetOwnedFundCompliant()) {
        throw new FinancialSecurityException(
          operation,
          `Statutory Capital Deficiency Blocked (UNAPPROVED_PRODUCTION_NOF_DEFICIENCY): Operating live P2P financial operations requires verified Net Owned Fund >= ₹2 Crore under Paragraph 13 of RBI NBFC-P2P Directions, 2025. NOF status: '${process.env.RBI_NOF_STATUS || 'NOT_CONFIGURED'}'.`
        );
      }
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
    const isNofCompliant = this.isNetOwnedFundCompliant();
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
      nofStatus: isNofCompliant ? 'COMPLIANT' : (process.env.RBI_NOF_STATUS as any) || 'PRE_REGISTRATION_SANDBOX',
      isNofCompliant,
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
