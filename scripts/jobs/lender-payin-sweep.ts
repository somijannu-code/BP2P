// =============================================================================
// Lender pay-in T+1 sweep entry point (Phase 65D).
//   npx tsx scripts/jobs/lender-payin-sweep.ts [--date=YYYY-MM-DD]
// On servers it runs from systemd (infrastructure/systemd/bankscart-lender-payin-sweep.*).
// Prints counts only (no personal data). Exit code 1 when the run FAILED.
// =============================================================================

import fs from 'fs';
import path from 'path';

const REPO = path.resolve(__dirname, '../..');
const envLocal = path.join(REPO, '.env.local');
if (fs.existsSync(envLocal)) require('dotenv').config({ path: envLocal, quiet: true });

async function main() {
  const dateArg = process.argv.find((a) => a.startsWith('--date='))?.slice('--date='.length);
  const { runLenderPayinSweepJob } = await import('../../src/lib/jobs/lender-payin-sweep-job');
  const result = await runLenderPayinSweepJob({ businessDate: dateArg });
  console.log(JSON.stringify({ job: 'LENDER_PAYIN_T1_SWEEP', ...result }));
  process.exit(result.outcome === 'FAILED' ? 1 : 0);
}

main().catch((e) => {
  console.error(JSON.stringify({ job: 'LENDER_PAYIN_T1_SWEEP', outcome: 'ERROR', error: String(e?.message || e).replace(/postgres(ql)?:\/\/\S+/gi, '<redacted>') }));
  process.exit(1);
});
