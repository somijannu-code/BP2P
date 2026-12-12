// =============================================================================
// Phase 70: live PAN / bank checks for onboarding submit and the verification dashboard.
//
// When the Deepvue pilot is active for a participant (the same evaluateKycProviderPilot decision the
// identity step uses: KYC_PROVIDER=deepvue, APP_ENV development|staging, FINANCIAL_ENVIRONMENT=sandbox,
// PROVIDER_PILOT_ACK + email domains, credentials present), PAN and bank checks go to Deepvue:
//  - PAN: Deepvue PAN Basic by default (DEEPVUE_PAN_MODE), through DeepvueIdentityProvider so the mode
//    handling is identical to the identity step. A PAN already verified live for the same participant
//    (same blind index) is reused instead of billing again.
//  - Bank: Deepvue penny drop (DeepvueClient.verifyBankAccount). This is a verification call made by the
//    provider, not a money movement by Bankscart; it is not one of the execution-gated operations
//    (ESCROW_TRANSFER / DISBURSEMENT / COLLECTION / ESIGN / FINERACT_POSTING) and no LIVE_* flag changes.
// When the pilot is off, callers keep using the simulated adapters/providers.
// Provider errors (including IP_NOT_ALLOWLISTED) fail closed: the customer sees a plain "try again later"
// message and staff see the provider's code and short reason. Raw PAN / account numbers are never logged
// or returned from here.
// =============================================================================

import { ProviderError } from '@/lib/providers/provider-http';
import { RegulatoryExecutionGate } from '@/lib/safety/regulatory-gate';
import { SecurityCrypto } from '@/lib/security/crypto';
import { evaluateKycProviderPilot } from './provider-pilot';
import { DeepvueClient, deepvueConfigFromEnv } from './deepvue/deepvue-client';
import { DeepvueIdentityProvider } from '../identity/deepvue-identity-provider';
import { nameMatchScore } from '../identity/name-match';
import type { PanDetailedResult } from '../identity/types';

export const LIVE_NAME_MATCH_MIN_SCORE = 70;
export const PAN_UNAVAILABLE_MESSAGE = "We couldn't verify your PAN right now. Please try again later.";
export const BANK_UNAVAILABLE_MESSAGE = "We couldn't verify your bank account right now. Please try again later.";

let clientFactory: (() => DeepvueClient) | null = null;

/** Test hook: supply the Deepvue client (e.g. with a stubbed transport). Pass null to reset. */
export function setLiveCheckClientForTesting(factory: (() => DeepvueClient) | null): void {
  clientFactory = factory;
}

function client(): DeepvueClient {
  return clientFactory ? clientFactory() : new DeepvueClient(deepvueConfigFromEnv(process.env, 'PILOT'));
}

/** True when live Deepvue checks apply to this participant (sandbox financial environment only). */
export function liveKycActive(participantEmail?: string | null): boolean {
  if (RegulatoryExecutionGate.getEnvironment() !== 'sandbox') return false;
  const d = evaluateKycProviderPilot(process.env, participantEmail);
  return d.allowed && d.provider === 'deepvue';
}

/** Login email for pilot eligibility; looked up only when a provider pilot is configured. */
export async function participantEmailFor(db: any, ids: { participantId?: number | null; authUserId?: number | null }): Promise<string | null> {
  if (!(process.env.KYC_PROVIDER || '').trim()) return null;
  try {
    const r = ids.authUserId
      ? await db.query('SELECT email FROM auth_users WHERE id = $1 LIMIT 1;', [ids.authUserId])
      : await db.query('SELECT email FROM auth_users WHERE participant_id = $1 LIMIT 1;', [ids.participantId]);
    return r.rows[0]?.email || null;
  } catch {
    return null;
  }
}

