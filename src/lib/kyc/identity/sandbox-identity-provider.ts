// =============================================================================
// Phase 58 (ADR-001): Deterministic Sandbox Identity Provider
// Returns SYNTHETIC identities keyed by PAN. It never echoes back customer-typed
// details. Unknown individual PANs map to a deterministic, internally consistent
// synthetic adult identity; scenario PANs (SBXPZ000nZ) exercise every exception path.
// All results are labelled SANDBOX and remain prohibited in production by gates.
// =============================================================================

import crypto from 'crypto';
import { AadhaarEDocumentResult, FaceMatchResult, IdentityProvider, PanDetailedResult } from './types';

export type SandboxScenario =
  | 'DOB_MISMATCH'
  | 'NAME_MISMATCH'
  | 'MINOR'
  | 'PAN_INOPERATIVE'
  | 'AADHAAR_NOT_SEEDED'
  | 'FACE_MISMATCH'
  | 'SIGNATURE_INVALID'
  | 'PROVIDER_UNAVAILABLE'
  | 'PAN_NOT_FOUND';

/** Reserved synthetic PANs that trigger a specific exception scenario in sandbox. */
export const SANDBOX_SCENARIO_PANS: Record<string, SandboxScenario> = {
  SBXPZ0001Z: 'DOB_MISMATCH',
  SBXPZ0002Z: 'NAME_MISMATCH',
  SBXPZ0003Z: 'MINOR',
  SBXPZ0004Z: 'PAN_INOPERATIVE',
  SBXPZ0005Z: 'AADHAAR_NOT_SEEDED',
  SBXPZ0006Z: 'FACE_MISMATCH',
  SBXPZ0007Z: 'SIGNATURE_INVALID',
  SBXPZ0008Z: 'PROVIDER_UNAVAILABLE',
  SBXPZ0009Z: 'PAN_NOT_FOUND',
};

const FIRST = ['AARAV', 'DIYA', 'KABIR', 'MEERA', 'ROHAN', 'SANYA', 'VIHAAN', 'ANIKA', 'ISHAAN', 'TARA'];
const LAST = ['SANDBOXKAR', 'TESTWALA', 'SYNTHETICA', 'DEMOJI', 'FIXTURAN'];
const STATES = ['MAHARASHTRA', 'KARNATAKA', 'DELHI', 'TAMIL NADU', 'GUJARAT'];

interface SyntheticIdentity {
  fullName: string;
  dateOfBirth: string;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  aadhaarLast4: string;
  addressSummary: string;
  photoSha256: string;
}

function digest(pan: string, salt: string): Buffer {
  return crypto.createHash('sha256').update(`bankscart-sandbox-identity:${salt}:${pan}`).digest();
}

/** Deterministic synthetic adult identity for a PAN (born 1965–1999). */
export function syntheticIdentityFor(pan: string): SyntheticIdentity {
  const h = digest(pan, 'id');
  const year = 1965 + (h[0] % 35);
  const month = 1 + (h[1] % 12);
  const day = 1 + (h[2] % 28);
  const first = FIRST[h[3] % FIRST.length];
  return {
    fullName: `${first} ${LAST[h[4] % LAST.length]}`,
    dateOfBirth: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    gender: ['DIYA', 'MEERA', 'SANYA', 'ANIKA', 'TARA'].includes(first) ? 'FEMALE' : 'MALE',
    aadhaarLast4: String(1000 + (h.readUInt16BE(5) % 9000)),
    addressSummary: `SANDBOX DISTRICT ${1 + (h[7] % 20)}, ${STATES[h[8] % STATES.length]}`,
    photoSha256: digest(pan, 'photo').toString('hex'),
  };
}

function minorDob(): string {
  const d = new Date();
  return `${d.getUTCFullYear() - 16}-01-15`;
}

export class SandboxIdentityProvider implements IdentityProvider {
  public readonly mode = 'SANDBOX' as const;

  private scenario(pan: string): SandboxScenario | undefined {
    return SANDBOX_SCENARIO_PANS[pan.trim().toUpperCase()];
  }

  public async verifyPanDetailed(pan: string): Promise<PanDetailedResult> {
    const p = pan.trim().toUpperCase();
    const ref = `SBX-PAN-${digest(p, 'panref').toString('hex').slice(0, 16)}`;
    const sc = this.scenario(p);
    if (sc === 'PROVIDER_UNAVAILABLE') return { status: 'UNAVAILABLE', providerReference: ref, mode: this.mode };
    if (sc === 'PAN_NOT_FOUND') return { status: 'NOT_FOUND', providerReference: ref, mode: this.mode };

    const id = syntheticIdentityFor(p);
    return {
      status: 'FOUND',
      panStatus: sc === 'PAN_INOPERATIVE' ? 'INOPERATIVE' : 'ACTIVE',
      holderType: p.charAt(3) === 'P' ? 'INDIVIDUAL' : 'NON_INDIVIDUAL',
      nameOnPan: sc === 'NAME_MISMATCH' ? 'UNRELATED PERSONA NAME' : id.fullName,
      dateOfBirth: sc === 'DOB_MISMATCH' ? '1970-01-01' : sc === 'MINOR' ? minorDob() : id.dateOfBirth,
      aadhaarSeeded: sc !== 'AADHAAR_NOT_SEEDED',
      providerReference: ref,
      mode: this.mode,
    };
  }

  public async fetchAadhaarEDocument(params: { pan: string; consentGranted: boolean }): Promise<AadhaarEDocumentResult> {
    const p = params.pan.trim().toUpperCase();
    if (!params.consentGranted) return { status: 'CONSENT_DECLINED', mode: this.mode };
    const sc = this.scenario(p);
    if (sc === 'PROVIDER_UNAVAILABLE') return { status: 'UNAVAILABLE', mode: this.mode };
    if (sc === 'PAN_NOT_FOUND') return { status: 'NOT_AVAILABLE', mode: this.mode };

    const id = syntheticIdentityFor(p);
    const dob = sc === 'MINOR' ? minorDob() : id.dateOfBirth;
    const docBody = `SANDBOX-EAADHAAR|${id.aadhaarLast4}|${id.fullName}|${dob}|${id.gender}`;
    return {
      status: 'RETRIEVED',
      issuerSignatureValid: sc !== 'SIGNATURE_INVALID',
      aadhaarLast4: id.aadhaarLast4,
      fullName: id.fullName,
      dateOfBirth: dob,
      gender: id.gender,
      addressSummary: id.addressSummary,
      photoSha256: id.photoSha256,
      documentSha256: crypto.createHash('sha256').update(docBody).digest('hex'),
      referenceToken: `SBX-DIGILOCKER-${digest(p, 'docref').toString('hex').slice(0, 24)}`,
      mode: this.mode,
    };
  }

  public async matchFace(params: { pan: string; aadhaarPhotoSha256?: string; livePhotoCaptureRef?: string }): Promise<FaceMatchResult> {
    if (!params.livePhotoCaptureRef || !params.livePhotoCaptureRef.trim()) {
      return { status: 'NOT_CAPTURED', mode: this.mode };
    }
    const sc = this.scenario(params.pan);
    if (sc === 'PROVIDER_UNAVAILABLE') return { status: 'UNAVAILABLE', mode: this.mode };
    return {
      status: 'MATCHED',
      score: sc === 'FACE_MISMATCH' ? 42 : 96,
      livenessPassed: true,
      mode: this.mode,
    };
  }
}
