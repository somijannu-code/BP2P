// Deepvue facts confirmed by Deepvue (9 Dec 2026): there is NO separate sandbox host. The same credentials and
// https://production.deepvue.tech serve trial/UAT and production; the trial is real production with limited
// credits and no mock data. Every call this client makes is live and billed (HTTP 200 only). The app-level pilot
// guard (evaluateKycProviderPilot) is therefore the only protection against unintended live checks.
// Tokens are valid 24 h and free to generate. SOURCE_FAILURE = upstream source temporarily unreachable: read-only
// lookups retry with backoff (retryUnbilledFailures); the transaction_id is kept in provider_call_log for escalation.
// Re-checked against docs.deepvue.ai on 9 Dec 2026: PAN Basic (GET /v1/verification/panbasic) is now mapped from the
// published contract; rate limits are per API key (Starter 1/s, 30/min, 1,000/day), so backoff starts at 1 s.
// PENDING from Deepvue (not in the public docs): idempotency-key header, DigiLocker redirect callback parameters,
// a PAN–Aadhaar link-status / PAN-with-DOB API, webhook HMAC scheme.
// =============================================================================
// Deepvue adapter (Phase 65) — TEMPORARY test integration, replaceable by Digio.
// Built only from Deepvue's published contracts (docs.deepvue.ai, fetched 2026-12-06):
//   POST /v1/authorize                         client_id, client_secret -> access_token (24 h)
//   POST /v1/kyc/digilocker/initiate-session   -> transaction_id, data.authorization_url
//   POST /v1/kyc/digilocker/access-token       initial_deepvue_transaction_id, digilocker_code
//   POST /v1/kyc/digilocker/eaadhaar           -> masked_uid, proof_of_identity, proof_of_address, photo
//   POST /v1/facematch                         multipart file_a, file_b -> data.match, data.confidence
//   POST /v1/liveness-check                    { image: base64 } -> data.is_live, data.score
//   GET  /v1/verification/bankaccount          account_number, ifsc, name -> data.account_exists, name_at_bank
//   GET  /v1/name-match                        name1, name2 -> data.score
// Deepvue has NO sandbox: every call is live, uses real personal data and is billed.
//   GET  /v1/verification/panbasic             pan_number -> data.pan, full_name, status, category, name_information
//   GET  /v2/verification/pan-plus             pan_number -> data.pan_number, full_name, dob, gender, category,
//                                              aadhaar_linked, masked_aadhaar (+ email, phone, address: NEVER read)
//        (schema from the Deepvue dashboard API reference, shared by the owner 9 Dec 2026; fields are
//         "inferred from observed responses", so every field is treated as optional)
// Only fields documented above are read. PAN Basic returns no date of birth and no Aadhaar-link status.
// No raw Aadhaar number, PAN or account number is ever returned, logged or persisted here.
// =============================================================================

import { callProvider, ProviderCallMode, ProviderCallSpec, ProviderError } from '@/lib/providers/provider-http';

/** Deepvue rate-limit guidance: start backoff at 1 s and double. */
const DEEPVUE_BACKOFF_BASE_MS = 1000;

const ORIGIN_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const DEEPVUE_PURPOSE = 'P2P lending KYC';

export interface DeepvueConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  origin: string;
  mode: ProviderCallMode;
}

export function deepvueConfigFromEnv(env: NodeJS.ProcessEnv = process.env, mode: ProviderCallMode = 'PILOT'): DeepvueConfig {
  const clientId = (env.DEEPVUE_CLIENT_ID || '').trim();
  const clientSecret = (env.DEEPVUE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) throw new ProviderError('DEEPVUE_NOT_CONFIGURED', 'DEEPVUE_CLIENT_ID and DEEPVUE_CLIENT_SECRET are required');
  const baseUrl = (env.DEEPVUE_BASE_URL || 'https://production.deepvue.tech').replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9.-]+\.deepvue\.tech$/.test(baseUrl)) throw new ProviderError('DEEPVUE_BAD_BASE_URL', 'DEEPVUE_BASE_URL must be an https://*.deepvue.tech host');
  const origin = (env.DEEPVUE_ORIGIN || 'bankscart').trim();
  if (!ORIGIN_RE.test(origin)) throw new ProviderError('DEEPVUE_BAD_ORIGIN', 'DEEPVUE_ORIGIN must match ^[a-z0-9][a-z0-9-]{0,31}$');
  return { baseUrl, clientId, clientSecret, origin, mode };
}

