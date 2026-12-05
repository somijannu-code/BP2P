// =============================================================================
// Daily delinquency job entry point (Phase 64).
//   npx tsx scripts/jobs/daily-delinquency.ts            # today's Indian business date
//   npx tsx scripts/jobs/daily-delinquency.ts --date=YYYY-MM-DD   # catch-up for a past date
// On servers it runs from systemd (infrastructure/systemd/bankscart-daily-delinquency.*).
// Prints counts only (no personal data). Exit code 1 only when the run FAILED.
// =============================================================================

import fs from 'fs';
import path from 'path';

const REPO = path.resolve(__dirname, '../..');
const envLocal = path.join(REPO, '.env.local');
if (fs.existsSync(envLocal)) require('dotenv').config({ path: envLocal, quiet: true });

async function main() {
  const dateArg = process.argv.find((a) => a.startsWith('--date='))?.slice('--date='.length);
  const { runDailyDelinquencyJob } = await import('../../src/lib/jobs/daily-delinquency-job');
  const result = await runDailyDelinquencyJob({ businessDate: dateArg });
  console.log(JSON.stringify({ job: 'DAILY_DELINQUENCY', ...result }));
  process.exit(result.outcome === 'FAILED' ? 1 : 0);
}

main().catch((e) => {
  console.error(JSON.stringify({ job: 'DAILY_DELINQUENCY', outcome: 'ERROR', error: String(e?.message || e).replace(/postgres(ql)?:\/\/\S+/gi, '<redacted>') }));
  process.exit(1);
});
