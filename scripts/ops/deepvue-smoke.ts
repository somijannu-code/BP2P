// =============================================================================
// Deepvue smoke test (Phase 65) — OWNER-RUN on the Mac. Live calls, billed to your Deepvue wallet.
//   npx tsx scripts/ops/deepvue-smoke.ts          # authorize + name match on made-up names (no personal data)
//   npx tsx scripts/ops/deepvue-smoke.ts --pan    # also PAN Plus V2 for YOUR OWN PAN (typed at the prompt)
// Prints only the response SHAPE: field names and types; status-type values are shown, every other
// value is masked. Writes docs/implementation/phase-65/deepvue-smoke-shape.json (shape only).
// Refuses unless FINANCIAL_ENVIRONMENT=sandbox and APP_ENV is not production.
// =============================================================================

import fs from 'fs';
import path from 'path';
import readline from 'readline';

const REPO = path.resolve(__dirname, '../..');
import { responseShape as shapeOf } from '../../src/lib/providers/response-shape';

function ask(q: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => rl.question(q, (a) => { rl.close(); res(a.trim()); }));
}

async function main() {
  // Loaded only when the script runs — importing this module never reads secrets.
  require('dotenv').config({ path: path.join(REPO, '.env.local'), quiet: true });
  if ((process.env.FINANCIAL_ENVIRONMENT || '').toLowerCase() !== 'sandbox') throw new Error('Refused: FINANCIAL_ENVIRONMENT must be sandbox');
  if ((process.env.APP_ENV || '').toLowerCase() === 'production') throw new Error('Refused: APP_ENV is production');
  const { DeepvueClient, deepvueConfigFromEnv } = await import('../../src/lib/kyc/providers/deepvue/deepvue-client');
  const { callProvider } = await import('../../src/lib/providers/provider-http');
  const cfg = deepvueConfigFromEnv(process.env, 'PILOT');
  const client = new DeepvueClient(cfg);
  const evidence: Record<string, unknown> = { generatedAt: new Date().toISOString() };

  await client.accessToken();
  console.log('authorize: OK (token received; not printed)');
  evidence.authorize = 'OK';

  const nm = await client.nameMatch({ name1: 'RAHUL KUMAR SHARMA', name2: 'RAHUL K SHARMA' });
  console.log(`name-match (synthetic names): score ${nm.score}`);
  evidence.nameMatch = { score: nm.score };

  if (process.argv.includes('--pan')) {
    const pan = (await ask('Your own PAN (internal tester, with consent; not stored): ')).toUpperCase();
    if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) throw new Error('Not a valid PAN format');
    const token = await client.accessToken();
    const u = new URL(cfg.baseUrl + '/v2/verification/pan-plus');
    u.searchParams.set('pan_number', pan);
    const r = await callProvider({
      provider: 'DEEPVUE', operation: 'PAN_PLUS_V2_SHAPE_PROBE', method: 'GET', url: u.toString(), idempotent: false, mode: 'PILOT',
      headers: { Authorization: `Bearer ${token}`, 'x-api-key': cfg.clientSecret, 'X-Deepvue-Origin': cfg.origin },
    });
    const shape = shapeOf(r.json);
    console.log('PAN Plus V2 response SHAPE (values masked):\n' + JSON.stringify(shape, null, 2));
    evidence.panPlusV2Shape = shape;
  }

  const out = path.join(REPO, 'docs/implementation/phase-65/deepvue-smoke-shape.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(evidence, null, 2) + '\n');
  console.log(`\nWrote ${path.relative(REPO, out)} (shape only, no personal data).`);
  process.exit(0);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('Deepvue smoke failed:', String(e?.message || e));
    process.exit(1);
  });
}
