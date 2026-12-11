// =============================================================================
// Deepvue Workflows API /v1 client (Phase 68).
// Source: "Verification Workflows API /v1 Reference" (Deepvue, Aug 2026), sent by Deepvue 11 Dec 2026.
//   Base https://api.deepvue.link · headers client-id + x-api-key (server-side only).
//   GET  /v1/workflows/{id}            WorkflowDetail (steps[]: every check key a run may return)
//   POST /v1/workflows/{id}/runs       { reference_id, input?, redirect_uri? } -> 202 Run (+action_required.url)
//   GET  /v1/runs/{id}                 Run with checks[] (key, label, status, data)
//   GET  /v1/runs/{id}?view=report     verification report as JSON
//   POST /v1/runs/{id}/cancel
// Starting a run is never retried (could create two runs). Reads retry unbilled failures.
// =============================================================================

import { callProvider, ProviderCallMode, ProviderError } from '@/lib/providers/provider-http';

export const RUN_STATUSES = ['in_progress', 'abandoned', 'completed', 'failed', 'expired', 'cancelled', 'waiting', 'running'] as const;
export const TERMINAL_RUN_STATUSES = new Set(['completed', 'failed', 'expired', 'cancelled']);

export interface WorkflowCheck {
  key: string;
  label: string;
  status: 'pending' | 'running' | 'passed' | 'failed' | string;
  data?: Record<string, unknown>;
}

export interface WorkflowRun {
  id: string;
  workflow_id: string;
  reference_id: string;
  status: string;
  started_at?: string;
  completed_at?: string | null;
  action_required: { type: 'customer_input' | 'review' | string; signal_name?: string; url?: string } | null;
  error: { code: string; check?: string; message: string } | null;
  checks?: WorkflowCheck[];
  decision?: 'review' | 'approve' | 'reject' | null;
  resolved_at?: string | null;
}

export interface WorkflowsConfig {
  baseUrl: string;
  clientId: string;
  apiKey: string;
  mode: ProviderCallMode;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function workflowsConfigFromEnv(env: NodeJS.ProcessEnv = process.env, mode: ProviderCallMode = 'PILOT'): WorkflowsConfig {
  const clientId = (env.DEEPVUE_CLIENT_ID || '').trim();
  const apiKey = (env.DEEPVUE_CLIENT_SECRET || '').trim();
  if (!clientId || !apiKey) throw new ProviderError('DEEPVUE_NOT_CONFIGURED', 'DEEPVUE_CLIENT_ID and DEEPVUE_CLIENT_SECRET are required');
  const baseUrl = (env.DEEPVUE_WORKFLOWS_BASE_URL || 'https://api.deepvue.link').replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9.-]+\.deepvue\.(link|tech|ai)$/.test(baseUrl)) throw new ProviderError('DEEPVUE_BAD_BASE_URL', 'DEEPVUE_WORKFLOWS_BASE_URL must be an https Deepvue host');
  return { baseUrl, clientId, apiKey, mode };
}

export class DeepvueWorkflowsClient {
  constructor(private readonly cfg: WorkflowsConfig) {}

  private headers(json = false): Record<string, string> {
    return { 'client-id': this.cfg.clientId, 'x-api-key': this.cfg.apiKey, ...(json ? { 'Content-Type': 'application/json' } : {}) };
  }

  private static id(v: string, what: string) {
    if (!UUID.test(v)) throw new ProviderError('INVALID_INPUT', `${what} must be a UUID`);
    return v;
  }

  async getWorkflow(workflowId: string): Promise<{ id: string; name: string; published: boolean; steps: { key: string; label: string }[] }> {
    const r = await callProvider({
      provider: 'DEEPVUE', operation: 'WF_GET_WORKFLOW', method: 'GET',
      url: `${this.cfg.baseUrl}/v1/workflows/${DeepvueWorkflowsClient.id(workflowId, 'workflow id')}`,
      headers: this.headers(), idempotent: true, backoffBaseMs: 1000, mode: this.cfg.mode,
    });
    return r.json;
  }

  /** Starts one run. Never retried. referenceId must carry no personal data. */
  async startRun(p: { workflowId: string; referenceId: string; redirectUri?: string; input?: Record<string, string>; participantId?: string }): Promise<WorkflowRun> {
    if (!/^[A-Za-z0-9_-]{3,100}$/.test(p.referenceId)) throw new ProviderError('INVALID_INPUT', 'reference id must be 3-100 letters, digits, _ or -');
    if (p.redirectUri !== undefined && !/^https:\/\//.test(p.redirectUri)) throw new ProviderError('INVALID_INPUT', 'redirect_uri must be https');
    const body: Record<string, unknown> = { reference_id: p.referenceId };
    if (p.input && Object.keys(p.input).length) body.input = p.input;
    if (p.redirectUri) body.redirect_uri = p.redirectUri;
    const r = await callProvider({
      provider: 'DEEPVUE', operation: 'WF_START_RUN', method: 'POST',
      url: `${this.cfg.baseUrl}/v1/workflows/${DeepvueWorkflowsClient.id(p.workflowId, 'workflow id')}/runs`,
      headers: this.headers(true), body: JSON.stringify(body), idempotent: false, mode: this.cfg.mode,
      participantId: p.participantId, timeoutMs: 30_000,
    });
    if (!r.json?.id || !UUID.test(String(r.json.id))) throw new ProviderError('DEEPVUE_BAD_RESPONSE', 'start run returned no run id');
    return r.json as WorkflowRun;
  }

  async getRun(runId: string, participantId?: string): Promise<WorkflowRun> {
    const r = await callProvider({
      provider: 'DEEPVUE', operation: 'WF_GET_RUN', method: 'GET',
      url: `${this.cfg.baseUrl}/v1/runs/${DeepvueWorkflowsClient.id(runId, 'run id')}`,
      headers: this.headers(), idempotent: true, backoffBaseMs: 1000, mode: this.cfg.mode, participantId,
    });
    return r.json as WorkflowRun;
  }

  async getRunReport(runId: string): Promise<any> {
    const r = await callProvider({
      provider: 'DEEPVUE', operation: 'WF_GET_REPORT', method: 'GET',
      url: `${this.cfg.baseUrl}/v1/runs/${DeepvueWorkflowsClient.id(runId, 'run id')}?view=report`,
      headers: this.headers(), idempotent: true, backoffBaseMs: 1000, mode: this.cfg.mode,
    });
    return r.json;
  }

  async cancelRun(runId: string): Promise<void> {
    await callProvider({
      provider: 'DEEPVUE', operation: 'WF_CANCEL_RUN', method: 'POST',
      url: `${this.cfg.baseUrl}/v1/runs/${DeepvueWorkflowsClient.id(runId, 'run id')}/cancel`,
      headers: this.headers(), idempotent: false, mode: this.cfg.mode,
    });
  }
}
