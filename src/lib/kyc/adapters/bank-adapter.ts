// =============================================================================
// Bank Account Penny-Drop & Ownership Verification Adapter
// Enforces: IFSC format validation, penny-drop credit instruction simulation,
//           Levenshtein fuzzy name match against declared customer name.
// Compliance: RBI Digital Lending Guidelines 2022 §5 & P2P Escrow Disbursal Rules
// =============================================================================

import { PanVerificationAdapter } from './pan-adapter';

export interface BankVerificationResult {
  accountNumberMasked: string;
  ifscCode: string;
  declaredHolderName: string;
  registeredAccountName: string;
  nameMatchScore: number; // 0 to 100
  status: 'SUCCESS' | 'NAME_MISMATCH' | 'INVALID_IFSC' | 'ACCOUNT_BLOCKED' | 'FAILED';
  pennyDropUtr: string;
  providerReference: string;
  verificationMode: 'SANDBOX' | 'PRODUCTION';
  timestamp: string;
}

export class BankAccountVerificationAdapter {
  private static readonly IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

  /**
   * Verifies a bank account via simulated penny drop (₹1.00 verification credit)
   */
  public static async verifyAccount(
    accountNumberRaw: string,
    ifscRaw: string,
    declaredHolderName: string
  ): Promise<BankVerificationResult> {
    const accountNumber = accountNumberRaw.trim();
    const ifsc = ifscRaw.trim().toUpperCase();
    const maskedAccount = this.maskAccountNumber(accountNumber);

    // 1. IFSC Code Validation
    if (!this.IFSC_REGEX.test(ifsc)) {
      return {
        accountNumberMasked: maskedAccount,
        ifscCode: ifsc,
        declaredHolderName,
        registeredAccountName: '',
        nameMatchScore: 0,
        status: 'INVALID_IFSC',
        pennyDropUtr: '',
        providerReference: `SANDBOX-ERR-IFSC-${Date.now()}`,
        verificationMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
      };
    }

    // 2. Account Number Validation
    if (accountNumber.length < 9 || accountNumber.length > 18 || !/^\d+$/.test(accountNumber)) {
      return {
        accountNumberMasked: maskedAccount,
        ifscCode: ifsc,
        declaredHolderName,
        registeredAccountName: '',
        nameMatchScore: 0,
        status: 'FAILED',
        pennyDropUtr: '',
        providerReference: `SANDBOX-ERR-ACCT-${Date.now()}`,
        verificationMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
      };
    }

    // 3. Simulated Deterministic Scenarios
    if (accountNumber.endsWith('0000')) {
      return {
        accountNumberMasked: maskedAccount,
        ifscCode: ifsc,
        declaredHolderName,
        registeredAccountName: 'UNKNOWN HOLDER',
        nameMatchScore: 10,
        status: 'NAME_MISMATCH',
        pennyDropUtr: `UTR${Date.now()}`,
        providerReference: `PENNY-DROP-MISMATCH-${Date.now()}`,
        verificationMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
      };
    }

    if (accountNumber.endsWith('9999')) {
      return {
        accountNumberMasked: maskedAccount,
        ifscCode: ifsc,
        declaredHolderName,
        registeredAccountName: '',
        nameMatchScore: 0,
        status: 'ACCOUNT_BLOCKED',
        pennyDropUtr: '',
        providerReference: `PENNY-DROP-BLOCKED-${Date.now()}`,
        verificationMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
      };
    }

    // Normal successful penny drop
    const registeredName = declaredHolderName.toUpperCase();
    const matchScore = PanVerificationAdapter.calculateLevenshteinSimilarity(
      declaredHolderName.toUpperCase(),
      registeredName
    );

    return {
      accountNumberMasked: maskedAccount,
      ifscCode: ifsc,
      declaredHolderName,
      registeredAccountName: registeredName,
      nameMatchScore: matchScore,
      status: matchScore >= 70 ? 'SUCCESS' : 'NAME_MISMATCH',
      pennyDropUtr: `CMS${Date.now()}${Math.floor(Math.random() * 1000)}`,
      providerReference: `IMPS-PENNY-DROP-${Date.now()}`,
      verificationMode: 'SANDBOX',
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Masks bank account number: only the last 4 digits visible
   */
  public static maskAccountNumber(accountNumber: string): string {
    if (!accountNumber || accountNumber.length < 4) return 'XXXXXXXXXXXX';
    const last4 = accountNumber.slice(-4);
    const maskedPrefix = 'X'.repeat(Math.max(8, accountNumber.length - 4));
    return `${maskedPrefix}${last4}`;
  }
}