/** Short, staff-facing reason for a provider failure (code, sub-code, provider's own words). Never secrets. */
export function staffReason(e: unknown): string {
  if (e instanceof ProviderError) {
    const parts = [e.code, e.subCode, e.httpStatus ? `HTTP ${e.httpStatus}` : null].filter(Boolean).join(' / ');
    return `${parts}${e.providerReason ? `: ${e.providerReason}` : ''}`.slice(0, 240);
  }
  return String((e as any)?.message || e || 'unknown error')
    .replace(/https?:\/\/\S+/g, '<url>')
    .slice(0, 240);
}

/**
 * A PAN already verified live (Deepvue) for this participant with the same blind index, rebuilt as a
 * PanDetailedResult so it can be reused without another billed call. Name comes from the verified identity.
 */
export async function findReusableLivePan(db: any, participantId: number, pan: string): Promise<PanDetailedResult | null> {
  try {
    const blind = SecurityCrypto.generateBlindIndex(String(pan).trim().toUpperCase());
    const r = await db.query(
      `SELECT vc.provider_reference, vc.normalized_result, ir.full_legal_name
         FROM verification_cases vc
         LEFT JOIN identity_records ir ON ir.participant_id = vc.participant_id AND ir.pan_blind_index = vc.blind_index
        WHERE vc.participant_id = $1 AND vc.verification_type = 'PAN' AND vc.status = 'VERIFIED'
          AND vc.blind_index = $2 AND vc.provider_reference LIKE 'DEEPVUE-PILOT:%'
        ORDER BY vc.updated_at DESC LIMIT 1;`,
      [participantId, blind]
    );
    const row = r.rows[0];
    if (!row) return null;
    const nr = typeof row.normalized_result === 'string' ? JSON.parse(row.normalized_result || '{}') : row.normalized_result || {};
    return {
      status: 'FOUND',
      panStatus: nr.panStatus || undefined,
      holderType: nr.holderType || undefined,
      aadhaarSeeded: typeof nr.aadhaarSeeded === 'boolean' ? nr.aadhaarSeeded : undefined,
      nameOnPan: row.full_legal_name || undefined,
      providerReference: `${row.provider_reference}:reused`,
      mode: 'SANDBOX',
    };
  } catch {
    return null;
  }
}

/** One live PAN check (PAN Basic by default), or the reusable earlier result. */
export async function livePanDetailed(db: any, participantId: number, pan: string): Promise<PanDetailedResult> {
  const reused = await findReusableLivePan(db, participantId, pan);
  if (reused) return reused;
  return new DeepvueIdentityProvider(client(), participantId).verifyPanDetailed(String(pan).trim().toUpperCase());
}

export interface LivePanMapped {
  status: 'SUCCESS' | 'INVALID_IDENTIFIER' | 'NAME_MISMATCH' | 'PROVIDER_UNAVAILABLE';
  registeredName: string;
  nameMatchScore: number;
  entityType: 'INDIVIDUAL' | 'COMPANY' | 'FIRM' | 'HUF' | 'TRUST' | 'OTHER';
  providerReference: string;
  staffReason?: string;
}

/**
 * Declared-name check on a live PAN result. Operative status / Aadhaar link are decided by the identity
 * step's own checks (PAN_OPERATIVE etc., which route to manual review), not here.
 */
