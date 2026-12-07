// =============================================================================
// Digio adapter (Phase 65) — UNVERIFIED. Written from Digio's PUBLIC material only; no Digio
// credentials exist yet, so nothing here has ever been called against Digio. OFF by default:
// selected only through the provider pilot guard (KYC_PROVIDER=digio + internal-tester conditions).
//
// Confirmed from public sources (see docs/implementation/phase-65/DIGIO_ADAPTER_NOTES.md):
//   Hosts         sandbox https://ext.digio.in · production https://api.digio.in
//   Auth          Authorization: Basic base64(client_id:client_secret)
//   KYC create    POST /client/kyc/v2/request/with_template
//                 { customer_identifier*, template_name*, customer_name?, notify_customer?, generate_access_token? }
//                 -> { id ("KID…"), status, customer_identifier, actions[], created_at, access_token? }
//   KYC result    GET  /client/kyc/v2/{request_id}/response
//                 -> status ∈ requested | approval_pending | approved | rejected; actions[{ type, status, details }]
//   eSign create  POST /v2/client/document/upload (JSON; file_data base64 PDF)
//                 { signers[{ identifier, name, sign_type: aadhaar|dsc|electronic, reason }], expire_in_days (≤90),
//                   display_on_page, notify_signers, send_sign_link, generate_access_token, file_name, file_data }
//                 -> { id, agreement_status, signing_parties[{ name, status, type, identifier, expire_on }], access_token }
//
// NOT confirmed (no public schema found) — these throw PROVIDER_MAPPING_UNCONFIRMED instead of guessing:
//   the hosted KYC journey URL format, the Aadhaar/DigiLocker field names inside actions[].details,
//   face match, liveness, bank penny-drop, name match, PAN verification, CKYC search/download,
//   and eNACH mandate creation/response.
// Digio HAS a sandbox (ext.digio.in) that uses test data, so the default base URL is the sandbox.
// No raw Aadhaar number, PAN or account number is ever returned, logged or persisted here.
// =============================================================================

import { callProvider, ProviderCallMode, ProviderError } from '@/lib/providers/provider-http';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import type { DigiLockerSession, EAadhaarRecord } from '../deepvue/deepvue-client';

export const DIGIO_SANDBOX_URL = 'https://ext.digio.in';
export const DIGIO_PRODUCTION_URL = 'https://api.digio.in';
const ALLOWED_HOSTS = new Set([DIGIO_SANDBOX_URL, DIGIO_PRODUCTION_URL]);
const TEMPLATE_RE = /^[A-Za-z0-9 _.-]{1,100}$/;

export interface DigioConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  kycTemplate: string;
  mode: ProviderCallMode;
  isSandboxHost: boolean;
}

export function digioConfigFromEnv(env: NodeJS.ProcessEnv = process.env): DigioConfig {
  const clientId = (env.DIGIO_CLIENT_ID || '').trim();
  const clientSecret = (env.DIGIO_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) throw new ProviderError('DIGIO_NOT_CONFIGURED', 'DIGIO_CLIENT_ID and DIGIO_CLIENT_SECRET are required');
  const baseUrl = (env.DIGIO_BASE_URL || DIGIO_SANDBOX_URL).trim().replace(/\/$/, '');
  if (!ALLOWED_HOSTS.has(baseUrl)) throw new ProviderError('DIGIO_BAD_BASE_URL', `DIGIO_BASE_URL must be ${DIGIO_SANDBOX_URL} or ${DIGIO_PRODUCTION_URL}`);
  const kycTemplate = (env.DIGIO_KYC_TEMPLATE || '').trim();
  if (kycTemplate && !TEMPLATE_RE.test(kycTemplate)) throw new ProviderError('DIGIO_BAD_TEMPLATE', 'DIGIO_KYC_TEMPLATE has unexpected characters');
  const isSandboxHost = baseUrl === DIGIO_SANDBOX_URL;
  return { baseUrl, clientId, clientSecret, kycTemplate, mode: isSandboxHost ? 'SANDBOX' : 'PILOT', isSandboxHost };
}

