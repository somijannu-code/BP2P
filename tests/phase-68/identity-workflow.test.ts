// Phase 68: Deepvue hosted identity workflow (Workflows API /v1). Stubbed transport — no live calls.
import { PostgresConnectionManager } from '../../src/db/client';
import { UatRecorder, newTag, call, createParticipantUser, disableUatData } from '../../scripts/uat/uat-kit';
import { setProviderFetcherForTesting, setProviderSleepForTesting, resetProviderCircuitsForTesting } from '../../src/lib/providers/provider-http';
import { DeepvueWorkflowsClient } from '../../src/lib/kyc/providers/deepvue/deepvue-workflows-client';
import { IdentityWorkflowService, sanitizeChecks, customerState, returnUrl } from '../../src/lib/kyc/identity/identity-workflow-service';
import { GET as wfGet, POST as wfPost } from '../../src/app/api/v1/onboarding/identity-workflow/route';
import { POST as webhookPost } from '../../src/app/api/v1/webhooks/deepvue/workflow-run/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const WF = '68d92a4a-e3e8-48b0-a655-db1748053e48';
const RUN = '1e30a341-cb3b-48b8-9992-99a1b436b8d9';
const cfg = { baseUrl: 'https://api.deepvue.link', clientId: 'cid-test', apiKey: 'key-test-secret', mode: 'TEST' as const };

