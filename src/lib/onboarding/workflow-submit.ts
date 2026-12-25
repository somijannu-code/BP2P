// =============================================================================
// Phase 82: onboarding submit when identity came from the Deepvue identity workflow.
// The workflow decision is authoritative for identity: submit never re-runs PAN / Aadhaar checks and never
// resets KYC. It still saves the details only the customer can give, captures consents, confirms a payout
// bank account, re-screens sanctions / PEP on the verified name and keeps maker-checker for any exception.
//   VERIFIED      → submit allowed; stays KYC_VERIFIED unless screening / EDD raises a case (→ EDD_PENDING).
//   UNDER_REVIEW  → submit allowed; the application keeps waiting for the KYC case.
//   IN_PROGRESS   → submit blocked until the identity check finishes.
//   FAILED        → submit blocked; the customer retries the identity check.
//   NONE          → no workflow run: the existing (non-workflow) submit path applies unchanged.
// =============================================================================

import { MakerCheckerEngine } from '../compliance/maker-checker';
import { VerificationService } from '../kyc/verification-service';
import { finalizeKycDecision, withCustomerLock } from './kyc-finalization';
import { assessAndSaveRisk } from '../compliance/customer-risk';
import type { IdentityVerificationOutcome, VerifiedIdentitySummary } from '../kyc/identity/identity-verification-service';
import { DeepvueWorkflowsClient, workflowsConfigFromEnv } from '../kyc/providers/deepvue/deepvue-workflows-client';
import {
  WorkflowIdentityState,
  WorkflowReportClient,
  adoptWorkflowBankAccount,
  authUserIdFor,
  verifiedBankCase,
  workflowIdentityState,
} from './workflow-identity';

type Db = any;

export const IDENTITY_IN_PROGRESS_MESSAGE =
  'IDENTITY_IN_PROGRESS: Your identity check is not finished yet. Finish it on the Verify identity page, then submit again.';
export const IDENTITY_RETRY_MESSAGE =
  'IDENTITY_RETRY_REQUIRED: Your identity check did not go through. Start it again from the Verify identity page, then submit.';

export type SubmitIdentity = { mode: 'LEGACY' } | { mode: 'WORKFLOW'; state: WorkflowIdentityState };

/** Decides the submit path; throws (blocks) when a workflow check is still running or failed. */
export async function resolveSubmitIdentity(db: Db, participantId: number): Promise<SubmitIdentity> {
  const state = await workflowIdentityState(db, participantId);
  if (state.state === 'NONE') return { mode: 'LEGACY' };
  if (state.state === 'IN_PROGRESS') throw new Error(IDENTITY_IN_PROGRESS_MESSAGE);
  if (state.state === 'FAILED') throw new Error(IDENTITY_RETRY_MESSAGE);
  return { mode: 'WORKFLOW', state };
}

/** Name / DOB the record must use: verified values win; typed values only when no verified record exists. */
export function resolveIdentityFields(
  state: WorkflowIdentityState,
  typed: { firstName?: string; lastName?: string; dateOfBirth?: string }
): { firstName: string; lastName: string; dateOfBirth: string; fullName: string } {
  if (state.verified) {
    const v = state.verified;
    return { firstName: v.firstName, lastName: v.lastName, dateOfBirth: v.dateOfBirth, fullName: v.fullLegalName };
  }
  const firstName = String(typed.firstName || '').trim();
  const lastName = String(typed.lastName || '').trim();
  const dateOfBirth = String(typed.dateOfBirth || '').trim();
  if (!firstName || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
    throw new Error('VALIDATION_ERROR: Please enter your name and date of birth as on your PAN.');
  }
  return { firstName, lastName, dateOfBirth, fullName: `${firstName} ${lastName}`.trim() };
}

/** Workflow report reader for submit-time bank adoption. Never a live client under test. */
export function defaultReportClient(): WorkflowReportClient | null {
  if (process.env.NODE_ENV === 'test') return null;
  try {
    return new DeepvueWorkflowsClient(workflowsConfigFromEnv(process.env, 'PILOT'));
  } catch {
    return null;
  }
}

export interface WorkflowBankInput {
  bankAccountNumber?: string;
  bankIfsc?: string;
}

/**
 * Payout / repayment account for the workflow path (call after BANK_VERIFICATION consent is captured):
 * an already verified account, else the workflow's own penny-dropped account (when its report gives the number),
 * else the account the customer enters — penny-dropped through the same KYC bank service against the verified name,
 * and, when the workflow report shows the last 4 digits, required to be that same account.
 */
