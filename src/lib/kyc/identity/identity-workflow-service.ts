// =============================================================================
// Phase 68: hosted identity verification through a Deepvue workflow
// (Customer Onboarding: PAN → DigiLocker e-Aadhaar → selfie + liveness → face match → bank penny drop).
//
// - Only for participants the provider pilot allows (evaluateKycProviderPilot); financial ops stay sandbox.
// - reference_id carries no personal data: "bc-<participantId>-<random>".
// - Results are always re-read from Deepvue with our credentials (webhook bodies are not trusted).
// - Stored checks drop image/URL/base64 fields; the customer link is never stored (re-read when needed).
// - The outcome is evidence for the identity check; it does not by itself approve KYC.
// =============================================================================

import crypto from 'crypto';
import { needsNewVerification } from '@/lib/compliance/kyc-refresh';
import { PostgresConnectionManager } from '@/db/client';
import { ProviderError } from '@/lib/providers/provider-http';
import { evaluateKycProviderPilot } from '@/lib/kyc/providers/provider-pilot';
import {
  DeepvueWorkflowsClient,
  TERMINAL_RUN_STATUSES,
  WorkflowCheck,
  WorkflowRun,
  workflowsConfigFromEnv,
} from '@/lib/kyc/providers/deepvue/deepvue-workflows-client';
import { WorkflowKycProcessor, safeChecks } from '@/lib/kyc/identity/workflow-kyc-processor';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export type CustomerFacingState = 'NOT_STARTED' | 'ACTION_NEEDED' | 'IN_PROGRESS' | 'UNDER_REVIEW' | 'COMPLETED' | 'FAILED' | 'EXPIRED' | 'CANCELLED';