export type DigioKycStatus = 'requested' | 'approval_pending' | 'approved' | 'rejected';
export interface DigioKycRequest { requestId: string; status: DigioKycStatus | 'unknown'; accessTokenPresent: boolean }
export interface DigioKycResult { requestId: string; status: DigioKycStatus | 'unknown'; actions: Array<{ type: string; status: string }> }
export interface DigioSignRequest {
  documentId: string;
  agreementStatus: string;
  signingParties: Array<{ status: string; type: string; expiresOn?: string }>;
}

const KYC_STATUSES = new Set(['requested', 'approval_pending', 'approved', 'rejected']);
const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const unconfirmed = (what: string): never => {
  throw new ProviderError('PROVIDER_MAPPING_UNCONFIRMED', `Digio ${what} is not confirmed from public documentation; obtain Digio's API reference (or a redacted sandbox sample via scripts/ops/digio-smoke.ts) before enabling it`);
};

export class DigioClient {
  constructor(private readonly cfg: DigioConfig) {}

  /** Basic base64(client_id:client_secret) — never logged (provider-http logs no headers). */
  authHeader(): string {
    return `Basic ${Buffer.from(`${this.cfg.clientId}:${this.cfg.clientSecret}`).toString('base64')}`;
  }
  private headers(json = true): Record<string, string> {
    return { Authorization: this.authHeader(), ...(json ? { 'Content-Type': 'application/json' } : {}) };
  }
  private requireConsent(consentRecorded: boolean) {
    if (consentRecorded !== true) throw new ProviderError('CONSENT_NOT_RECORDED', 'customer consent must be recorded before calling the provider');
  }

  // ---- Confirmed: DigiKYC template request ---------------------------------------------------
  async createKycRequest(p: { customerIdentifier: string; customerName?: string; consentRecorded: boolean; participantId?: string }): Promise<DigioKycRequest> {
    this.requireConsent(p.consentRecorded);
    if (!this.cfg.kycTemplate) throw new ProviderError('DIGIO_NOT_CONFIGURED', 'DIGIO_KYC_TEMPLATE (the DigiKYC workflow template name) is required');
    const ident = p.customerIdentifier.trim();
    if (!/^([^\s@]+@[^\s@]+\.[^\s@]+|[6-9]\d{9})$/.test(ident)) throw new ProviderError('INVALID_INPUT', 'customer identifier must be an email or a 10-digit Indian mobile number');
    const r = await callProvider({
      provider: 'DIGIO', operation: 'KYC_REQUEST_CREATE', method: 'POST', url: `${this.cfg.baseUrl}/client/kyc/v2/request/with_template`,
      headers: this.headers(),
      body: JSON.stringify({ customer_identifier: ident, template_name: this.cfg.kycTemplate, ...(p.customerName ? { customer_name: p.customerName.slice(0, 100) } : {}), notify_customer: false, generate_access_token: true }),
      idempotent: false, mode: this.cfg.mode, participantId: p.participantId,
    });
    const id = str(r.json?.id, 64);
    if (!id) throw new ProviderError('DIGIO_BAD_RESPONSE', 'KYC request returned no id');
    const status = String(r.json?.status || '');
    return { requestId: id, status: KYC_STATUSES.has(status) ? (status as DigioKycStatus) : 'unknown', accessTokenPresent: Boolean(str(r.json?.access_token?.id ?? r.json?.access_token, 512)) };
  }

