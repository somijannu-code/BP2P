// =============================================================================
// Bankscart Sandbox Bank Account Verification Provider Adapter
// Phase 18: Synthetic Penny-Drop Simulation — ZERO Real Money Transferred
// Invariants: ZERO Ledger Entries, ZERO Escrow Mutations, Masked Account Storage
// =============================================================================

import { PanVerificationAdapter } from '../adapters/pan-adapter';
import {
  BankAccountVerificationProvider,
  BankVerificationRequest,
  BankProviderResult,
} from './types';

export class SandboxBankVerificationProvider implements BankAccountVerificationProvider {
  public readonly providerName = 'SANDBOX_PENNY_DROP_MOCK';

  private static readonly IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

  public static maskAccountNumber(accountNumber: string): string {
    const clean = accountNumber.trim();
    if (clean.length < 4) return 'XXXX';
    const last4 = clean.slice(-4);
    const maskedLen = Math.max(0, clean.length - 4);
    return 'X'.repeat(maskedLen) + last4;
  }

  /**
   * Executes simulated penny-drop account verification.
   * Under no circumstances is real money moved or financial ledger entries created.
   */
  public async verifyBankAccount(req: BankVerificationRequest): Promise<BankProviderResult> {
    const rawAccount = (req.accountNumber || '').trim();
    const rawIfsc = (req.ifscCode || '').trim().toUpperCase();
    const declaredName = (req.declaredName || '').trim();
    const maskedAccount = SandboxBankVerificationProvider.maskAccountNumber(rawAccount);
    const timestamp = new Date().toISOString();

    // 1. IFSC Code Validation
    if (!SandboxBankVerificationProvider.IFSC_REGEX.test(rawIfsc)) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-BANK-ERR-IFSC-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Invalid IFSC code format.',
        timestamp,
        accountNumberMasked: maskedAccount,
        ifscCode: rawIfsc,
        declaredHolderName: declaredName,
        registeredAccountName: '',
        nameMatchScore: 0,
        rawResponse: { errorCode: 'INVALID_IFSC' },
      };
    }

    // 2. Account Number Numeric & Length Validation (9 to 18 digits)
    if (rawAccount.length < 9 || rawAccount.length > 18 || !/^\d+$/.test(rawAccount)) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-BANK-ERR-ACCT-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Invalid account number digits.',
        timestamp,
        accountNumberMasked: maskedAccount,
        ifscCode: rawIfsc,
        declaredHolderName: declaredName,
        registeredAccountName: '',
        nameMatchScore: 0,
        rawResponse: { errorCode: 'INVALID_ACCOUNT_NUMBER' },
      };
    }

    // 3. Simulated Failure Conditions
    // IFSC ends in 999 -> Simulated Bank Core Banking System Unavailable
    if (rawIfsc.endsWith('999')) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-BANK-TIMEOUT-${Date.now()}`,
        status: 'TIMEOUT',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Destination bank CBS gateway timeout.',
        timestamp,
        accountNumberMasked: maskedAccount,
        ifscCode: rawIfsc,
        declaredHolderName: declaredName,
        registeredAccountName: '',
        nameMatchScore: 0,
        rawResponse: { simulatedCondition: 'CBS_UNAVAILABLE' },
      };
    }

    // Account ends in 9999 -> Account Closed or Blocked
    if (rawAccount.endsWith('9999')) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-BANK-BLOCKED-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Simulated account is inactive or frozen.',
        timestamp,
        accountNumberMasked: maskedAccount,
        ifscCode: rawIfsc,
        declaredHolderName: declaredName,
        registeredAccountName: '',
        nameMatchScore: 0,
        rawResponse: { simulatedCondition: 'ACCOUNT_FROZEN_OR_CLOSED' },
      };
    }

    // Account ends in 8888 -> Flagged for Manual Review (Partial Name Match)
    if (rawAccount.endsWith('8888')) {
      const syntheticRegistered = declaredName.toUpperCase() + ' (JOINT ACCT)';
      const score = 65;
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-BANK-REVIEW-${Date.now()}`,
        status: 'MANUAL_REVIEW',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Joint account title requires manual verification.',
        timestamp,
        accountNumberMasked: maskedAccount,
        ifscCode: rawIfsc,
        declaredHolderName: declaredName,
        registeredAccountName: syntheticRegistered,
        nameMatchScore: score,
        pennyDropUtr: `SIM-UTR-${Date.now()}`,
        rawResponse: { simulatedCondition: 'JOINT_ACCOUNT_FLAGGED' },
      };
    }

    // Account ends in 0000 or declaredName contains MISMATCH -> Name Mismatch
    if (rawAccount.endsWith('0000') || declaredName.toUpperCase().includes('MISMATCH')) {
      const syntheticRegistered = 'COMPLETELY UNRELATED BENEFICIARY';
      const score = PanVerificationAdapter.calculateLevenshteinSimilarity(declaredName, syntheticRegistered);
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-BANK-MISMATCH-${Date.now()}`,
        status: 'MISMATCH',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Beneficiary name mismatch on penny-drop credit.',
        timestamp,
        accountNumberMasked: maskedAccount,
        ifscCode: rawIfsc,
        declaredHolderName: declaredName,
        registeredAccountName: syntheticRegistered,
        nameMatchScore: score,
        pennyDropUtr: `SIM-UTR-${Date.now()}`,
        rawResponse: { nameMatchScore: score, thresholdRequired: 70 },
      };
    }

    // Standard Success Scenario
    const registeredName = declaredName.toUpperCase();
    const score = PanVerificationAdapter.calculateLevenshteinSimilarity(declaredName, registeredName);

    return {
      providerName: this.providerName,
      providerReferenceId: `SIM-BANK-SUCCESS-${Date.now()}`,
      status: 'SUCCESS',
      isSimulated: true,
      disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Penny-drop simulated with 0 paise moved.',
      timestamp,
      accountNumberMasked: maskedAccount,
      ifscCode: rawIfsc,
      declaredHolderName: declaredName,
      registeredAccountName: registeredName,
      nameMatchScore: score,
      pennyDropUtr: `SIM-UTR-${Date.now()}`,
      rawResponse: {
        accountActive: true,
        simulatedCreditPaise: 100, // ₹1.00 simulated
        settlementChannel: 'IMPS_SIMULATED',
      },
    };
  }

  public async getStatus(providerRefId: string): Promise<BankProviderResult> {
    return {
      providerName: this.providerName,
      providerReferenceId: providerRefId,
      status: 'SUCCESS',
      isSimulated: true,
      disclaimer: 'SIMULATED — NOT A REAL VERIFICATION.',
      timestamp: new Date().toISOString(),
      accountNumberMasked: 'XXXXXXXXX1234',
      ifscCode: 'HDFC0001234',
      declaredHolderName: 'SYNTHETIC USER',
      registeredAccountName: 'SYNTHETIC USER',
      nameMatchScore: 100,
      pennyDropUtr: 'SIM-UTR-RETRIEVED',
    };
  }
}
