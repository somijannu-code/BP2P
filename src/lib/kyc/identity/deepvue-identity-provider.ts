// =============================================================================
// Phase 65Z: Deepvue-backed identity provider — PILOT ONLY.
// Selected by getIdentityProvider() only when evaluateKycProviderPilot() allows the participant
// (KYC_PROVIDER=deepvue, APP_ENV development|staging, FINANCIAL_ENVIRONMENT=sandbox,
// PROVIDER_PILOT_ACK=internal-testers-only, internal tester email domain). Deepvue has no sandbox,
// so every call here is a real, billed check on real data.
//
// What it does:
//  - PAN: Deepvue PAN Plus or PAN Basic per DEEPVUE_PAN_MODE (see verifyPanDetailed). PAN Plus gives name, DOB,
//    holder category and the PAN–Aadhaar link flag. Email, phone and
//    address in the response are never read. PAN is treated as operative only when Deepvue verified it
//    AND reports it Aadhaar-linked: under CBDT rules an unlinked individual PAN is inoperative.
//    Any missing field stays undefined, so the matching check fails → manual review.
//  - Aadhaar e-document and face match (Phase 72): read from the customer's DigiLocker session and
//    selfie check (digilocker-selfie-service). None recorded → UNAVAILABLE → officer review (fail closed).
// Mode is reported as SANDBOX because the financial environment is sandbox; the provider
// reference is prefixed DEEPVUE-PILOT so the record can never be mistaken for production KYC.
// =============================================================================

import { ProviderError } from '@/lib/providers/provider-http';
import { DeepvueClient } from '@/lib/kyc/providers/deepvue/deepvue-client';
import { AadhaarEDocumentResult, FaceMatchResult, IdentityProvider, PanDetailedResult } from './types';

export class DeepvueIdentityProvider implements IdentityProvider {
  public readonly mode = 'SANDBOX' as const;

  /**
   * Which Deepvue PAN API to use (DEEPVUE_PAN_MODE):
   *  - basic (default): PAN Basic only (/v1/verification/panbasic) — name, status, category. No DOB or Aadhaar link,
   *           so those checks go to manual review.
   *  - plus:  PAN Plus only (/v2/verification/pan-plus) — adds DOB and the PAN–Aadhaar link.
   *  - auto: PAN Plus, falling back to PAN Basic when PAN Plus is unavailable
   *           (e.g. SOURCE_FAILURE — unbilled, per Deepvue). Never bills both for one success.
   */
  private readonly panMode: 'basic' | 'plus' | 'auto';

  constructor(private readonly client: DeepvueClient, private readonly participantId?: number, panMode?: string) {
    // Owner decision (12 Dec 2026): PAN Basic only by default; 'plus' / 'auto' must be chosen explicitly.
    const m = (panMode ?? process.env.DEEPVUE_PAN_MODE ?? 'basic').trim().toLowerCase();
    this.panMode = m === 'plus' || m === 'auto' ? m : 'basic';
  }

  private ref(txn?: string | null, tag = '') {
    return `DEEPVUE-PILOT:${tag}${txn || 'no-txn'}`;
  }

  private async viaPlus(pan: string): Promise<PanDetailedResult> {
    // Onboarding captures the customer's verification consent before identity verification runs.
    const r = await this.client.verifyPanPlus({ pan, consentRecorded: true, participantId: this.participantId ? String(this.participantId) : undefined });
    if (!r.verified) return { status: 'NOT_FOUND', providerReference: this.ref(r.providerTransactionId), mode: this.mode };
    return {
      status: 'FOUND',
      panStatus: r.aadhaarLinked === true ? 'ACTIVE' : r.aadhaarLinked === false ? 'INOPERATIVE' : undefined,
      holderType: r.holderType,
      nameOnPan: r.nameOnPan,
      dateOfBirth: r.dateOfBirth,
      aadhaarSeeded: r.aadhaarLinked,
      providerReference: this.ref(r.providerTransactionId),
      mode: this.mode,
    };
  }