export async function confirmWorkflowBank(
  db: Db,
  participantId: number,
  state: WorkflowIdentityState,
  verifiedName: string,
  input: WorkflowBankInput,
  client: WorkflowReportClient | null
): Promise<{ status: 'SUCCESS'; source: 'ALREADY_VERIFIED' | 'WORKFLOW' | 'CUSTOMER_ENTERED'; accountNumberMasked: string; ifscCode: string | null }> {
  const adoption = await adoptWorkflowBankAccount(db, participantId, client, state);
  if (adoption.status === 'ALREADY_VERIFIED') return { status: 'SUCCESS', source: 'ALREADY_VERIFIED', accountNumberMasked: adoption.maskedAccount, ifscCode: adoption.ifsc };
  if (adoption.status === 'ADOPTED') return { status: 'SUCCESS', source: 'WORKFLOW', accountNumberMasked: adoption.maskedAccount, ifscCode: adoption.ifsc };

  const account = String(input.bankAccountNumber || '').replace(/\s/g, '');
  const ifsc = String(input.bankIfsc || '').trim().toUpperCase();
  if (!/^\d{6,18}$/.test(account) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
    throw new Error('BANK_DETAILS_REQUIRED: Please enter the bank account and IFSC you verified during your identity check.');
  }
  if (adoption.reason === 'NUMBER_NOT_IN_REPORT' && adoption.maskedLast4 && account.slice(-4) !== adoption.maskedLast4) {
    throw new Error('BANK_ACCOUNT_MISMATCH: This is not the bank account you verified during your identity check. Enter that account.');
  }
  const authUserId = await authUserIdFor(db, participantId);
  if (!authUserId) throw new Error('AUTH_REQUIRED: Sign in again.');
  const saved = await VerificationService.initiateBankVerification({
    authUserId,
    participantId,
    accountNumber: account,
    ifscCode: ifsc,
    declaredName: verifiedName,
    clientDb: db,
  });
  if (saved.status !== 'VERIFIED') {
    throw new Error('BANK_NOT_VERIFIED: We could not confirm this bank account in your verified name. Check the account number and IFSC, or use an account in your own name.');
  }
  const now = await verifiedBankCase(db, authUserId);
  return { status: 'SUCCESS', source: 'CUSTOMER_ENTERED', accountNumberMasked: now?.maskedAccount || saved.inputIdentifierMasked || '', ifscCode: now?.ifsc ?? ifsc };
}

/** The workflow's identity outcome in the shape the finalisation rule expects (no new identity decision is made). */
export function workflowIdentityOutcome(state: WorkflowIdentityState): IdentityVerificationOutcome {
  const verified = state.state === 'VERIFIED';
  const identity: VerifiedIdentitySummary | undefined = state.verified
    ? {
        fullLegalName: state.verified.fullLegalName,
        dateOfBirth: state.verified.dateOfBirth,
        ageYears: ageOn(state.verified.dateOfBirth),
        gender: state.verified.gender || undefined,
        panMasked: '',
        source: state.verified.source === 'PAN_ONLY' ? 'PAN_ONLY' : 'AADHAAR_DIGILOCKER',
        mode: (process.env.FINANCIAL_ENVIRONMENT || 'sandbox').toLowerCase() === 'production' ? 'PRODUCTION' : 'SANDBOX',
      }
    : undefined;
  return {
    decision: verified ? 'AUTO_VERIFIED' : 'EXCEPTION',
    checks: [],
    exceptionReasons: verified ? [] : state.kycReasons.length ? state.kycReasons : ['WORKFLOW_UNDER_REVIEW'],
    identity,
    identityRecordWritten: false,
    decisionId: 0,
    panVerificationCaseStatus: null,
  };
}

function ageOn(dob: string, now = new Date()): number {
  const d = new Date(`${dob}T00:00:00Z`);
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) age--;
  return age;
}

/**
 * Finalisation for the workflow path. Never moves a verified or reviewed application backwards:
 * VERIFIED → the normal rule (stays verified when clean, EDD_PENDING + case otherwise);
 * UNDER_REVIEW in KYC_REVIEW_REQUIRED → the normal rule with the run's exception (stays in review, adds cases);
 * UNDER_REVIEW in an EDD / restricted state → only opens any new screening / EDD cases; status unchanged.
 */
export async function finalizeWorkflowSubmit(
  db: Db,
  args: {
    applicationId: number;
    participantId: number;
    state: WorkflowIdentityState;
    sanctions: { matchStatus: string; outcomeStatus?: string };
    pep: { matchStatus: string; outcomeStatus?: string };
    eddRequired?: boolean;
  }
): Promise<{ status: string; reviewReasons: string[] }> {
  const identity = workflowIdentityOutcome(args.state);
  const current = (await db.query('SELECT status FROM customer_onboarding_applications WHERE id = $1;', [args.applicationId])).rows[0]?.status;
  if (current === 'KYC_VERIFIED' || current === 'KYC_REVIEW_REQUIRED' || current === 'EDD_PENDING' || current === 'KYC_IN_PROGRESS') {
    const f = await finalizeKycDecision(
      { applicationId: args.applicationId, participantId: args.participantId, identity, sanctions: args.sanctions, pep: args.pep, eddRequired: args.eddRequired },
      db
    );
    return { status: f.status, reviewReasons: f.reviewReasons };
  }
  const reasons: string[] = [...identity.exceptionReasons];
  await withCustomerLock(db, args.participantId, async (tx) => {
    const open = async (caseType: any, reason: string, source: string) => {
      reasons.push(reason);
      const opened = await MakerCheckerEngine.openOrReuseCase({ participantId: args.participantId, caseType, priority: 'HIGH', reasons: [reason], source } as any, tx);
      if (!opened.created && caseType === 'SANCTIONS_POTENTIAL_MATCH') await MakerCheckerEngine.resetRecommendation(tx, opened.caseId, 'The customer was checked again after the recommendation');
    };
    if (args.sanctions.matchStatus !== 'NO_MATCH') await open('SANCTIONS_POTENTIAL_MATCH', `SANCTIONS_${args.sanctions.outcomeStatus || args.sanctions.matchStatus}`, 'AML_SCREENING');
    if (args.pep.matchStatus !== 'NO_MATCH') await open('PEP_EVALUATION', `PEP_${args.pep.outcomeStatus || args.pep.matchStatus}`, 'AML_SCREENING');
    const risk = await assessAndSaveRisk(tx, args.participantId);
    if (risk ? risk.eddWithoutMatches : args.eddRequired) await open('EDD_ONBOARDING', 'EDD_REQUIRED', 'RISK_ASSESSMENT');
  });
  return { status: String(current || 'KYC_REVIEW_REQUIRED'), reviewReasons: Array.from(new Set(reasons)) };
}
