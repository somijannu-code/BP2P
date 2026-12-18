// =============================================================================
// Phase 72 (ADR-001): Aadhaar e-document via DigiLocker and selfie liveness / face match (Deepvue).
//
// Only when the Deepvue pilot is active for the participant (liveKycActive) AND APP_BASE_URL is an
// https address (DigiLocker returns the customer to it). Otherwise the identity step behaves as
// before: the Aadhaar consent tick routes the case to an officer.
//
// DigiLocker: a one-time random state is sent in the redirect URL and stored only as SHA-256. A
// session completes once, for the same participant and login, within 15 minutes. From the e-Aadhaar
// we keep the last 4 digits, name, DOB, gender and district/state/pincode — never the full Aadhaar
// number. The Aadhaar photo is kept encrypted (AES-256-GCM) only until the face match runs or 24
// hours pass.
//
// Selfie: the image is checked (liveness) and compared with the Aadhaar photo (face match); only its
// SHA-256 and the provider's results are stored. A provider outage never rejects a customer: the
// case goes to an officer with the reason.
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '@/db/client';
import { ProviderError } from '@/lib/providers/provider-http';
import { SecurityCrypto, EncryptedPayload } from '@/lib/security/crypto';
import { DeepvueClient, deepvueConfigFromEnv } from '@/lib/kyc/providers/deepvue/deepvue-client';
import { liveKycActive, participantEmailFor, staffReason } from '@/lib/kyc/providers/live-checks';

export const DIGILOCKER_SESSION_MINUTES = 15;
export const AADHAAR_RESULT_VALID_HOURS = 24;
export const SELFIE_MAX_BYTES = 3 * 1024 * 1024;
export const CHECK_UNAVAILABLE_MESSAGE = "We couldn't complete this check right now. Our team will review your details instead.";

let clientFactory: (() => DeepvueClient) | null = null;
/** Test hook: supply the Deepvue client (stubbed transport). Pass null to reset. */
export function setIdentityDocsClientForTesting(factory: (() => DeepvueClient) | null): void {
  clientFactory = factory;
}
function client(): DeepvueClient {
  return clientFactory ? clientFactory() : new DeepvueClient(deepvueConfigFromEnv(process.env, 'PILOT'));
}

const sha256 = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');
const code64 = (e: unknown) =>
  (e instanceof ProviderError ? [e.code, e.subCode].filter(Boolean).join('/') : 'PROVIDER_ERROR').slice(0, 64);

/** The https base URL DigiLocker returns to, or null when not configured. */
export function digilockerReturnBase(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = (env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' ? `${u.origin}${u.pathname === '/' ? '' : u.pathname}` : null;
  } catch {
    return null;
  }
}

export interface DigiLockerAvailability {
  available: boolean;
  reason?: string;
}

export async function digilockerAvailability(participantId: number): Promise<DigiLockerAvailability> {
  const db = await PostgresConnectionManager.getClient();
  const email = await participantEmailFor(db, { participantId });
  if (!liveKycActive(email)) return { available: false, reason: 'Live identity checks are switched off.' };
  if (!digilockerReturnBase()) return { available: false, reason: 'APP_BASE_URL is not an https address, so DigiLocker cannot return the customer.' };
  return { available: true };
}

export async function startDigiLocker(p: { participantId: number; authUserId: number }): Promise<{ authorizationUrl: string }> {
  const avail = await digilockerAvailability(p.participantId);
  if (!avail.available) throw new Error(`DIGILOCKER_UNAVAILABLE: ${avail.reason}`);
  const db = await PostgresConnectionManager.getClient();
  const state = crypto.randomBytes(32).toString('base64url');
  const row = (await db.query(
    `INSERT INTO identity_digilocker_sessions (participant_id, auth_user_id, state_sha256, expires_at)
     VALUES ($1, $2, $3, CURRENT_TIMESTAMP + ($4 || ' minutes')::interval) RETURNING id;`,
    [p.participantId, p.authUserId, sha256(state), String(DIGILOCKER_SESSION_MINUTES)]
  )).rows[0];
  try {
    const s = await client().startDigiLockerSession({
      redirectUrl: `${digilockerReturnBase()}/onboarding/digilocker/callback?ref=${encodeURIComponent(state)}`,
      consentRecorded: true,
      participantId: String(p.participantId),
    });
    await db.query(`UPDATE identity_digilocker_sessions SET provider_transaction_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [row.id, s.providerTransactionId]);
    return { authorizationUrl: s.authorizationUrl };
  } catch (e) {
    await db.query(`UPDATE identity_digilocker_sessions SET status = 'FAILED', failure_code = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [row.id, code64(e)]);
    throw new Error(`DIGILOCKER_PROVIDER_UNAVAILABLE: ${staffReason(e)}`);
  }
}