export interface DeepvuePanResult {
  /** Last four characters of the PAN only (never the full PAN). */
  panLast4: string;
  /** true only when Deepvue reports status VALID. */
  valid: boolean;
  statusCode: string;
  holderType?: 'INDIVIDUAL' | 'NON_INDIVIDUAL';
  nameOnPan?: string;
  providerTransactionId?: string;
}
export interface DeepvuePanPlusResult {
  /** Last four characters of the PAN only (never the full PAN). */
  panLast4: string;
  /** Deepvue sub_code SUCCESS for the requested PAN. */
  verified: boolean;
  holderType?: 'INDIVIDUAL' | 'NON_INDIVIDUAL';
  nameOnPan?: string;
  dateOfBirth?: string; // YYYY-MM-DD
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  /** undefined when the field is absent (never assumed). */
  aadhaarLinked?: boolean;
  /** Last four digits of the linked Aadhaar, when Deepvue returns a masked number. */
  linkedAadhaarLast4?: string;
  providerTransactionId?: string;
}
export interface DigiLockerSession { providerTransactionId: string; authorizationUrl: string }
export interface EAadhaarRecord {
  aadhaarLast4?: string;
  fullName?: string;
  dateOfBirth?: string;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  district?: string;
  state?: string;
  pincode?: string;
  /** Photo bytes for face match only. Never persist raw; hash or encrypt if it must be kept. */
  photo?: Buffer;
  /** Deepvue does not report UIDAI signature validation, so this is never asserted as true. */
  issuerSignatureValidated: false;
}

function normaliseDate(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined;
}
function normaliseGender(v: unknown): EAadhaarRecord['gender'] {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
  if (s === 'M' || s === 'MALE') return 'MALE';
  if (s === 'F' || s === 'FEMALE') return 'FEMALE';
  if (s === 'T' || s === 'O' || s === 'OTHER' || s === 'TRANSGENDER') return 'OTHER';
  return undefined;
}
const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

export class DeepvueClient {
  private token: { value: string; validUntil: number } | null = null;
  constructor(private readonly cfg: DeepvueConfig) {}

  private call(spec: ProviderCallSpec) {
    return callProvider({ backoffBaseMs: DEEPVUE_BACKOFF_BASE_MS, ...spec });
  }
  private url(path: string, query?: Record<string, string>) {
    const u = new URL(this.cfg.baseUrl + path);
    for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
    return u.toString();
  }
  private keyHeaders(): Record<string, string> {
    return { 'x-api-key': this.cfg.clientSecret, 'client-id': this.cfg.clientId, 'X-Deepvue-Origin': this.cfg.origin };
  }
  private async bearerHeaders(): Promise<Record<string, string>> {
    return { Authorization: `Bearer ${await this.accessToken()}`, 'x-api-key': this.cfg.clientSecret, 'X-Deepvue-Origin': this.cfg.origin };
  }
  private requireConsent(consentRecorded: boolean) {
    if (consentRecorded !== true) throw new ProviderError('CONSENT_NOT_RECORDED', 'customer consent must be recorded before calling the provider');
  }

  async accessToken(): Promise<string> {
    if (this.token && this.token.validUntil > Date.now()) return this.token.value;
    const form = new FormData();
    form.set('client_id', this.cfg.clientId);
    form.set('client_secret', this.cfg.clientSecret);
    const r = await this.call({ provider: 'DEEPVUE', operation: 'AUTHORIZE', method: 'POST', url: this.url('/v1/authorize'), body: form, idempotent: true, mode: this.cfg.mode, headers: { 'X-Deepvue-Origin': this.cfg.origin } });
    const value = str(r.json?.access_token, 4096);
    if (!value) throw new ProviderError('DEEPVUE_BAD_RESPONSE', 'authorize returned no access_token');
    const documentedLifetime = Date.now() + 24 * 3600_000;
    const expiry = Date.parse(r.json?.expiry || '');
    const validUntil = Math.min(documentedLifetime, Number.isFinite(expiry) ? expiry : documentedLifetime) - 5 * 60_000;
    this.token = { value, validUntil };
    return value;
  }

