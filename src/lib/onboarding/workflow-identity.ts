// =============================================================================
// Phase 82: one onboarding journey.
// The Deepvue identity workflow (PAN → DigiLocker Aadhaar → selfie → bank penny drop) is the identity
// step; the onboarding wizard only asks what the workflow cannot give. This module answers:
//   - where the customer's identity check stands (from identity_workflow_runs + the application),
//   - which verified details the wizard must show read-only (name, date of birth),
//   - whether the workflow's penny-dropped bank account can become the payout/repayment account.
// PRIVACY: no PAN, Aadhaar or account number is ever logged or returned in clear; account numbers are
// stored only encrypted + blind-indexed + masked, exactly like KycVerificationService bank cases.
// =============================================================================

import { SecurityCrypto } from '@/lib/security/crypto';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { TERMINAL_RUN_STATUSES } from '@/lib/kyc/providers/deepvue/deepvue-workflows-client';

type Db = any;

export type WorkflowIdentityStateName = 'NONE' | 'IN_PROGRESS' | 'VERIFIED' | 'UNDER_REVIEW' | 'FAILED';

export interface WorkflowIdentityState {
  state: WorkflowIdentityStateName;
  /** Run whose outcome decides the identity step (latest processed run, else the latest run). */
  runId: string | null;
  kycDecision: 'AUTO_VERIFIED' | 'EXCEPTION' | null;
  kycReasons: string[];
  applicationStatus: string | null;
  /** Verified identity (only when the PAN-backed identity record exists). */
  verified: { fullLegalName: string; firstName: string; lastName: string; dateOfBirth: string; gender: string | null; source: string } | null;
  /** The workflow's own bank checks passed (penny drop + name match against the verified name). */
  bankChecksPassed: boolean;
}

/** Workflow-first journey applies when Deepvue is the KYC provider and a valid workflow id is configured. */
export function workflowJourneyConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  const id = (env.DEEPVUE_ONBOARDING_WORKFLOW_ID || '').trim();
  return (env.KYC_PROVIDER || '').trim().toLowerCase() === 'deepvue' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

const isoDate = (v: unknown): string | null => {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

export function splitLegalName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: parts[0] || '', lastName: '' };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] };
}

function checkPassed(results: unknown, id: string): boolean {
  return Array.isArray(results) && results.some((c: any) => c && c.id === id && c.outcome === 'PASS');
}

export async function workflowIdentityState(db: Db, participantId: number | string): Promise<WorkflowIdentityState> {
  const pid = String(participantId);
  const runs = (
    await db.query(
      `SELECT run_id, status, kyc_processed_at, kyc_decision, kyc_reasons, kyc_check_results
         FROM identity_workflow_runs WHERE participant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 20;`,
      [pid]
    )
  ).rows;
  const app = (
    await db.query(
      `SELECT status FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;`,
      [pid]
    )
  ).rows[0];
  const applicationStatus: string | null = app?.status ?? null;
  const base: WorkflowIdentityState = {
    state: 'NONE', runId: null, kycDecision: null, kycReasons: [], applicationStatus, verified: null, bankChecksPassed: false,
  };
  if (runs.length === 0) return base;

  const processed = runs.find((r: any) => r.kyc_processed_at);
  if (!processed) {
    const latest = runs[0];
    const s = String(latest.status || '').toLowerCase();
    // completed-but-not-yet-processed is still "checking"; any other terminal state needs a retry.
    const failed = TERMINAL_RUN_STATUSES.has(s) && s !== 'completed';
    return { ...base, state: failed ? 'FAILED' : 'IN_PROGRESS', runId: latest.run_id };
  }

  const rec = (
    await db.query(
      `SELECT full_legal_name, date_of_birth, gender, identity_source FROM identity_records WHERE participant_id = $1 LIMIT 1;`,
      [pid]
    )
  ).rows[0];
  const dob = isoDate(rec?.date_of_birth);
  const verified =
    rec?.full_legal_name && dob
      ? { fullLegalName: String(rec.full_legal_name), ...splitLegalName(String(rec.full_legal_name)), dateOfBirth: dob, gender: rec.gender ?? null, source: String(rec.identity_source || '') }
      : null;

  const decision = processed.kyc_decision === 'AUTO_VERIFIED' || processed.kyc_decision === 'EXCEPTION' ? processed.kyc_decision : null;
  let state: WorkflowIdentityStateName;
  if (applicationStatus === 'KYC_REJECTED') state = 'FAILED';
  // Staff approval of a review case supersedes the run's exception; a clean run is verified once the application is.
  else if (applicationStatus === 'KYC_VERIFIED') state = 'VERIFIED';
  else state = 'UNDER_REVIEW';

  return {
    ...base,
    state,
    runId: processed.run_id,
    kycDecision: decision,
    kycReasons: Array.isArray(processed.kyc_reasons) ? processed.kyc_reasons.map(String) : [],
    verified,
    bankChecksPassed: checkPassed(processed.kyc_check_results, 'BANK_ACCOUNT_VERIFIED') && checkPassed(processed.kyc_check_results, 'BANK_NAME_MATCH'),
  };
}

