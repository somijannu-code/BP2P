// =============================================================================
// Deepvue Workflows smoke test (Phase 68) — OWNER-RUN on the Mac (live; runs are billed per check).
//   npx tsx scripts/ops/deepvue-workflows-smoke.ts             # workflow + the check keys it can return
//   npx tsx scripts/ops/deepvue-workflows-smoke.ts --start     # start ONE run for yourself; prints the link
//   npx tsx scripts/ops/deepvue-workflows-smoke.ts --run <id>  # after finishing: status + FIELD NAMES only
// Never prints personal values, secrets or connection strings. Writes field names to
// docs/implementation/phase-68/deepvue-workflow-shape.json.
// =============================================================================

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const REPO = path.resolve(__dirname, '../..');

async function main() {
  require('dotenv').config({ path: path.join(REPO, '.env.local'), quiet: true });
  if ((process.env.APP_ENV || '').toLowerCase() === 'production') throw new Error('Refused: APP_ENV is production');
  const { DeepvueWorkflowsClient, workflowsConfigFromEnv } = await import('../../src/lib/kyc/providers/deepvue/deepvue-workflows-client');
  const client = new DeepvueWorkflowsClient(workflowsConfigFromEnv(process.env, 'PILOT'));
  const workflowId = (process.env.DEEPVUE_ONBOARDING_WORKFLOW_ID || '').trim();
  const out: Record<string, unknown> = { generatedAt: new Date().toISOString(), workflowId };
  const args = process.argv.slice(2);

  const wf = await client.getWorkflow(workflowId);
  out.workflow = { name: wf.name, published: wf.published, steps: (wf.steps || []).map((s: any) => ({ key: s.key, label: s.label })) };
  console.log(`Workflow: ${wf.name} (published: ${wf.published})`);
  console.log('Checks it can return:', (wf.steps || []).map((s: any) => `${s.key} (${s.label})`).join(', ') || 'none listed');

  if (args.includes('--start')) {
    const run = await client.startRun({ workflowId, referenceId: `owner-smoke-${crypto.randomBytes(3).toString('hex')}` });
    console.log(`\nRun started: ${run.id} (status ${run.status})`);
    console.log(run.action_required?.url ? `Open this link on your phone and complete the journey:\n${run.action_required.url}` : 'No link yet; run this again with --run <id> in a few seconds to get it.');
    console.log(`\nWhen you finish, run: npx tsx scripts/ops/deepvue-workflows-smoke.ts --run ${run.id}`);
    out.startedRun = { id: run.id, status: run.status, linkIssued: Boolean(run.action_required?.url) };
  }

  const i = args.indexOf('--run');
  if (i >= 0 && args[i + 1]) {
    const run = await client.getRun(args[i + 1]);
    const checks = (run.checks || []).map((c: any) => ({ key: c.key, label: c.label, status: c.status, fields: c.data ? Object.keys(c.data).sort() : [] }));
    out.run = { status: run.status, decision: run.decision ?? null, error: run.error ? { code: run.error.code, check: run.error.check ?? null } : null, checks };
    console.log(`\nRun ${run.id}: status ${run.status}, decision ${run.decision ?? 'none'}${run.error ? `, error ${run.error.code}` : ''}`);
    for (const c of checks) console.log(`  ${c.key} — ${c.status} — fields: ${c.fields.join(', ') || '(none)'}`);
    if (run.action_required?.url) console.log(`\nStill waiting on you. Continue here:\n${run.action_required.url}`);
    try {
      const report = await client.getRunReport(run.id);
      out.reportShape = { sections: (report?.sections || []).map((s: any) => ({ key: s.key, status: s.status, cards: (s.cards || []).map((c: any) => ({ node_id: c.node_id, status: c.status, entries: (c.entries || []).map((e: any) => e.label) })) })) };
    } catch (e: any) {
      out.reportShape = { unavailable: String(e?.code || e?.message || e).slice(0, 80) };
    }
  }

  const file = path.join(REPO, 'docs/implementation/phase-68/deepvue-workflow-shape.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  console.log(`\nWrote ${path.relative(REPO, file)} (field names only).`);
  process.exit(0);
}

main().catch((e) => {
  console.error('Deepvue workflows smoke failed:', String(e?.message || e).replace(/postgres(ql)?:\/\/\S+/gi, '<redacted>'));
  if (e?.providerReason) console.error('Deepvue says:', e.providerReason);
  if (e?.httpStatus === 403) console.error('403 means Deepvue refused access: the API IP allowlist, or the account not yet enabled for the Workflows API (ask Deepvue).');
  process.exit(1);
});