export function mapLivePan(pan: string, declaredName: string, r: PanDetailedResult): LivePanMapped {
  const p = String(pan).trim().toUpperCase();
  const entityByChar: Record<string, LivePanMapped['entityType']> = { P: 'INDIVIDUAL', C: 'COMPANY', F: 'FIRM', H: 'HUF', T: 'TRUST' };
  const entityType = entityByChar[p.charAt(3)] || 'OTHER';
  if (r.status === 'UNAVAILABLE') {
    return { status: 'PROVIDER_UNAVAILABLE', registeredName: '', nameMatchScore: 0, entityType, providerReference: r.providerReference, staffReason: `Deepvue PAN check unavailable (${r.providerReference})` };
  }
  if (r.status === 'NOT_FOUND') {
    return { status: 'INVALID_IDENTIFIER', registeredName: '', nameMatchScore: 0, entityType, providerReference: r.providerReference, staffReason: 'PAN not found or not valid at the issuer' };
  }
  const registeredName = r.nameOnPan || '';
  if (!registeredName) {
    // No name returned: the identity step's checks decide (manual review); don't block on a missing field.
    return { status: 'SUCCESS', registeredName: '', nameMatchScore: 0, entityType, providerReference: r.providerReference, staffReason: 'Issuer returned no name on PAN; identity checks decide' };
  }
  const score = nameMatchScore(declaredName, registeredName);
  return {
    status: score >= LIVE_NAME_MATCH_MIN_SCORE ? 'SUCCESS' : 'NAME_MISMATCH',
    registeredName,
    nameMatchScore: score,
    entityType,
    providerReference: r.providerReference,
    staffReason: score >= LIVE_NAME_MATCH_MIN_SCORE ? undefined : `Name on PAN differs from the declared name (score ${score}, minimum ${LIVE_NAME_MATCH_MIN_SCORE})`,
  };
}

export interface LiveBankOutcome {
  status: 'SUCCESS' | 'NAME_MISMATCH' | 'INVALID_IFSC' | 'FAILED' | 'PROVIDER_UNAVAILABLE';
  accountNumberMasked: string;
  ifscCode: string;
  registeredAccountName: string;
  nameMatchScore: number;
  providerReference: string;
  staffReason?: string;
}

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** Live penny drop through Deepvue. Billed and never retried by the client. */
export async function liveBankCheck(p: { participantId?: number | null; accountNumber: string; ifsc: string; declaredName: string }): Promise<LiveBankOutcome> {
  const account = String(p.accountNumber || '').trim();
  const ifsc = String(p.ifsc || '').trim().toUpperCase();
  const masked = `XXXX-XXXX-${account.slice(-4)}`;
  const base = { accountNumberMasked: masked, ifscCode: ifsc, registeredAccountName: '', nameMatchScore: 0 };
  if (!IFSC.test(ifsc)) return { ...base, status: 'INVALID_IFSC', providerReference: 'DEEPVUE-PILOT:bank:not-called', staffReason: 'IFSC format is invalid' };
  if (!/^\d{6,20}$/.test(account)) return { ...base, status: 'FAILED', providerReference: 'DEEPVUE-PILOT:bank:not-called', staffReason: 'Account number format is invalid' };
  const ref = `DEEPVUE-PILOT:bank:${Date.now()}`;
  try {
    const r = await client().verifyBankAccount({
      accountNumber: account,
      ifsc,
      name: p.declaredName || undefined,
      // Onboarding and the verification dashboard capture BANK_VERIFICATION consent before this runs.
      consentRecorded: true,
      participantId: p.participantId ? String(p.participantId) : undefined,
    });
    if (r.status !== 'VERIFIED') {
      return { ...base, status: 'FAILED', providerReference: ref, staffReason: `Bank did not confirm the account${r.reason ? `: ${r.reason}` : ''}` };
    }
    const nameAtBank = r.nameAtBank || '';
    const score = nameAtBank ? nameMatchScore(p.declaredName, nameAtBank) : 0;
    if (!nameAtBank) {
      return { ...base, status: 'NAME_MISMATCH', providerReference: ref, staffReason: 'Bank confirmed the account but returned no account holder name' };
    }
    return {
      ...base,
      registeredAccountName: nameAtBank,
      nameMatchScore: score,
      status: score >= LIVE_NAME_MATCH_MIN_SCORE ? 'SUCCESS' : 'NAME_MISMATCH',
      providerReference: ref,
      staffReason: score >= LIVE_NAME_MATCH_MIN_SCORE ? undefined : `Account holder name differs from the declared name (score ${score}, minimum ${LIVE_NAME_MATCH_MIN_SCORE})`,
    };
  } catch (e) {
    return { ...base, status: 'PROVIDER_UNAVAILABLE', providerReference: ref, staffReason: staffReason(e) };
  }
}