  private async viaBasic(pan: string): Promise<PanDetailedResult> {
    const r = await this.client.verifyPan({ pan, consentRecorded: true, participantId: this.participantId ? String(this.participantId) : undefined });
    const notFound = /^(INVALID|NOT_FOUND|DEACTIVATED|DELETED|FAKE)/.test(r.statusCode);
    if (notFound) return { status: 'NOT_FOUND', providerReference: this.ref(r.providerTransactionId, 'basic:'), mode: this.mode };
    return {
      status: 'FOUND',
      // PAN Basic reports the PAN record status only; VALID = an active PAN. No DOB / Aadhaar link here.
      panStatus: r.valid ? 'ACTIVE' : undefined,
      holderType: r.holderType,
      nameOnPan: r.nameOnPan,
      providerReference: this.ref(r.providerTransactionId, 'basic:'),
      mode: this.mode,
    };
  }

  async verifyPanDetailed(pan: string): Promise<PanDetailedResult> {
    const unavailable = (e: unknown): PanDetailedResult => ({
      status: 'UNAVAILABLE',
      providerReference: this.ref(null, `${e instanceof ProviderError ? `${e.code}${e.subCode ? `/${e.subCode}` : ''}` : 'ERROR'}:`),
      mode: this.mode,
    });
    if (this.panMode === 'basic') {
      try { return await this.viaBasic(pan); } catch (e) { return unavailable(e); }
    }
    try {
      return await this.viaPlus(pan);
    } catch (e) {
      if (this.panMode === 'plus') return unavailable(e);
      try { return await this.viaBasic(pan); } catch (e2) { return unavailable(e2); }
    }
  }

  /**
   * Phase 72: the e-Aadhaar the customer fetched from DigiLocker in this onboarding (within 24 hours).
   * None yet → UNAVAILABLE, which routes the case to an officer (as before).
   */
  async fetchAadhaarEDocument(params: { pan: string; consentGranted: boolean }): Promise<AadhaarEDocumentResult> {
    if (!params.consentGranted) return { status: 'CONSENT_DECLINED', mode: this.mode };
    if (!this.participantId) return { status: 'UNAVAILABLE', mode: this.mode };
    try {
      const { latestRetrievedAadhaar } = await import('./digilocker-selfie-service');
      const a = await latestRetrievedAadhaar(this.participantId);
      if (!a) return { status: 'UNAVAILABLE', mode: this.mode };
      return {
        status: 'RETRIEVED', issuedViaDigiLocker: true, aadhaarLast4: a.aadhaarLast4, fullName: a.fullName, dateOfBirth: a.dateOfBirth,
        gender: a.gender, addressSummary: a.addressSummary, photoSha256: a.photoSha256,
        referenceToken: `DEEPVUE-PILOT-DIGILOCKER-${a.sessionId}`, mode: this.mode,
      };
    } catch {
      return { status: 'UNAVAILABLE', mode: this.mode };
    }
  }

  /** Phase 72: the selfie liveness + face match result recorded for this capture reference. */
  async matchFace(params?: { pan: string; aadhaarPhotoSha256?: string; livePhotoCaptureRef?: string }): Promise<FaceMatchResult> {
    if (!this.participantId) return { status: 'UNAVAILABLE', mode: this.mode };
    try {
      const { selfieCheckFor } = await import('./digilocker-selfie-service');
      const c = await selfieCheckFor(this.participantId, params?.livePhotoCaptureRef);
      if (!c) return { status: params?.livePhotoCaptureRef ? 'UNAVAILABLE' : 'NOT_CAPTURED', mode: this.mode };
      if (c.liveness === 'NO_FACE' || c.face === 'NO_FACE') return { status: 'NOT_CAPTURED', mode: this.mode };
      if (c.liveness === 'UNAVAILABLE' || c.face === 'UNAVAILABLE') return { status: 'UNAVAILABLE', mode: this.mode };
      // Compared (or liveness failed): score 0 when the faces didn't match or no comparison ran.
      const score = c.face === 'MATCH' ? (c.faceScore ?? 100) : 0;
      return { status: 'MATCHED', score, livenessPassed: c.liveness === 'LIVE', mode: this.mode };
    } catch {
      return { status: 'UNAVAILABLE', mode: this.mode };
    }
  }
}