export interface IdentityWorkflowView {
  runId: string | null;
  state: CustomerFacingState;
  status: string | null;
  decision: string | null;
  errorCode: string | null;
  checks: { key: string; label: string; status: string }[];
  /** Fresh signed link to continue on Deepvue's hosted screens (only while the customer must act). */
  continueUrl: string | null;
  startedAt: string | null;
  completedAt: string | null;
  /** Phase 80: Bankscart's own identity decision for a completed run (null until processed). */
  kycDecision?: 'AUTO_VERIFIED' | 'EXCEPTION' | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Keeps a check's flat result fields, minus images, links and oversized blobs. */
/** Phase 80: stored check data keeps outcomes and scores only — never names, dates of birth or numbers. */
export function sanitizeChecks(checks: WorkflowCheck[] | undefined): WorkflowCheck[] {
  return safeChecks(checks);
}

export function customerState(run: Pick<WorkflowRun, 'status' | 'decision' | 'action_required'>): CustomerFacingState {
  const s = String(run.status || '').toLowerCase();
  if (s === 'expired') return 'EXPIRED';
  if (s === 'failed') return 'FAILED';
  if (s === 'cancelled') return 'CANCELLED';
  if (s === 'completed') return run.decision === 'review' ? 'UNDER_REVIEW' : 'COMPLETED';
  if (s === 'abandoned') return 'ACTION_NEEDED';
  if (run.action_required?.type === 'customer_input') return 'ACTION_NEEDED';
  if (run.action_required?.type === 'review' || run.decision === 'review') return 'UNDER_REVIEW';
  return 'IN_PROGRESS';
}

function workflowId(env: NodeJS.ProcessEnv = process.env): string {
  const id = (env.DEEPVUE_ONBOARDING_WORKFLOW_ID || '').trim();
  if (!UUID.test(id)) throw new ProviderError('WORKFLOW_NOT_CONFIGURED', 'IDENTITY_WORKFLOW_NOT_CONFIGURED: Online identity verification is not set up yet.');
  return id;
}

/** Deepvue only accepts https redirect URIs (also allowlisted on the tenant). */
export function returnUrl(role: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const base = (env.APP_BASE_URL || '').trim().replace(/\/$/, '');
  if (!/^https:\/\//.test(base)) return undefined;
  return `${base}/${role === 'LENDER' ? 'lender' : 'borrower'}/kyc?identity=returned`;
}

export function viewFromRun(run: WorkflowRun | null, kyc?: { decision?: string | null; processed?: boolean }): IdentityWorkflowView {
  if (!run) return { runId: null, state: 'NOT_STARTED', status: null, decision: null, errorCode: null, checks: [], continueUrl: null, startedAt: null, completedAt: null };
  let state = customerState(run);
  const kycDecision = kyc?.decision === 'AUTO_VERIFIED' || kyc?.decision === 'EXCEPTION' ? kyc.decision : null;
  // Phase 80: a completed run shows Bankscart's decision, not Deepvue's: verified, or under our review.
  if (String(run.status).toLowerCase() === 'completed') {
    state = kycDecision === 'AUTO_VERIFIED' ? 'COMPLETED' : kycDecision === 'EXCEPTION' ? 'UNDER_REVIEW' : 'IN_PROGRESS';
  }
  const url = run.action_required?.type === 'customer_input' && typeof run.action_required.url === 'string' && /^https:\/\//.test(run.action_required.url) ? run.action_required.url : null;
  return {
    runId: run.id,
    state,
    status: run.status,
    decision: run.decision ?? null,
    errorCode: run.error?.code ?? null,
    checks: (run.checks || []).map((c) => ({ key: c.key, label: c.label, status: c.status })),
    continueUrl: state === 'ACTION_NEEDED' ? url : null,
    kycDecision,
    startedAt: run.started_at ?? null,
    completedAt: run.completed_at ?? null,
  };
}

type Opts = { db?: any; client?: DeepvueWorkflowsClient };

export class IdentityWorkflowService {
  static client(): DeepvueWorkflowsClient {
    return new DeepvueWorkflowsClient(workflowsConfigFromEnv(process.env, 'PILOT'));
  }

  /** Same gate as the identity provider pilot (provider, environment, ack, credentials, audience). */
  static async assertAllowed(db: any, participantId: string): Promise<void> {
    const u = await db.query('SELECT email FROM auth_users WHERE participant_id = $1 LIMIT 1;', [participantId]);
    const decision = evaluateKycProviderPilot(process.env, u.rows[0]?.email || null);
    if (!decision.allowed || decision.provider !== 'deepvue') {
      throw new ProviderError('PILOT_NOT_ALLOWED', 'IDENTITY_WORKFLOW_UNAVAILABLE: Online identity verification is not available for this account yet.');
    }
  }

  private static async insert(db: any, run: WorkflowRun, participantId: string, authUserId: number): Promise<void> {
    await db.query(
      `INSERT INTO identity_workflow_runs (participant_id, auth_user_id, workflow_id, run_id, reference_id, status, decision, error_code, error_check,
                                           customer_link_present, checks, started_at, completed_at, last_synced_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, CURRENT_TIMESTAMP)
       ON CONFLICT (run_id) DO NOTHING;`,
      [participantId, authUserId, run.workflow_id, run.id, run.reference_id, run.status, run.decision ?? null, run.error?.code ?? null, run.error?.check ?? null,
        Boolean(run.action_required?.url), JSON.stringify(sanitizeChecks(run.checks)), run.started_at ?? null, run.completed_at ?? null]
    );
  }

  private static async update(db: any, run: WorkflowRun): Promise<void> {
    const checks = sanitizeChecks(run.checks);
    await db.query(
      `UPDATE identity_workflow_runs SET status = $2, decision = $3, error_code = $4, error_check = $5, customer_link_present = $6,
              checks = CASE WHEN $7::int > 0 THEN $8::jsonb ELSE checks END,
              completed_at = $9, last_synced_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE run_id = $1;`,
      [run.id, run.status, run.decision ?? null, run.error?.code ?? null, run.error?.check ?? null, Boolean(run.action_required?.url),
        checks.length, JSON.stringify(checks), run.completed_at ?? null]
    );
  }

  /** Re-reads a run we started from Deepvue and stores its latest state. Runs we did not start are ignored. */
  static async refresh(runId: string, opts: Opts = {}): Promise<WorkflowRun | null> {
    if (!UUID.test(runId)) return null;
    const db = opts.db || (await PostgresConnectionManager.getClient());
    const known = await db.query('SELECT participant_id FROM identity_workflow_runs WHERE run_id = $1;', [runId]);
    if (known.rows.length === 0) return null;
    const run = await (opts.client || this.client()).getRun(runId, String(known.rows[0].participant_id));
    if (run?.id !== runId) throw new ProviderError('DEEPVUE_BAD_RESPONSE', 'run response does not match the requested run');
    await this.update(db, run);
    if (String(run.status).toLowerCase() === 'completed') await this.processQuietly(runId, db, opts.client, run);
    return run;
  }

  /**
   * Phase 80: turn a completed run into the KYC decision (once; safe under concurrent poll + webhook).
   * Failures are logged and retried on the next sync; they never break the customer's page.
   */
  static async processQuietly(runId: string, db: any, client?: DeepvueWorkflowsClient, run?: WorkflowRun): Promise<void> {
    try {
      await WorkflowKycProcessor.process(runId, { db, client: client || this.client(), run });
    } catch (err) {
      StructuredLogger.warn('Identity workflow KYC processing deferred', {
        runId,
        errorCode: err instanceof ProviderError ? err.code : 'PROCESSING_FAILED',
      });
    }
  }

  private static async kycOf(db: any, runId: string): Promise<{ decision: string | null; processed: boolean }> {
    const r = await db.query('SELECT to_jsonb(r) AS j FROM identity_workflow_runs r WHERE run_id = $1;', [runId]);
    const j = r.rows[0]?.j || {};
    return { decision: j.kyc_decision ?? null, processed: Boolean(j.kyc_processed_at) };
  }

  /** Latest run for a participant, refreshed from Deepvue while it is not terminal. */
  static async current(participantId: string, opts: Opts = {}): Promise<IdentityWorkflowView> {
    const db = opts.db || (await PostgresConnectionManager.getClient());
    const row = (await db.query('SELECT * FROM identity_workflow_runs WHERE participant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1;', [participantId])).rows[0];
    if (!row) return viewFromRun(null);
    if (TERMINAL_RUN_STATUSES.has(row.status)) {
      if (row.status === 'completed' && !row.kyc_processed_at) await this.processQuietly(row.run_id, db, opts.client);
      // Phase 93: a verified customer whose details changed since starts again. A new run ends this by verifying them.
      else if (row.status === 'completed' && (await needsNewVerification(db, participantId))) return viewFromRun(null);
      const fresh = (await db.query('SELECT checks FROM identity_workflow_runs WHERE run_id = $1;', [row.run_id])).rows[0];
      return viewFromRun(
        {
          id: row.run_id, workflow_id: row.workflow_id, reference_id: row.reference_id, status: row.status, decision: row.decision,
          error: row.error_code ? { code: row.error_code, message: '' } : null, action_required: null,
          checks: Array.isArray(fresh?.checks) ? fresh.checks : [], started_at: row.started_at, completed_at: row.completed_at,
        },
        await this.kycOf(db, row.run_id)
      );
    }
    const run = await this.refresh(row.run_id, { ...opts, db });
    return viewFromRun(run, run ? await this.kycOf(db, row.run_id) : undefined);
  }

  /** Starts (or resumes) the hosted journey for a signed-in customer. */
  static async startOrResume(ctx: { participantId: string; authUserId: number; role: string }, opts: Opts = {}): Promise<IdentityWorkflowView> {
    const db = opts.db || (await PostgresConnectionManager.getClient());
    await this.assertAllowed(db, ctx.participantId);
    const wf = workflowId();
    const existing = await this.current(ctx.participantId, { ...opts, db });
    if (existing.state === 'ACTION_NEEDED' && existing.continueUrl) return existing;
    if (existing.state === 'IN_PROGRESS' || existing.state === 'UNDER_REVIEW' || existing.state === 'COMPLETED') return existing;
    const client = opts.client || this.client();
    const run = await client.startRun({
      workflowId: wf,
      referenceId: `bc-${ctx.participantId}-${crypto.randomBytes(4).toString('hex')}`,
      redirectUri: returnUrl(ctx.role),
      participantId: ctx.participantId,
    });
    await this.insert(db, run, ctx.participantId, ctx.authUserId);
    if (!run.action_required?.url && !TERMINAL_RUN_STATUSES.has(run.status)) {
      // The start call can return before the link is ready; one read fetches it.
      const again = await client.getRun(run.id, ctx.participantId);
      await this.update(db, again);
      return viewFromRun(again);
    }
    return viewFromRun(run);
  }

  /** Webhook: never trusts the body — only takes a run id from it and re-reads that run from Deepvue. */
  static async handleWebhook(body: unknown, opts: Opts = {}): Promise<{ refreshed: boolean }> {
    const b: any = body && typeof body === 'object' ? body : {};
    const candidates = [b.run_id, b.id, b.run?.id, b.data?.id, b.data?.run_id].filter((v) => typeof v === 'string' && UUID.test(v));
    for (const id of candidates) {
      if (await this.refresh(id, opts)) return { refreshed: true };
    }
    return { refreshed: false };
  }

  /** Staff view: recent runs with their check outcomes (no links, no images). */
  static async recentForStaff(limit = 50, db?: any): Promise<any[]> {
    const d = db || (await PostgresConnectionManager.getClient());
    // to_jsonb keeps this working before migration 067 (Phase 80 KYC columns) is applied.
    const r = await d.query(
      `SELECT to_jsonb(r) AS j FROM identity_workflow_runs r ORDER BY created_at DESC, id DESC LIMIT $1;`,
      [Math.min(Math.max(limit, 1), 200)]
    );
    return r.rows.map(({ j }: any) => ({
      run_id: j.run_id,
      participant_id: String(j.participant_id),
      status: j.status,
      decision: j.decision,
      error_code: j.error_code,
      error_check: j.error_check,
      checks: sanitizeChecks(Array.isArray(j.checks) ? j.checks : []),
      started_at: j.started_at,
      completed_at: j.completed_at,
      last_synced_at: j.last_synced_at,
      kyc_decision: j.kyc_decision ?? null,
      kyc_reasons: Array.isArray(j.kyc_reasons) ? j.kyc_reasons : [],
      kyc_check_results: Array.isArray(j.kyc_check_results)
        ? j.kyc_check_results.map((c: any) => ({ id: c.id, outcome: c.outcome, reasonCode: c.reasonCode ?? null, detail: c.detail }))
        : [],
      kyc_processed_at: j.kyc_processed_at ?? null,
      kyc_error: j.kyc_error ?? null,
    }));
  }
}