// -----------------------------------------------------------------------------------------------
// Bank account from the workflow's report (collect-bank card: account number + IFSC)
// -----------------------------------------------------------------------------------------------

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT = /^\d{6,18}$/;

function entryValue(e: any): string | null {
  for (const k of ['value', 'display_value', 'displayValue', 'text']) {
    const v = e?.[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return null;
}

/**
 * Pulls the account number and IFSC from GET /v1/runs/{id}?view=report. Returns the last 4 digits when the report
 * only shows a masked number (used to check that a customer-entered account is the one the workflow verified).
 */
export function bankFromReport(report: any): { accountNumber: string | null; ifsc: string | null; maskedLast4: string | null } {
  const out = { accountNumber: null as string | null, ifsc: null as string | null, maskedLast4: null as string | null };
  const sections = Array.isArray(report?.sections) ? report.sections : Array.isArray(report?.data?.sections) ? report.data.sections : [];
  for (const s of sections) {
    for (const card of Array.isArray(s?.cards) ? s.cards : []) {
      if (card?.node_id !== 'n_collect_bank') continue;
      for (const e of Array.isArray(card.entries) ? card.entries : []) {
        const label = String(e?.label || '').toLowerCase();
        const v = entryValue(e);
        if (!v) continue;
        if (label.includes('account') && label.includes('number')) {
          const compact = v.replace(/[\s-]/g, '');
          if (ACCOUNT.test(compact)) out.accountNumber = compact;
          else {
            const tail = compact.match(/(\d{4})$/);
            if (tail && /[xX*•]/.test(compact)) out.maskedLast4 = tail[1];
          }
        } else if (label.includes('ifsc')) {
          const up = v.toUpperCase().replace(/\s/g, '');
          if (IFSC.test(up)) out.ifsc = up;
        }
      }
    }
  }
  if (out.accountNumber) out.maskedLast4 = out.accountNumber.slice(-4);
  return out;
}

export interface WorkflowReportClient {
  getRunReport(runId: string): Promise<any>;
}

export type BankAdoption =
  | { status: 'ALREADY_VERIFIED'; maskedAccount: string; ifsc: string | null }
  | { status: 'ADOPTED'; maskedAccount: string; ifsc: string }
  | { status: 'NOT_AVAILABLE'; reason: 'NO_PROCESSED_RUN' | 'BANK_CHECKS_NOT_PASSED' | 'NUMBER_NOT_IN_REPORT' | 'REPORT_UNAVAILABLE' | 'NO_LOGIN'; maskedLast4?: string | null };

export async function verifiedBankCase(db: Db, authUserId: number): Promise<{ maskedAccount: string; ifsc: string | null; providerName: string; workflowRunId: string | null } | null> {
  const r = (
    await db.query(
      `SELECT input_identifier_masked, normalized_result, provider_name FROM verification_cases
        WHERE auth_user_id = $1 AND verification_type = 'BANK_ACCOUNT' AND status = 'VERIFIED' LIMIT 1;`,
      [authUserId]
    )
  ).rows[0];
  if (!r) return null;
  let nr: any = r.normalized_result;
  if (typeof nr === 'string') {
    try { nr = JSON.parse(nr); } catch { nr = {}; }
  }
  return { maskedAccount: String(r.input_identifier_masked || ''), ifsc: nr?.ifscCode ?? null, providerName: String(r.provider_name || ''), workflowRunId: nr?.workflowRunId ?? null };
}

export async function authUserIdFor(db: Db, participantId: number | string): Promise<number | null> {
  const r = (await db.query('SELECT id FROM auth_users WHERE participant_id = $1 ORDER BY id LIMIT 1;', [String(participantId)])).rows[0];
  return r ? Number(r.id) : null;
}

/**
 * Makes the workflow's penny-dropped account the payout/repayment account, when — and only when — the report
 * returns the full account number and IFSC and the workflow's penny drop + name match passed.
 * Idempotent; never downgrades or replaces an already verified bank account.
 */
export async function adoptWorkflowBankAccount(
  db: Db,
  participantId: number | string,
  client: WorkflowReportClient | null,
  idState?: WorkflowIdentityState
): Promise<BankAdoption> {
  const authUserId = await authUserIdFor(db, participantId);
  if (!authUserId) return { status: 'NOT_AVAILABLE', reason: 'NO_LOGIN' };
  const existing = await verifiedBankCase(db, authUserId);
  if (existing) return { status: 'ALREADY_VERIFIED', maskedAccount: existing.maskedAccount, ifsc: existing.ifsc };

  const st = idState || (await workflowIdentityState(db, participantId));
  if (!st.runId || (st.state !== 'VERIFIED' && st.state !== 'UNDER_REVIEW')) return { status: 'NOT_AVAILABLE', reason: 'NO_PROCESSED_RUN' };
  if (!st.bankChecksPassed) return { status: 'NOT_AVAILABLE', reason: 'BANK_CHECKS_NOT_PASSED' };
  if (!client) return { status: 'NOT_AVAILABLE', reason: 'REPORT_UNAVAILABLE' };

  let bank: ReturnType<typeof bankFromReport>;
  try {
    bank = bankFromReport(await client.getRunReport(st.runId));
  } catch {
    StructuredLogger.warn('Workflow bank adoption deferred: report unavailable', { runId: st.runId });
    return { status: 'NOT_AVAILABLE', reason: 'REPORT_UNAVAILABLE' };
  }
  if (!bank.accountNumber || !bank.ifsc) return { status: 'NOT_AVAILABLE', reason: 'NUMBER_NOT_IN_REPORT', maskedLast4: bank.maskedLast4 };

  const masked = `XXXX-XXXX-${bank.accountNumber.slice(-4)}`;
  const name = st.verified?.fullLegalName || '';
  const normalized = {
    providerName: 'DEEPVUE_WORKFLOW',
    providerReferenceId: st.runId,
    status: 'SUCCESS',
    isSimulated: false,
    disclaimer: 'Verified by penny drop inside the Deepvue identity workflow.',
    timestamp: new Date().toISOString(),
    accountNumberMasked: masked,
    ifscCode: bank.ifsc,
    declaredHolderName: name,
    registeredAccountName: name,
    nameMatchScore: 100,
    verifiedBy: 'PENNY_DROP',
    workflowRunId: st.runId,
  };
  const encrypted = SecurityCrypto.encrypt(bank.accountNumber);
  await db.query(
    `INSERT INTO verification_cases (
       auth_user_id, participant_id, verification_type, provider_name, provider_reference, status, input_identifier_masked,
       blind_index, encrypted_data, match_score, retry_count, review_status, normalized_result, error_code, is_simulated,
       updated_at, completed_at)
     VALUES ($1, $2, 'BANK_ACCOUNT', 'DEEPVUE_WORKFLOW', $3, 'VERIFIED', $4, $5, $6, 100, 0, 'NOT_REQUIRED', $7, NULL, FALSE,
             CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET
       provider_name = EXCLUDED.provider_name, provider_reference = EXCLUDED.provider_reference, status = 'VERIFIED',
       input_identifier_masked = EXCLUDED.input_identifier_masked, blind_index = EXCLUDED.blind_index,
       encrypted_data = EXCLUDED.encrypted_data, match_score = EXCLUDED.match_score, review_status = 'NOT_REQUIRED',
       normalized_result = EXCLUDED.normalized_result, error_code = NULL, is_simulated = FALSE,
       updated_at = CURRENT_TIMESTAMP, completed_at = CURRENT_TIMESTAMP
     WHERE verification_cases.status <> 'VERIFIED';`,
    [authUserId, Number(participantId), st.runId, masked, SecurityCrypto.generateBlindIndex(bank.accountNumber), JSON.stringify(encrypted), JSON.stringify(normalized)]
  );
  await db.query(
    `INSERT INTO bank_verification_requests
       (participant_id, account_number_masked, ifsc_code, declared_holder_name, provider_name, provider_reference_id,
        penny_drop_status, penny_drop_utr, registered_account_name, name_match_score)
     VALUES ($1, $2, $3, $4, 'DEEPVUE_WORKFLOW', $5, 'SUCCESS', NULL, $4, 100);`,
    [Number(participantId), masked, bank.ifsc, name, st.runId]
  );
  StructuredLogger.audit('WORKFLOW_BANK_ACCOUNT_ADOPTED', String(participantId), 'verification_cases', 'SUCCESS', { runId: st.runId, accountLast4Masked: masked });
  return { status: 'ADOPTED', maskedAccount: masked, ifsc: bank.ifsc };
}
