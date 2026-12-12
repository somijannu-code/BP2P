// =============================================================================
// Phase 70: PAN and bank checks run when a borrower or lender submits onboarding.
// Live Deepvue (PAN Basic + penny drop) when the pilot applies to the participant; the simulated
// adapters otherwise. Results keep the existing adapter shapes so callers and stored rows are unchanged,
// except that the raw PAN is never carried in the result (masked instead).
// =============================================================================

import { PanVerificationAdapter, PanVerificationResult } from '../kyc/adapters/pan-adapter';
import { BankAccountVerificationAdapter, BankVerificationResult } from '../kyc/adapters/bank-adapter';
import {
  BANK_UNAVAILABLE_MESSAGE,
  PAN_UNAVAILABLE_MESSAGE,
  liveBankCheck,
  liveKycActive,
  livePanDetailed,
  mapLivePan,
  participantEmailFor,
} from '../kyc/providers/live-checks';
import type { PanDetailedResult } from '../kyc/identity/types';
import { SecurityCrypto } from '../security/crypto';

export type SubmitPanResult = PanVerificationResult & { staffReason?: string };
export type SubmitBankResult = BankVerificationResult & { staffReason?: string };

export { PAN_UNAVAILABLE_MESSAGE, BANK_UNAVAILABLE_MESSAGE };

export interface SubmitPanOutcome {
  live: boolean;
  providerName: string;
  result: SubmitPanResult;
  /** Live PAN result to hand to IdentityVerificationService so the PAN isn't checked (billed) twice. */
  prechecked?: PanDetailedResult;
}

export async function submitTimePanCheck(db: any, participantId: number, pan: string, declaredName: string): Promise<SubmitPanOutcome> {
  const live = liveKycActive(await participantEmailFor(db, { participantId }));
  if (!live) {
    const r = await PanVerificationAdapter.verifyPan(pan, declaredName);
    return { live, providerName: 'NSDL_SANDBOX_ADAPTER', result: { ...r, pan: r.panMasked } };
  }
  const p = String(pan || '').trim().toUpperCase();
  const detailed = await livePanDetailed(db, participantId, p);
  const m = mapLivePan(p, declaredName, detailed);
  const panMasked = SecurityCrypto.maskPan(p);
  const lifecycleStatus: PanVerificationResult['lifecycleStatus'] =
    m.status === 'SUCCESS' ? 'PROVIDER_CONFIRMED' : m.status === 'PROVIDER_UNAVAILABLE' ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_MISMATCH';
  return {
    live,
    providerName: 'DEEPVUE_PAN',
    prechecked: detailed.status === 'FOUND' ? detailed : undefined,
    result: {
      pan: panMasked,
      panMasked,
      declaredName,
      registeredName: m.registeredName,
      normalizedDeclaredName: PanVerificationAdapter.normalizeIndianName(declaredName),
      normalizedRegisteredName: m.registeredName ? PanVerificationAdapter.normalizeIndianName(m.registeredName) : '',
      nameMatchScore: m.nameMatchScore,
      normalizationMethod: 'TOKEN_MATCH',
      entityType: m.entityType,
      status: m.status,
      lifecycleStatus,
      providerReference: m.providerReference,
      verificationMode: 'SANDBOX',
      timestamp: new Date().toISOString(),
      disclaimer: 'Checked live with Deepvue during the sandbox pilot.',
      staffReason: m.staffReason,
    },
  };
}

export interface SubmitBankOutcome {
  live: boolean;
  providerName: string;
  result: SubmitBankResult;
}

export async function submitTimeBankCheck(
  db: any,
  participantId: number,
  accountNumber: string,
  ifsc: string,
  declaredName: string
): Promise<SubmitBankOutcome> {
  const live = liveKycActive(await participantEmailFor(db, { participantId }));
  if (!live) {
    return { live, providerName: 'IMPS_SANDBOX_ADAPTER', result: await BankAccountVerificationAdapter.verifyAccount(accountNumber, ifsc, declaredName) };
  }
  const r = await liveBankCheck({ participantId, accountNumber, ifsc, declaredName });
  const status: BankVerificationResult['status'] =
    r.status === 'SUCCESS' ? 'SUCCESS' : r.status === 'NAME_MISMATCH' ? 'NAME_MISMATCH' : r.status === 'INVALID_IFSC' ? 'INVALID_IFSC' : 'FAILED';
  return {
    live,
    providerName: 'DEEPVUE_PENNY_DROP',
    result: {
      accountNumberMasked: r.accountNumberMasked,
      ifscCode: r.ifscCode,
      declaredHolderName: declaredName,
      registeredAccountName: r.registeredAccountName,
      nameMatchScore: r.nameMatchScore,
      status,
      pennyDropUtr: '',
      providerReference: r.providerReference,
      verificationMode: 'SANDBOX',
      timestamp: new Date().toISOString(),
      staffReason: r.status === 'PROVIDER_UNAVAILABLE' ? `PROVIDER_UNAVAILABLE: ${r.staffReason || ''}`.trim() : r.staffReason,
    },
  };
}

/** Customer-facing failure message for a submit-time check (no internal codes). */
export function panFailureMessage(r: SubmitPanResult): string {
  if (r.status === 'PROVIDER_UNAVAILABLE' || r.status === 'TIMEOUT') return PAN_UNAVAILABLE_MESSAGE;
  if (r.status === 'NAME_MISMATCH') return 'The name you entered does not match the name on your PAN. Please check it and try again.';
  return 'We could not verify this PAN. Please check the number and try again.';
}

export function bankFailureMessage(r: SubmitBankResult): string {
  if (String(r.staffReason || '').startsWith('PROVIDER_UNAVAILABLE')) return BANK_UNAVAILABLE_MESSAGE;
  if (r.status === 'INVALID_IFSC') return 'The IFSC code looks wrong. Please check it and try again.';
  if (r.status === 'NAME_MISMATCH') return 'The account holder name does not match your name. Please use an account in your own name.';
  return 'We could not verify this bank account. Please check the details and try again.';
}
