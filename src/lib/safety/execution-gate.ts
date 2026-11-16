// =============================================================================
// Central Financial Execution Gate & Live-Money Safety Policy
// Enforces: Strict fail-closed boundary preventing any live customer funds movement
// Compliance: Phase 5 Sandbox-First Mandate & Anti-Bypass Security Architecture
// =============================================================================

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
   * Gate: Live Escrow Transfers (ICICI Trustee)
   * Must fail closed unless environment is strictly 'production' AND LIVE_ESCROW_ENABLED is exactly 'true'
   */
  public static isLiveEscrowAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    const flag = (process.env.LIVE_ESCROW_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Borrower Disbursements
   * Must fail closed unless environment is strictly 'production' AND LIVE_DISBURSEMENT_ENABLED is exactly 'true'
   */
  public static isLiveDisbursementAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    const flag = (process.env.LIVE_DISBURSEMENT_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Repayment Collections (NACH / eNACH debit instructions)
   * Must fail closed unless environment is strictly 'production' AND LIVE_COLLECTIONS_ENABLED is exactly 'true'
   */
  public static isLiveCollectionsAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    const flag = (process.env.LIVE_COLLECTIONS_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Digital Contract Signing (NeSL / Aadhaar OTP production eSign)
   * Must fail closed unless environment is strictly 'production' AND LIVE_ESIGN_ENABLED is exactly 'true'
   */
  public static isLiveESignAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
    const flag = (process.env.LIVE_ESIGN_ENABLED || '').trim().toLowerCase();
    return flag === 'true';
  }

  /**
   * Gate: Live Apache Fineract Accounting Posting
   * Must fail closed unless environment is strictly 'production' AND LIVE_FINERACT_POSTING_ENABLED is exactly 'true'
   */
  public static isLiveFineractPostingAllowed(): boolean {
    const env = this.getEnvironment();
    if (env !== 'production') return false;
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
   * Throws FinancialSecurityException if the gate is locked.
   */
  public static assertOperationAllowed(
    operation: 'ESCROW_TRANSFER' | 'DISBURSEMENT' | 'COLLECTION' | 'ESIGN' | 'FINERACT_POSTING'
  ): void {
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
        `Phase 5 live-money execution gate is locked (Env: ${this.getEnvironment()}, Allowed: false). Live financial execution is prohibited.`
      );
    }
  }

  /**
   * Returns current gate status for monitoring and audit screens
   */
  public static getGateStatus(): FinancialGateStatus {
    const env = this.getEnvironment();
    const liveEscrow = this.isLiveEscrowAllowed();
    const liveDisb = this.isLiveDisbursementAllowed();
    const liveColl = this.isLiveCollectionsAllowed();
    const liveESign = this.isLiveESignAllowed();
    const liveFin = this.isLiveFineractPostingAllowed();

    return {
      environment: env,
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
