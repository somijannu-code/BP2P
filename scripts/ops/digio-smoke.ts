// =============================================================================
// Digio smoke test (Phase 65) — OWNER-RUN on the Mac, once Digio issues SANDBOX credentials.
//   npx tsx scripts/ops/digio-smoke.ts          # credential check only (a harmless lookup of a made-up id)
//   npx tsx scripts/ops/digio-smoke.ts --kyc    # also create one KYC request for a synthetic tester email
//                                               # on the SANDBOX host and read its result (needs DIGIO_KYC_TEMPLATE)
// Prints only response SHAPES (field names/types; status-type values shown, all other values masked) and writes
// docs/implementation/phase-65/digio-smoke-shape.json. Refuses unless FINANCIAL_ENVIRONMENT=sandbox and APP_ENV is
// not production; --kyc refuses unless DIGIO_BASE_URL is the sandbox host https://ext.digio.in.
// =============================================================================

import fs from 'fs';
import path from 'path';

const REPO = path.resolve(__dirname, '../..');
import { responseShape as shapeOf } from '../../src/lib/providers/response-shape';

async function main() {
  // Loaded only when the script runs — importing this module never reads secrets.
  require('dotenv').config({ path: path.join(REPO, '.env.local'), quiet: true });
  if ((process.env.FINANCIAL_ENVIRONMENT || '').toLowerCase() !== 'sandbox') throw new Error('Refused: FINANCIAL_ENVIRONMENT must be sandbox');
  if ((process.env.APP_ENV || '').toLowerCase() === 'production') throw new Error('Refused: APP_ENV is production');
  const { DigioClient, digioConfigFromEnv } = await import('../../src/lib/kyc/providers/digio/digio-client');
  const { callProvider, ProviderError } = await import('../../src/lib/providers/provider-http');
  const cfg = digioConfigFromEnv(process.env);
  const client = new DigioClient(cfg);
  const evidence: Record<string, unknown> = { generatedAt: new Date().toISOString(), host: cfg.isSandboxHost ? 'sandbox' : 'production' };

  // 1. Credential check: look up a request id that cannot exist. 401 = bad credentials; any other answer = accepted.
  try {
    const r = await callProvider({
      provider: 'DIGIO', operation: 'AUTH_PROBE', method: 'GET', url: `${cfg.baseUrl}/client/kyc/v2/KIDSMOKE000000000000/response`,
      headers: { Authorization: client.authHeader() }, idempotent: true, mode: cfg.mode,
    });
    evidence.authProbe = { httpStatus: r.status, shape: shapeOf(r.json) };
  } catch (e: any) {
    const status = e instanceof ProviderError ? e.httpStatus : undefined;
    evidence.authProbe = { httpStatus: status ?? null, code: e?.code || 'ERROR' };
    if (status === 401) throw new Error('Digio rejected the credentials (401). Check DIGIO_CLIENT_ID / DIGIO_CLIENT_SECRET and the host.');
  }
  console.log('credential check:', JSON.stringify(evidence.authProbe));

  if (process.argv.includes('--kyc')) {
    if (!cfg.isSandboxHost) throw new Error('Refused: --kyc runs only against the Digio sandbox host https://ext.digio.in');
    const req = await client.createKycRequest({ customerIdentifier: 'digio-smoke@bankscart.test', customerName: 'SMOKE TEST', consentRecorded: true });
    const result = await client.getKycResult({ requestId: req.requestId });
    evidence.kycCreate = { status: req.status, accessTokenPresent: req.accessTokenPresent };
    evidence.kycResult = { status: result.status, actionTypes: result.actions.map((a) => `${a.type}:${a.status}`) };
    // Raw shape of the result (values masked) to confirm the unconfirmed actions[].details mapping.
    const raw = await callProvider({
      provider: 'DIGIO', operation: 'KYC_RESPONSE_SHAPE_PROBE', method: 'GET', url: `${cfg.baseUrl}/client/kyc/v2/${encodeURIComponent(req.requestId)}/response`,
      headers: { Authorization: client.authHeader() }, idempotent: true, mode: cfg.mode,
    });
    evidence.kycResultShape = shapeOf(raw.json);
    console.log('KYC result SHAPE (values masked):\n' + JSON.stringify(evidence.kycResultShape, null, 2));
  }

  const out = path.join(REPO, 'docs/implementation/phase-65/digio-smoke-shape.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(evidence, null, 2) + '\n');
  console.log(`\nWrote ${path.relative(REPO, out)} (shape only, no personal data).`);
  process.exit(0);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('Digio smoke failed:', String(e?.message || e));
    process.exit(1);
  });
}