export interface DigiLockerCompletion {
  status: 'RETRIEVED' | 'FAILED';
  aadhaarLast4?: string;
  customerMessage: string;
}

export async function completeDigiLocker(p: { participantId: number; authUserId: number; state: string; code: string }): Promise<DigiLockerCompletion> {
  if (!p.state || !p.code || p.code.length > 512) throw new Error('DIGILOCKER_SESSION_INVALID: missing or invalid return parameters.');
  const db = await PostgresConnectionManager.getClient();
  // Single use: only an unexpired INITIATED session for this participant and login can be consumed.
  const s = (await db.query(
    `UPDATE identity_digilocker_sessions SET status = 'CONSUMED', updated_at = CURRENT_TIMESTAMP
      WHERE state_sha256 = $1 AND participant_id = $2 AND auth_user_id = $3 AND status = 'INITIATED'
        AND expires_at > CURRENT_TIMESTAMP AND provider_transaction_id IS NOT NULL
      RETURNING id, provider_transaction_id;`,
    [sha256(p.state), p.participantId, p.authUserId]
  )).rows[0];
  if (!s) throw new Error('DIGILOCKER_SESSION_INVALID: this DigiLocker link has expired or was already used. Please start again.');
  const fail = async (failureCode: string, message: string): Promise<DigiLockerCompletion> => {
    await db.query(`UPDATE identity_digilocker_sessions SET status = 'FAILED', failure_code = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [s.id, failureCode.slice(0, 64)]);
    return { status: 'FAILED', customerMessage: message };
  };
  try {
    const c = client();
    const auth = await c.completeDigiLockerAuthorization({ providerTransactionId: s.provider_transaction_id, digilockerCode: p.code, consentRecorded: true, participantId: String(p.participantId) });
    if (!auth.eaadhaarAvailable) return fail('EAADHAAR_NOT_IN_DIGILOCKER', "Your DigiLocker account doesn't have your Aadhaar yet. Our team will review your details instead.");
    const e = await c.fetchEAadhaar({ providerTransactionId: s.provider_transaction_id, consentRecorded: true, participantId: String(p.participantId) });
    if (!e.aadhaarLast4 || !/^\d{4}$/.test(e.aadhaarLast4)) return fail('EAADHAAR_INCOMPLETE', CHECK_UNAVAILABLE_MESSAGE);
    const address = [e.district, e.state, e.pincode].filter(Boolean).join(', ').slice(0, 200) || null;
    const photo = e.photo && e.photo.length > 0 ? e.photo : null;
    const enc = photo ? JSON.stringify(SecurityCrypto.encrypt(photo.toString('base64'))) : null;
    await db.query(
      `UPDATE identity_digilocker_sessions
          SET status = 'RETRIEVED', aadhaar_last4 = $2, full_name = $3, date_of_birth = $4, gender = $5, address_summary = $6,
              photo_encrypted = $7, photo_sha256 = $8,
              photo_purge_after = CASE WHEN $7::text IS NULL THEN NULL ELSE CURRENT_TIMESTAMP + ($9 || ' hours')::interval END,
              retrieved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;`,
      [s.id, e.aadhaarLast4, e.fullName?.slice(0, 200) || null, e.dateOfBirth || null, e.gender || null, address, enc, photo ? sha256(photo) : null, String(AADHAAR_RESULT_VALID_HOURS)]
    );
    return { status: 'RETRIEVED', aadhaarLast4: e.aadhaarLast4, customerMessage: 'Aadhaar fetched from DigiLocker.' };
  } catch (e) {
    return fail(code64(e), CHECK_UNAVAILABLE_MESSAGE);
  }
}

export interface RetrievedAadhaar {
  sessionId: string;
  aadhaarLast4: string;
  fullName?: string;
  dateOfBirth?: string;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  addressSummary?: string;
  photoSha256?: string;
}

/** The participant's latest e-Aadhaar fetched from DigiLocker within the validity window. */
export async function latestRetrievedAadhaar(participantId: number): Promise<RetrievedAadhaar | null> {
  const db = await PostgresConnectionManager.getClient();
  const r = (await db.query(
    `SELECT id, aadhaar_last4, full_name, to_char(date_of_birth, 'YYYY-MM-DD') AS dob, gender, address_summary, photo_sha256
       FROM identity_digilocker_sessions
      WHERE participant_id = $1 AND status = 'RETRIEVED' AND retrieved_at > CURRENT_TIMESTAMP - ($2 || ' hours')::interval
      ORDER BY retrieved_at DESC LIMIT 1;`,
    [participantId, String(AADHAAR_RESULT_VALID_HOURS)]
  )).rows[0];
  if (!r) return null;
  return {
    sessionId: String(r.id), aadhaarLast4: r.aadhaar_last4, fullName: r.full_name || undefined, dateOfBirth: r.dob || undefined,
    gender: r.gender || undefined, addressSummary: r.address_summary || undefined, photoSha256: r.photo_sha256 || undefined,
  };
}

function imageKind(b: Buffer): 'jpeg' | 'png' | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  return null;
}

export interface SelfieOutcome {
  captureRef: string;
  liveness: 'LIVE' | 'NOT_LIVE' | 'NO_FACE' | 'UNAVAILABLE';
  face: 'MATCH' | 'NO_MATCH' | 'NO_FACE' | 'UNAVAILABLE' | 'NOT_PERFORMED';
  customerMessage: string;
}

/** Liveness on the selfie, then face match against the DigiLocker Aadhaar photo. */
export async function runSelfieCheck(p: { participantId: number; image: Buffer }): Promise<SelfieOutcome> {
  if (p.image.length === 0 || p.image.length > SELFIE_MAX_BYTES) throw new Error('SELFIE_INVALID: The photo must be under 3 MB.');
  if (!imageKind(p.image)) throw new Error('SELFIE_INVALID: The photo must be a JPEG or PNG image.');
  const db = await PostgresConnectionManager.getClient();
  const session = (await db.query(
    `SELECT id, photo_encrypted FROM identity_digilocker_sessions
      WHERE participant_id = $1 AND status = 'RETRIEVED' AND photo_encrypted IS NOT NULL AND photo_purge_after > CURRENT_TIMESTAMP
      ORDER BY retrieved_at DESC LIMIT 1;`,
    [p.participantId]
  )).rows[0];
  if (!session) throw new Error('SELFIE_NEEDS_AADHAAR: Verify your Aadhaar with DigiLocker first, then take your selfie.');

  const c = client();
  let liveness: SelfieOutcome['liveness'] = 'UNAVAILABLE';
  let livenessScore: number | null = null;
  let face: SelfieOutcome['face'] = 'NOT_PERFORMED';
  let faceScore: number | null = null;
  let failure: string | null = null;
  try {
    const l = await c.liveness({ image: p.image, participantId: String(p.participantId) });
    liveness = l.status;
    livenessScore = l.score;
  } catch (e) {
    failure = code64(e);
  }
  if (liveness === 'LIVE') {
    try {
      const aadhaarPhoto = Buffer.from(SecurityCrypto.decrypt(JSON.parse(session.photo_encrypted) as EncryptedPayload), 'base64');
      const f = await c.faceMatch({ imageA: p.image, imageB: aadhaarPhoto, participantId: String(p.participantId) });
      face = f.status;
      faceScore = f.confidence === null ? null : f.confidence <= 1 ? Math.round(f.confidence * 1000) / 10 : f.confidence;
    } catch (e) {
      face = 'UNAVAILABLE';
      failure = code64(e);
    }
  }
  const row = (await db.query(
    `INSERT INTO identity_selfie_checks (participant_id, digilocker_session_id, selfie_sha256, liveness_status, liveness_score, face_status, face_score, failure_code)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id;`,
    [p.participantId, session.id, sha256(p.image), liveness, livenessScore, face, faceScore, failure]
  )).rows[0];
  // Data minimisation: once the face comparison actually ran, the Aadhaar photo is no longer needed.
  if (face === 'MATCH' || face === 'NO_MATCH' || face === 'NO_FACE') {
    await db.query(`UPDATE identity_digilocker_sessions SET photo_encrypted = NULL, photo_purge_after = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [session.id]);
  }
  const customerMessage =
    liveness === 'NO_FACE' || face === 'NO_FACE' ? "We couldn't see your face clearly. Please retake the selfie in good light."
    : liveness === 'NOT_LIVE' ? "We couldn't confirm this is a live photo. Please retake the selfie."
    : liveness === 'UNAVAILABLE' || face === 'UNAVAILABLE' ? CHECK_UNAVAILABLE_MESSAGE
    : face === 'MATCH' ? 'Selfie checked.'
    : 'Thanks. Our team will review your selfie.';
  return { captureRef: String(row.id), liveness, face, customerMessage };
}