  async startDigiLockerSession(p: { redirectUrl: string; consentRecorded: boolean; participantId?: string }): Promise<DigiLockerSession> {
    this.requireConsent(p.consentRecorded);
    const r = await this.call({
      provider: 'DEEPVUE', operation: 'DIGILOCKER_INITIATE', method: 'POST', url: this.url('/v1/kyc/digilocker/initiate-session'),
      headers: { 'Content-Type': 'application/json', ...this.keyHeaders() },
      body: JSON.stringify({ consent: 'Y', purpose: DEEPVUE_PURPOSE, redirect_url: p.redirectUrl, doc_types: ['aadhaar'] }),
      idempotent: false, mode: this.cfg.mode, participantId: p.participantId,
    });
    const txn = str(r.json?.transaction_id, 128);
    const authUrl = str(r.json?.data?.authorization_url, 2048);
    let host = '';
    try { host = authUrl ? new URL(authUrl).host : ''; } catch { host = ''; }
    if (!txn || !authUrl || !authUrl.startsWith('https://') || !/(^|\.)deepvue\.tech$/.test(host)) {
      throw new ProviderError('DEEPVUE_BAD_RESPONSE', 'initiate-session returned no valid https deepvue.tech authorization_url');
    }
    return { providerTransactionId: txn, authorizationUrl: authUrl };
  }

  async completeDigiLockerAuthorization(p: { providerTransactionId: string; digilockerCode: string; consentRecorded: boolean; participantId?: string }): Promise<{ eaadhaarAvailable: boolean }> {
    this.requireConsent(p.consentRecorded);
    const r = await this.call({
      provider: 'DEEPVUE', operation: 'DIGILOCKER_ACCESS_TOKEN', method: 'POST', url: this.url('/v1/kyc/digilocker/access-token'),
      headers: { 'Content-Type': 'application/json', ...this.keyHeaders() },
      body: JSON.stringify({ consent: 'Y', purpose: DEEPVUE_PURPOSE, initial_deepvue_transaction_id: p.providerTransactionId, digilocker_code: p.digilockerCode }),
      idempotent: false, mode: this.cfg.mode, participantId: p.participantId,
    });
    const e = r.json?.data?.eaadhaar;
    return { eaadhaarAvailable: e === true || (typeof e === 'string' && /^(y|yes|true|available)$/i.test(e)) };
  }

  async fetchEAadhaar(p: { providerTransactionId: string; consentRecorded: boolean; participantId?: string }): Promise<EAadhaarRecord> {
    this.requireConsent(p.consentRecorded);
    const r = await this.call({
      provider: 'DEEPVUE', operation: 'DIGILOCKER_EAADHAAR', method: 'POST', url: this.url('/v1/kyc/digilocker/eaadhaar'),
      headers: { 'Content-Type': 'application/json', ...this.keyHeaders() },
      body: JSON.stringify({ consent: 'Y', purpose: DEEPVUE_PURPOSE, initial_deepvue_transaction_id: p.providerTransactionId, generate_pdf: false }),
      idempotent: false, retryUnbilledFailures: true, mode: this.cfg.mode, participantId: p.participantId, timeoutMs: 30_000,
    });
    const d = r.json?.data || {};
    const last4 = (/(\d{4})\s*$/.exec(String(d.masked_uid || '')) || [])[1];
    const poi = d.proof_of_identity || {};
    const poa = d.proof_of_address || {};
    let photo: Buffer | undefined;
    if (typeof d.photo === 'string' && d.photo.length > 100) {
      try { photo = Buffer.from(d.photo.replace(/^data:image\/\w+;base64,/, ''), 'base64'); } catch { photo = undefined; }
    }
    return {
      aadhaarLast4: last4, fullName: str(poi.name), dateOfBirth: normaliseDate(poi.dob), gender: normaliseGender(poi.gender),
      district: str(poa.district, 80), state: str(poa.state, 80), pincode: /^\d{6}$/.test(String(poa.pincode || '')) ? String(poa.pincode) : undefined,
      photo, issuerSignatureValidated: false,
    };
  }

