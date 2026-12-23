// =============================================================================
// Phase 82: the customer's whole onboarding as one journey — Account → Identity → Details → Done.
// Identity is the Deepvue workflow when it is configured for this account (or the customer already used it);
// otherwise the existing in-wizard identity step. The wizard reads this to skip what is already verified.
// Returns no PAN, Aadhaar or full account number — only the verified name / DOB the customer sees anyway
// and a masked account.
// =============================================================================

import { ConsentManagementService } from '../consent/manager';
import { evaluateKycProviderPilot } from '../kyc/providers/provider-pilot';
import {
  WorkflowIdentityStateName,
  WorkflowReportClient,
  adoptWorkflowBankAccount,
  authUserIdFor,
  verifiedBankCase,
  workflowIdentityState,
  workflowJourneyConfigured,
} from './workflow-identity';

type Db = any;
export type JourneyStepKey = 'ACCOUNT' | 'IDENTITY' | 'DETAILS' | 'DONE';
export type JourneyStepState = 'DONE' | 'CURRENT' | 'WAITING' | 'ACTION_NEEDED' | 'UPCOMING';
export type JourneyNext = 'VERIFY_IDENTITY' | 'RETRY_IDENTITY' | 'ENTER_DETAILS' | 'WAIT_FOR_REVIEW' | 'DONE';

export interface OnboardingJourney {
  role: 'BORROWER' | 'LENDER';
  mode: 'WORKFLOW' | 'LEGACY';
  steps: { key: JourneyStepKey; state: JourneyStepState }[];
  next: JourneyNext;
  identity: {
    state: WorkflowIdentityStateName;
    verified: { firstName: string; lastName: string; dateOfBirth: string; source: string } | null;
  };
  bank: { status: 'VERIFIED' | 'NEEDED'; maskedAccount: string | null; ifsc: string | null; fromIdentityCheck: boolean; mustMatchLast4: string | null };
  detailsSubmitted: boolean;
}

/** Whether this signed-in customer would be sent through the hosted identity workflow (same gate as starting a run). */
export async function workflowAvailableFor(db: Db, participantId: number | string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  if (!workflowJourneyConfigured(env)) return false;
  const u = await db.query('SELECT email FROM auth_users WHERE participant_id = $1 LIMIT 1;', [String(participantId)]);
  const d = evaluateKycProviderPilot(env, u.rows[0]?.email || null);
  return Boolean(d.allowed && d.provider === 'deepvue');
}

export async function onboardingJourney(
  db: Db,
  participantId: number | string,
  role: 'BORROWER' | 'LENDER',
  opts: { workflowAvailable: boolean; client: WorkflowReportClient | null }
): Promise<OnboardingJourney> {
  const pid = Number(participantId);
  const id = await workflowIdentityState(db, pid);
  const mode: 'WORKFLOW' | 'LEGACY' = id.state !== 'NONE' || opts.workflowAvailable ? 'WORKFLOW' : 'LEGACY';
  // Consent that is only captured by the details (wizard) submit.
  const detailsSubmitted = await ConsentManagementService.isConsentActive(pid, role === 'LENDER' ? 'LENDER_MODEL_A_DECLARATION' : 'BUREAU_INQUIRY', db);

  // Bank: adopt the workflow's penny-dropped account when possible (best effort, idempotent).
  let mustMatchLast4: string | null = null;
  if (mode === 'WORKFLOW' && (id.state === 'VERIFIED' || id.state === 'UNDER_REVIEW')) {
    try {
      const a = await adoptWorkflowBankAccount(db, pid, opts.client, id);
      if (a.status === 'NOT_AVAILABLE') mustMatchLast4 = a.maskedLast4 ?? null;
    } catch {
      // The customer is simply asked for the account; nothing is lost.
    }
  }
  const authUserId = await authUserIdFor(db, pid);
  const bankCase = authUserId ? await verifiedBankCase(db, authUserId) : null;

  const appStatus = id.applicationStatus;
  const kycDone = appStatus === 'KYC_VERIFIED';
  let identityStep: JourneyStepState;
  let detailsStep: JourneyStepState;
  let doneStep: JourneyStepState;
  let next: JourneyNext;

  if (mode === 'LEGACY') {
    // Identity is collected inside the details wizard.
    identityStep = detailsSubmitted ? (kycDone ? 'DONE' : 'WAITING') : 'CURRENT';
    detailsStep = detailsSubmitted ? 'DONE' : 'CURRENT';
  } else {
    identityStep =
      id.state === 'VERIFIED' ? 'DONE' : id.state === 'UNDER_REVIEW' ? 'WAITING' : id.state === 'FAILED' ? 'ACTION_NEEDED' : 'CURRENT';
    const identityAllowsDetails = id.state === 'VERIFIED' || id.state === 'UNDER_REVIEW';
    detailsStep = detailsSubmitted ? 'DONE' : identityAllowsDetails ? 'CURRENT' : 'UPCOMING';
  }
  doneStep = detailsSubmitted && kycDone ? 'DONE' : detailsSubmitted ? 'WAITING' : 'UPCOMING';

  // A customer whose KYC is already verified (by any route, including the officer review used before the
  // Deepvue journey existed) is never sent back to verify their identity again.
  if (kycDone && detailsSubmitted) next = 'DONE';
  else if (mode === 'WORKFLOW' && id.state === 'FAILED') next = 'RETRY_IDENTITY';
  else if (mode === 'WORKFLOW' && !kycDone && (id.state === 'NONE' || id.state === 'IN_PROGRESS')) next = 'VERIFY_IDENTITY';
  else if (!detailsSubmitted) next = 'ENTER_DETAILS';
  else next = kycDone ? 'DONE' : 'WAIT_FOR_REVIEW';
  if (doneStep === 'DONE') {
    identityStep = 'DONE';
  }

  return {
    role,
    mode,
    steps: [
      { key: 'ACCOUNT', state: 'DONE' },
      { key: 'IDENTITY', state: identityStep },
      { key: 'DETAILS', state: detailsStep },
      { key: 'DONE', state: doneStep },
    ],
    next,
    identity: {
      state: id.state,
      verified: id.verified ? { firstName: id.verified.firstName, lastName: id.verified.lastName, dateOfBirth: id.verified.dateOfBirth, source: id.verified.source } : null,
    },
    bank: {
      status: bankCase ? 'VERIFIED' : 'NEEDED',
      maskedAccount: bankCase?.maskedAccount ?? null,
      ifsc: bankCase?.ifsc ?? null,
      fromIdentityCheck: Boolean(bankCase && bankCase.providerName === 'DEEPVUE_WORKFLOW'),
      mustMatchLast4: bankCase ? null : mustMatchLast4,
    },
    detailsSubmitted,
  };
}