export async function runPhase68IdentityWorkflowTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 68: Deepvue hosted identity workflow');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`68 ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const saved = { ...process.env };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p68'));
  const calls: { url: string; init: any }[] = [];
  let runState: any = { id: RUN, workflow_id: WF, reference_id: 'x', status: 'in_progress', started_at: '2026-12-11T10:00:00Z', completed_at: null, error: null,
    action_required: { type: 'customer_input', signal_name: 'consent', url: 'https://hosted.deepvue.link/h/abc' } };
  setProviderSleepForTesting(async () => {});
  setProviderFetcherForTesting(async (url, init) => {
    calls.push({ url: String(url), init });
    const u = String(url);
    if (u.endsWith(`/v1/workflows/${WF}/runs`)) {
      const body = JSON.parse(String(init?.body || '{}'));
      runState = { ...runState, reference_id: body.reference_id };
      return json(202, runState);
    }
    if (u.endsWith(`/v1/runs/${RUN}`)) return json(200, runState);
    return json(404, { error: 'not found' });
  });
  try {
    resetProviderCircuitsForTesting();
    // Client contract
    const client = new DeepvueWorkflowsClient(cfg);
    const r1 = await client.startRun({ workflowId: WF, referenceId: 'bc-1-abcd', redirectUri: 'https://app.example.com/borrower/kyc' });
    const start = calls.find((c) => c.url.endsWith('/runs'));
    const sent = JSON.parse(String(start?.init?.body || '{}'));
    check('68.1 start run: POST /v1/workflows/{id}/runs with client-id + x-api-key and only documented fields',
      start?.init?.method === 'POST' && start.init.headers['client-id'] === 'cid-test' && start.init.headers['x-api-key'] === 'key-test-secret'
        && sent.reference_id === 'bc-1-abcd' && sent.redirect_uri === 'https://app.example.com/borrower/kyc' && Object.keys(sent).length === 2 && r1.id === RUN, { sent });
    let e2: any; try { await client.startRun({ workflowId: WF, referenceId: 'bc-1-abcd', redirectUri: 'http://localhost:3000/x' }); } catch (e) { e2 = e; }
    let e3: any; try { await client.startRun({ workflowId: 'not-a-uuid', referenceId: 'bc-1-abcd' }); } catch (e) { e3 = e; }
    check('68.2 non-https redirect and malformed workflow id are refused before any call', e2?.code === 'INVALID_INPUT' && e3?.code === 'INVALID_INPUT');

    // Pure helpers
    const clean = sanitizeChecks([{ key: 'face_match', label: 'Face match', status: 'passed', data: { match: true, score: 0.94, portrait_url: 'https://x/y.jpg', photo: 'AAAA', nested: { a: 1 } } }]);
    check('68.3 stored checks keep result fields but drop images, links and nested blobs', JSON.stringify(clean[0].data) === JSON.stringify({ match: true, score: 0.94 }), clean);
    check('68.4 customer state: completed+review → under review; abandoned → action needed; expired → expired',
      customerState({ status: 'completed', decision: 'review', action_required: null }) === 'UNDER_REVIEW'
        && customerState({ status: 'abandoned', decision: null, action_required: null }) === 'ACTION_NEEDED'
        && customerState({ status: 'expired', decision: null, action_required: null }) === 'EXPIRED');
    check('68.5 return URL only when APP_BASE_URL is https', returnUrl('LENDER', { APP_BASE_URL: 'https://app.bankscart.com' } as any) === 'https://app.bankscart.com/lender/kyc?identity=returned' && returnUrl('BORROWER', { APP_BASE_URL: 'http://localhost:3000' } as any) === undefined);

    // Routes + service with the pilot gate
    const b = await createParticipantUser(db, rec, 'BORROWER', 'wf1');
    Object.assign(process.env, { FINANCIAL_ENVIRONMENT: 'sandbox', APP_ENV: 'development', KYC_PROVIDER: '', PROVIDER_PILOT_ACK: '', DEEPVUE_CLIENT_ID: 'cid-test', DEEPVUE_CLIENT_SECRET: 'key-test-secret', DEEPVUE_ONBOARDING_WORKFLOW_ID: WF, APP_BASE_URL: 'http://localhost:3000' });
    const off = await call(wfPost, '/api/v1/onboarding/identity-workflow', b.token, {});
    check('68.6 when live identity checks are off the route answers 409 (panel hides) and nothing is started', off.status === 409 && calls.filter((c) => c.url.endsWith('/runs')).length === 1, off.status);

    Object.assign(process.env, { KYC_PROVIDER: 'deepvue', PROVIDER_PILOT_ACK: 'all-participants-live-kyc', PROVIDER_PILOT_EMAIL_DOMAINS: '*' });
    calls.length = 0;
    const st = await call(wfPost, '/api/v1/onboarding/identity-workflow', b.token, {});
    const row = (await db.query(`SELECT * FROM identity_workflow_runs WHERE run_id = $1;`, [RUN])).rows[0];
    check('68.7 customer start: link returned, run stored with a reference id that carries no personal data',
      st.status === 200 && st.json?.run?.state === 'ACTION_NEEDED' && st.json?.run?.continueUrl === 'https://hosted.deepvue.link/h/abc'
        && String(row?.participant_id) === b.participantId && new RegExp(`^bc-${b.participantId}-[0-9a-f]{8}$`).test(row?.reference_id), { st: st.json, ref: row?.reference_id });
    calls.length = 0;
    const again = await call(wfPost, '/api/v1/onboarding/identity-workflow', b.token, {});
    check('68.8 a second start resumes the open run instead of starting (and billing) a new one',
      again.json?.run?.runId === RUN && !calls.some((c) => c.url.endsWith('/runs')), calls.map((c) => c.url));

    // Webhook: body never trusted
    calls.length = 0;
    const unknown = await call(webhookPost, '/api/v1/webhooks/deepvue/workflow-run', null, { id: '5b7c9d10-3e4f-4a2b-8c6d-1f0e2a3b4c5d', status: 'completed' });
    check('68.9 webhook for a run we did not start: acknowledged, nothing fetched', unknown.status === 202 && calls.length === 0, calls.length);
    runState = { ...runState, status: 'failed', action_required: null, completed_at: '2026-12-11T10:05:00Z', error: { code: 'CHECK_FAILED', check: 'pan', message: 'A verification step did not pass.' },
      checks: [{ key: 'pan', label: 'PAN verification', status: 'failed', data: { valid: false } }] };
    const hook = await call(webhookPost, '/api/v1/webhooks/deepvue/workflow-run', null, { id: RUN, status: 'completed', checks: [{ key: 'pan', status: 'passed' }] });
    const after = (await db.query(`SELECT status, error_code, checks FROM identity_workflow_runs WHERE run_id = $1;`, [RUN])).rows[0];
    check('68.10 webhook re-reads the run from Deepvue and stores Deepvue’s state, not the body’s claim',
      hook.status === 202 && after?.status === 'failed' && after?.error_code === 'CHECK_FAILED' && after?.checks?.[0]?.status === 'failed' && calls.some((c) => c.url.endsWith(`/v1/runs/${RUN}`)), after);
    const view = await call(wfGet, '/api/v1/onboarding/identity-workflow', b.token);
    check('68.11 customer status after failure offers a fresh start (no stale link)', view.json?.run?.state === 'FAILED' && view.json?.run?.continueUrl === null, view.json);

    await db.query(`DELETE FROM identity_workflow_runs WHERE participant_id = $1;`, [b.participantId]);
  } catch (e: any) {
    check('68.x suite threw', false, String(e?.stack || e).slice(0, 400));
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    setProviderFetcherForTesting(null);
    setProviderSleepForTesting(null);
    resetProviderCircuitsForTesting();
    try { await disableUatData(db, rec); } catch { /* best effort */ }
  }
  console.log(`\n  Phase 68 identity-workflow suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