  async getKycResult(p: { requestId: string; participantId?: string; timeoutMs?: number }): Promise<DigioKycResult> {
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(p.requestId)) throw new ProviderError('INVALID_INPUT', 'request id format is invalid');
    const r = await callProvider({
      provider: 'DIGIO', operation: 'KYC_RESPONSE_GET', method: 'GET', url: `${this.cfg.baseUrl}/client/kyc/v2/${encodeURIComponent(p.requestId)}/response`,
      headers: this.headers(false), idempotent: true, mode: this.cfg.mode, participantId: p.participantId, timeoutMs: p.timeoutMs,
    });
    const status = String(r.json?.status || '');
    const actions = Array.isArray(r.json?.actions) ? r.json.actions : [];
    return {
      requestId: str(r.json?.id, 64) || p.requestId,
      status: KYC_STATUSES.has(status) ? (status as DigioKycStatus) : 'unknown',
      // Only the documented type/status of each step are read; `details` (personal data) is not parsed.
      actions: actions.slice(0, 20).map((a: any) => ({ type: String(a?.type || '').slice(0, 40), status: String(a?.status || '').slice(0, 40) })),
    };
  }

  // ---- Confirmed request/response, but a legally binding act: sandbox host only until live gates pass ----
  async createSignRequest(p: { signerIdentifier: string; signerName: string; reason: string; fileName: string; pdf: Buffer; expireInDays?: number }): Promise<DigioSignRequest> {
    if (!this.cfg.isSandboxHost || FinancialExecutionGate.getEnvironment() === 'production') {
      FinancialExecutionGate.assertOperationAllowed('ESIGN');
      throw new ProviderError('LIVE_ESIGN_NOT_ENABLED', 'live eSign is not enabled; only the Digio sandbox host may be used');
    }
    if (p.pdf.length === 0 || p.pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new ProviderError('INVALID_INPUT', 'document must be a PDF');
    const days = Math.min(Math.max(Math.trunc(p.expireInDays ?? 10), 1), 90);
    const r = await callProvider({
      provider: 'DIGIO', operation: 'ESIGN_CREATE', method: 'POST', url: `${this.cfg.baseUrl}/v2/client/document/upload`,
      headers: this.headers(),
      body: JSON.stringify({
        signers: [{ identifier: p.signerIdentifier, name: p.signerName.slice(0, 100), sign_type: 'aadhaar', reason: p.reason.slice(0, 100) }],
        expire_in_days: days, display_on_page: 'all', notify_signers: false, send_sign_link: false, generate_access_token: true,
        file_name: p.fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100), file_data: p.pdf.toString('base64'),
      }),
      idempotent: false, mode: this.cfg.mode, timeoutMs: 30_000,
    });
    const id = str(r.json?.id, 64);
    if (!id) throw new ProviderError('DIGIO_BAD_RESPONSE', 'sign request returned no id');
    const parties = Array.isArray(r.json?.signing_parties) ? r.json.signing_parties : [];
    return {
      documentId: id, agreementStatus: String(r.json?.agreement_status || 'unknown').slice(0, 40),
      signingParties: parties.slice(0, 10).map((s: any) => ({ status: String(s?.status || '').slice(0, 40), type: String(s?.type || '').slice(0, 40), expiresOn: str(s?.expire_on, 40) })),
    };
  }

  // ---- Same interface as the Deepvue adapter; parts not confirmed refuse instead of guessing ----
  async startDigiLockerSession(p: { redirectUrl: string; consentRecorded: boolean; participantId?: string }): Promise<DigiLockerSession> {
    this.requireConsent(p.consentRecorded);
    return unconfirmed('hosted KYC journey URL (DigiLocker redirect)');
  }
  async completeDigiLockerAuthorization(): Promise<{ eaadhaarAvailable: boolean }> {
    return unconfirmed('DigiLocker completion mapping (Digio reports completion through the KYC result / webhook)');
  }
  async fetchEAadhaar(): Promise<EAadhaarRecord> { return unconfirmed('Aadhaar field names inside KYC actions[].details'); }
  async faceMatch(): Promise<never> { return unconfirmed('face match API'); }
  async liveness(): Promise<never> { return unconfirmed('liveness API'); }
  async verifyBankAccount(): Promise<never> { return unconfirmed('bank account (penny drop) API'); }
  async nameMatch(): Promise<never> { return unconfirmed('name match API'); }
  async verifyPan(): Promise<never> { return unconfirmed('PAN verification API'); }
  async ckycSearch(): Promise<never> { return unconfirmed('CKYC search/download API'); }
  async createMandate(): Promise<never> {
    // eNACH activation is outside this project's authority regardless of the mapping.
    FinancialExecutionGate.assertOperationAllowed('COLLECTION');
    return unconfirmed('eNACH mandate API');
  }
}
