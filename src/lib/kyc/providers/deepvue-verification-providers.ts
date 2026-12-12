// =============================================================================
// Phase 70: Deepvue-backed PAN and bank providers for the verification dashboard
// (/api/v1/onboarding/verification/pan|bank). Selected by VerificationProviderRegistry only when the
// Deepvue pilot is active for the participant (see live-checks.ts). CKYC has no live provider and stays
// on the sandbox provider. Results are real checks: isSimulated = false.
// =============================================================================

import {
  BankAccountVerificationProvider,
  BankProviderResult,
  BankVerificationRequest,
  PANProviderResult,
  PANVerificationProvider,
  PANVerificationRequest,
} from './types';
import { SecurityCrypto } from '@/lib/security/crypto';
import { liveBankCheck, livePanDetailed, mapLivePan } from './live-checks';

const DISCLAIMER = 'Checked live with Deepvue during the sandbox pilot. No money moves on Bankscart.';

export class DeepvuePANProvider implements PANVerificationProvider {
  public readonly providerName = 'DEEPVUE_PAN';

  constructor(private readonly db: any, private readonly participantId?: number | null) {}

  async verifyPAN(req: PANVerificationRequest): Promise<PANProviderResult> {
    const pan = String(req.pan || '').trim().toUpperCase();
    const detailed = this.participantId
      ? await livePanDetailed(this.db, this.participantId, pan)
      : await livePanDetailed(this.db, 0, pan);
    const m = mapLivePan(pan, req.declaredName, detailed);
    const status: PANProviderResult['status'] =
      m.status === 'SUCCESS' ? 'SUCCESS' : m.status === 'NAME_MISMATCH' ? 'MISMATCH' : m.status === 'PROVIDER_UNAVAILABLE' ? 'UNAVAILABLE' : 'FAILED';
    return {
      providerName: this.providerName,
      providerReferenceId: m.providerReference,
      status,
      isSimulated: false,
      disclaimer: DISCLAIMER,
      timestamp: new Date().toISOString(),
      panMasked: SecurityCrypto.maskPan(pan),
      declaredName: req.declaredName,
      registeredName: m.registeredName,
      nameMatchScore: m.nameMatchScore,
      entityType: m.entityType,
      rawResponse: { staffReason: m.staffReason || null, panStatus: detailed.panStatus || null, holderType: detailed.holderType || null },
    };
  }
}

export class DeepvueBankVerificationProvider implements BankAccountVerificationProvider {
  public readonly providerName = 'DEEPVUE_PENNY_DROP';

  constructor(private readonly participantId?: number | null) {}

  async verifyBankAccount(req: BankVerificationRequest): Promise<BankProviderResult> {
    const r = await liveBankCheck({ participantId: this.participantId, accountNumber: req.accountNumber, ifsc: req.ifscCode, declaredName: req.declaredName });
    const status: BankProviderResult['status'] =
      r.status === 'SUCCESS' ? 'SUCCESS' : r.status === 'NAME_MISMATCH' ? 'MISMATCH' : r.status === 'PROVIDER_UNAVAILABLE' ? 'UNAVAILABLE' : 'FAILED';
    return {
      providerName: this.providerName,
      providerReferenceId: r.providerReference,
      status,
      isSimulated: false,
      disclaimer: DISCLAIMER,
      timestamp: new Date().toISOString(),
      accountNumberMasked: r.accountNumberMasked,
      ifscCode: r.ifscCode,
      declaredHolderName: req.declaredName,
      registeredAccountName: r.registeredAccountName,
      nameMatchScore: r.nameMatchScore,
      rawResponse: { staffReason: r.staffReason || null },
    };
  }
}
