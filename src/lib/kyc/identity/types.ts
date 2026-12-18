// =============================================================================
// Phase 58 (ADR-001): Identity Verification Provider Contract
// Identity attributes (name, DOB, gender, address) come from verified sources —
// PAN verification against the issuing authority and the Aadhaar e-document via
// DigiLocker (or CKYC) — never from what the customer typed.
// PRIVACY INVARIANTS: no raw 12-digit Aadhaar number and no raw PAN ever leave
// the provider boundary in results, logs or decision records (masked only).
// =============================================================================

export type ProviderMode = 'SANDBOX' | 'PRODUCTION';

export interface PanDetailedResult {
  status: 'FOUND' | 'NOT_FOUND' | 'UNAVAILABLE';
  /** Operative status as reported by the issuing authority. */
  panStatus?: 'ACTIVE' | 'INOPERATIVE' | 'DEACTIVATED';
  holderType?: 'INDIVIDUAL' | 'NON_INDIVIDUAL';
  nameOnPan?: string;
  dateOfBirth?: string; // YYYY-MM-DD
  aadhaarSeeded?: boolean; // PAN–Aadhaar link status
  providerReference: string;
  mode: ProviderMode;
}

export interface AadhaarEDocumentResult {
  status: 'RETRIEVED' | 'CONSENT_DECLINED' | 'NOT_AVAILABLE' | 'UNAVAILABLE';
  /** Digital signature of the issuer validated (UIDAI / DigiLocker). */
  issuerSignatureValid?: boolean;
  /**
   * Phase 72: pulled directly from the customer's DigiLocker (issuer: UIDAI) through their own
   * consented session — an authentic issued document even where we don't re-validate the XML signature.
   */
  issuedViaDigiLocker?: boolean;
  aadhaarLast4?: string;
  fullName?: string;
  dateOfBirth?: string; // YYYY-MM-DD
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  addressSummary?: string; // district/state level only
  photoSha256?: string;
  documentSha256?: string;
  referenceToken?: string;
  mode: ProviderMode;
}

export interface FaceMatchResult {
  status: 'MATCHED' | 'NOT_CAPTURED' | 'UNAVAILABLE';
  score?: number; // 0..100
  livenessPassed?: boolean;
  mode: ProviderMode;
}

export interface IdentityProvider {
  readonly mode: ProviderMode;
  verifyPanDetailed(pan: string): Promise<PanDetailedResult>;
  fetchAadhaarEDocument(params: { pan: string; consentGranted: boolean }): Promise<AadhaarEDocumentResult>;
  matchFace(params: { pan: string; aadhaarPhotoSha256?: string; livePhotoCaptureRef?: string }): Promise<FaceMatchResult>;
}
