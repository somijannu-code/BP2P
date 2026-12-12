// =============================================================================
// Deepvue smoke test (Phase 65) — OWNER-RUN on the Mac. Live calls, billed to your Deepvue wallet.
//   npx tsx scripts/ops/deepvue-smoke.ts          # authorize only (add --name-match for a synthetic name match)
//   npx tsx scripts/ops/deepvue-smoke.ts --pan    # also PAN Basic for YOUR OWN PAN (one billed call; --plus uses PAN Plus instead)
// Prints only the response SHAPE: field names and types; status-type values are shown, every other
// value is masked. Writes docs/implementation/phase-65/deepvue-smoke-shape.json (shape only).
// Refuses unless FINANCIAL_ENVIRONMENT=sandbox and APP_ENV is not production.
// =============================================================================

import fs from 'fs';
import path from 'path';
import readline from 'readline';

const REPO = path.resolve(__dirname, '../..');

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
  const cfg = deepvueConfigFromEnv(process.env, 'PILOT');
  const client = new DeepvueClient(cfg);
  const evidence: Record<string, unknown> = { generatedAt: new Date().toISOString() };

  await client.accessToken();
  console.log('authorize: OK (token received; not printed)');
  evidence.authorize = 'OK';

  if (process.argv.includes('--name-match')) {
    const nm = await client.nameMatch({ name1: 'RAHUL KUMAR SHARMA', name2: 'RAHUL K SHARMA' });
    console.log(`name-match (synthetic names): score ${nm.score}`);
    evidence.nameMatch = { score: nm.score };
  }

  if (process.argv.includes('--pan')) {
    const pan = (await ask('Your own PAN (internal tester, with consent; not stored): ')).toUpperCase();
    if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) throw new Error('Not a valid PAN format');
    // PAN Basic only unless --plus is passed (owner decision 12 Dec 2026).
    const mode = process.argv.includes('--plus') ? 'plus' : 'basic';
    if (mode === 'basic') {
      // PAN Basic through the app's own mapping (DEEPVUE_PAN_MODE=basic).
      const r = await client.verifyPan({ pan, consentRecorded: true });
      const summary = { api: 'PAN Basic', valid: r.valid, statusCode: r.statusCode, holderType: r.holderType ?? null, nameOnPanPresent: Boolean(r.nameOnPan), transactionIdPresent: Boolean(r.providerTransactionId) };
      console.log('PAN Basic via app mapping (no personal values):\n' + JSON.stringify(summary, null, 2));
      evidence.panBasicMapping = summary;
    } else {
      // PAN Plus through the app's own mapping (what the pilot identity provider uses first).
      const r = await client.verifyPanPlus({ pan, consentRecorded: true });
      const summary = {
        api: 'PAN Plus', verified: r.verified, holderType: r.holderType ?? null, aadhaarLinked: r.aadhaarLinked ?? null,
        nameOnPanPresent: Boolean(r.nameOnPan), dateOfBirthPresent: Boolean(r.dateOfBirth), genderPresent: Boolean(r.gender),
        linkedAadhaarLast4Present: Boolean(r.linkedAadhaarLast4), transactionIdPresent: Boolean(r.providerTransactionId),
      };
      console.log('PAN Plus via app mapping (no personal values):\n' + JSON.stringify(summary, null, 2));
      evidence.panPlusMapping = summary;
    }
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
    if (e?.providerReason) console.error('Deepvue says:', e.providerReason);
    if (e?.subCode === 'IP_NOT_ALLOWLISTED') console.error('Fix: add this computer\'s public IP address to the API IP allowlist in the Deepvue dashboard (or ask Deepvue to).');
    process.exit(1);
  });
}