  async faceMatch(p: { imageA: Buffer; imageB: Buffer; participantId?: string }): Promise<{ status: 'MATCH' | 'NO_MATCH' | 'NO_FACE'; confidence: number | null }> {
    const form = new FormData();
    form.set('file_a', new Blob([new Uint8Array(p.imageA)], { type: 'image/jpeg' }), 'a.jpg');
    form.set('file_b', new Blob([new Uint8Array(p.imageB)], { type: 'image/jpeg' }), 'b.jpg');
    const r = await this.call({ provider: 'DEEPVUE', operation: 'FACE_MATCH', method: 'POST', url: this.url('/v1/facematch'), headers: await this.bearerHeaders(), body: form, idempotent: false, retryUnbilledFailures: true, mode: this.cfg.mode, participantId: p.participantId });
    if (r.json?.sub_code === 'NO_FACE_FOUND') return { status: 'NO_FACE', confidence: null };
    const match = r.json?.data?.match;
    if (typeof match !== 'boolean') throw new ProviderError('DEEPVUE_BAD_RESPONSE', 'facematch returned no boolean data.match');
    const c = r.json?.data?.confidence;
    return { status: match ? 'MATCH' : 'NO_MATCH', confidence: typeof c === 'number' ? c : null };
  }

  async liveness(p: { image: Buffer; participantId?: string }): Promise<{ status: 'LIVE' | 'NOT_LIVE' | 'NO_FACE'; score: number | null }> {
    const r = await this.call({
      provider: 'DEEPVUE', operation: 'LIVENESS', method: 'POST', url: this.url('/v1/liveness-check'),
      headers: { 'Content-Type': 'application/json', ...(await this.bearerHeaders()) },
      body: JSON.stringify({ image: p.image.toString('base64') }), idempotent: false, retryUnbilledFailures: true, mode: this.cfg.mode, participantId: p.participantId,
    });
    if (r.json?.sub_code === 'FACE_NOT_DETECTED') return { status: 'NO_FACE', score: null };
    const live = r.json?.data?.is_live;
    if (typeof live !== 'boolean') throw new ProviderError('DEEPVUE_BAD_RESPONSE', 'liveness-check returned no boolean data.is_live');
    const s = r.json?.data?.score;
    return { status: live ? 'LIVE' : 'NOT_LIVE', score: typeof s === 'number' ? s : null };
  }

  /** Penny drop: deposits a small amount into the account — billed, never retried. */
  async verifyBankAccount(p: { accountNumber: string; ifsc: string; name?: string; consentRecorded: boolean; participantId?: string }): Promise<{ status: 'VERIFIED' | 'NOT_VERIFIED'; nameAtBank?: string; reason?: string }> {
    this.requireConsent(p.consentRecorded);
    if (!/^\d{6,20}$/.test(p.accountNumber) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(p.ifsc)) throw new ProviderError('INVALID_INPUT', 'account number or IFSC format is invalid');
    const r = await this.call({
      provider: 'DEEPVUE', operation: 'BANK_PENNY_DROP', method: 'GET',
      url: this.url('/v1/verification/bankaccount', { account_number: p.accountNumber, ifsc: p.ifsc, ...(p.name ? { name: p.name } : {}) }),
      headers: await this.bearerHeaders(), idempotent: false, mode: this.cfg.mode, participantId: p.participantId,
    });
    const d = r.json?.data || {};
    if (d.account_exists === true) return { status: 'VERIFIED', nameAtBank: str(d.name_at_bank) };
    return { status: 'NOT_VERIFIED', reason: str(d.message, 120) || 'account not verified' };
  }

  async nameMatch(p: { name1: string; name2: string }): Promise<{ score: number }> {
    const r = await this.call({
      provider: 'DEEPVUE', operation: 'NAME_MATCH', method: 'GET', url: this.url('/v1/name-match', { name1: p.name1, name2: p.name2 }),
      headers: await this.bearerHeaders(), idempotent: true, mode: this.cfg.mode,
    });
    const s = r.json?.data?.score;
    if (typeof s !== 'number') throw new ProviderError('DEEPVUE_BAD_RESPONSE', 'name-match returned no numeric data.score');
    return { score: s };
  }