export interface SelfieCheckRecord {
  liveness: SelfieOutcome['liveness'];
  livenessScore: number | null;
  face: SelfieOutcome['face'];
  faceScore: number | null;
}

/** A selfie check by its capture reference, only for the same participant. */
export async function selfieCheckFor(participantId: number, captureRef: string | undefined): Promise<SelfieCheckRecord | null> {
  if (!captureRef || !/^[0-9a-f-]{36}$/i.test(captureRef)) return null;
  const db = await PostgresConnectionManager.getClient();
  const r = (await db.query(
    `SELECT liveness_status, liveness_score, face_status, face_score FROM identity_selfie_checks WHERE id = $1 AND participant_id = $2;`,
    [captureRef, participantId]
  )).rows[0];
  if (!r) return null;
  return {
    liveness: r.liveness_status, livenessScore: r.liveness_score === null ? null : Number(r.liveness_score),
    face: r.face_status, faceScore: r.face_score === null ? null : Number(r.face_score),
  };
}

/** Latest DigiLocker + selfie results for staff (no images, no full Aadhaar). */
export async function identityDocChecksForStaff(participantId: number) {
  const db = await PostgresConnectionManager.getClient();
  try {
    const d = (await db.query(
      `SELECT status, failure_code, aadhaar_last4, retrieved_at FROM identity_digilocker_sessions WHERE participant_id = $1 ORDER BY created_at DESC LIMIT 1;`,
      [participantId]
    )).rows[0];
    const s = (await db.query(
      `SELECT liveness_status, liveness_score, face_status, face_score, failure_code, created_at FROM identity_selfie_checks WHERE participant_id = $1 ORDER BY created_at DESC LIMIT 1;`,
      [participantId]
    )).rows[0];
    return {
      digilocker: d ? { status: d.status, aadhaarLast4: d.aadhaar_last4 || null, failureCode: d.failure_code || null, retrievedAt: d.retrieved_at ? new Date(d.retrieved_at).toISOString() : null } : null,
      selfie: s ? { liveness: s.liveness_status, livenessScore: s.liveness_score === null ? null : Number(s.liveness_score), face: s.face_status, faceScore: s.face_score === null ? null : Number(s.face_score), failureCode: s.failure_code || null, checkedAt: new Date(s.created_at).toISOString() } : null,
    };
  } catch {
    return { digilocker: null, selfie: null }; // tables not migrated yet
  }
}
