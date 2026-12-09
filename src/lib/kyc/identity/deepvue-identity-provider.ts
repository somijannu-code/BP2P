// =============================================================================
// Phase 65Z: Deepvue-backed identity provider — PILOT ONLY.
// Selected by getIdentityProvider() only when evaluateKycProviderPilot() allows the participant
// (KYC_PROVIDER=deepvue, APP_ENV development|staging, FINANCIAL_ENVIRONMENT=sandbox,
// PROVIDER_PILOT_ACK=internal-testers-only, internal tester email domain). Deepvue has no sandbox,
// so every call here is a real, billed check on real data.
//
// What it does:
//  - PAN: Deepvue PAN Plus (name, DOB, holder category, PAN–Aadhaar link flag). Email, phone and
//    address in the response are never read. PAN is treated as operative only when Deepvue verified it
//    AND reports it Aadhaar-linked: under CBDT rules an unlinked individual PAN is inoperative.
//    Any missing field stays undefined, so the matching check fails → manual review.
//  - Aadhaar e-document and face match: UNAVAILABLE here. They need the DigiLocker browser
//    redirect and selfie capture screens, which are not built yet. Fail closed: no auto-verify.
// Mode is reported as SANDBOX because the financial environment is sandbox; the provider
// reference is prefixed DEEPVUE-PILOT so the record can never be mistaken for production KYC.
// =============================================================================

import { ProviderError } from '@/lib/providers/provider-http';
import { DeepvueClient } from '@/lib/kyc/providers/deepvue/deepvue-client';
import { AadhaarEDocumentResult, FaceMatchResult, IdentityProvider, PanDetailedResult } from './types';

export class DeepvueIdentityProvider implements IdentityProvider {
  public readonly mode = 'SANDBOX' as const;

  constructor(private readonly client: DeepvueClient, private readonly participantId?: number) {}

  async verifyPanDetailed(pan: string): Promise<PanDetailedResult> {
    try {
      // Onboarding captures the customer's verification consent before identity verification runs.
      const r = await this.client.verifyPanPlus({ pan, consentRecorded: true, participantId: this.participantId ? String(this.participantId) : undefined });
      if (!r.verified) return { status: 'NOT_FOUND', providerReference: `DEEPVUE-PILOT:${r.providerTransactionId || 'no-txn'}`, mode: this.mode };
      return {
        status: 'FOUND',
        panStatus: r.aadhaarLinked === true ? 'ACTIVE' : r.aadhaarLinked === false ? 'INOPERATIVE' : undefined,
        holderType: r.holderType,
        nameOnPan: r.nameOnPan,
        dateOfBirth: r.dateOfBirth,
        aadhaarSeeded: r.aadhaarLinked,
        providerReference: `DEEPVUE-PILOT:${r.providerTransactionId || 'no-txn'}`,
        mode: this.mode,
      };
    } catch (e) {
      const code = e instanceof ProviderError ? e.code : 'ERROR';
      return { status: 'UNAVAILABLE', providerReference: `DEEPVUE-PILOT:${code}`, mode: this.mode };
    }
  }

  async fetchAadhaarEDocument(params: { pan: string; consentGranted: boolean }): Promise<AadhaarEDocumentResult> {
    return { status: params.consentGranted ? 'UNAVAILABLE' : 'CONSENT_DECLINED', mode: this.mode };
  }

  async matchFace(): Promise<FaceMatchResult> {
    return { status: 'UNAVAILABLE', mode: this.mode };
  }
}