  /**
   * PAN Basic (docs.deepvue.ai quickstart): GET /v1/verification/panbasic?pan_number=…
   * Returns only derived fields — never the raw PAN. Read-only lookup: unbilled failures are retried.
   * Only status "VALID" is documented; any other status is reported as not-confirmed-operative (manual review).
   */
  async verifyPan(p: { pan: string; consentRecorded: boolean; participantId?: string }): Promise<DeepvuePanResult> {
    this.requireConsent(p.consentRecorded);
    const pan = String(p.pan || '').trim().toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) throw new ProviderError('INVALID_INPUT', 'PAN format is invalid');
    const r = await this.call({
      provider: 'DEEPVUE', operation: 'PAN_BASIC', method: 'GET', url: this.url('/v1/verification/panbasic', { pan_number: pan }),
      headers: await this.bearerHeaders(), idempotent: false, retryUnbilledFailures: true, mode: this.cfg.mode, participantId: p.participantId,
    });
    const d = r.json?.data || {};
    if (typeof d.pan !== 'string' || d.pan.trim().toUpperCase() !== pan) {
      throw new ProviderError('DEEPVUE_BAD_RESPONSE', 'panbasic response does not echo the requested PAN');
    }
    const status = typeof d.status === 'string' ? d.status.trim().toUpperCase() : '';
    const category = typeof d.category === 'string' ? d.category.trim() : '';
    return {
      panLast4: pan.slice(-4),
      valid: status === 'VALID',
      statusCode: /^[A-Z_ ]{1,32}$/.test(status) ? status.replace(/ /g, '_') : 'UNKNOWN',
      holderType: !category ? undefined : /^individual$/i.test(category) ? 'INDIVIDUAL' : 'NON_INDIVIDUAL',
      nameOnPan: str(d.name_information?.pan_name_cleaned) || str(d.full_name),
      providerTransactionId: str(r.json?.transaction_id, 128),
    };
  }

  /**
   * PAN Plus (GET /v2/verification/pan-plus). Data minimisation: email, phone number and full address
   * in the response are deliberately NOT read or returned. Missing fields stay undefined (→ manual review).
   */
  async verifyPanPlus(p: { pan: string; consentRecorded: boolean; participantId?: string }): Promise<DeepvuePanPlusResult> {
    this.requireConsent(p.consentRecorded);
    const pan = String(p.pan || '').trim().toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) throw new ProviderError('INVALID_INPUT', 'PAN format is invalid');
    const r = await this.call({
      provider: 'DEEPVUE', operation: 'PAN_PLUS', method: 'GET', url: this.url('/v2/verification/pan-plus', { pan_number: pan }),
      headers: await this.bearerHeaders(), idempotent: false, retryUnbilledFailures: true, mode: this.cfg.mode, participantId: p.participantId,
    });
    const d = r.json?.data || {};
    if (typeof d.pan_number !== 'string' || d.pan_number.trim().toUpperCase() !== pan) {
      throw new ProviderError('DEEPVUE_BAD_RESPONSE', 'pan-plus response does not echo the requested PAN');
    }
    const category = typeof d.category === 'string' ? d.category.trim() : '';
    const masked = typeof d.masked_aadhaar === 'string' ? (/(\d{4})\s*$/.exec(d.masked_aadhaar) || [])[1] : undefined;
    return {
      panLast4: pan.slice(-4),
      verified: r.json?.sub_code === 'SUCCESS',
      holderType: !category ? undefined : /^(person|individual)$/i.test(category) ? 'INDIVIDUAL' : 'NON_INDIVIDUAL',
      nameOnPan: str(d.full_name),
      dateOfBirth: normaliseDate(d.dob),
      gender: normaliseGender(d.gender),
      aadhaarLinked: typeof d.aadhaar_linked === 'boolean' ? d.aadhaar_linked : undefined,
      linkedAadhaarLast4: masked,
      providerTransactionId: str(r.json?.transaction_id, 128),
    };
  }
}
