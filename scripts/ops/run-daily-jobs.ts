// =============================================================================
// Phase 82: run the scheduled jobs against the local sandbox server (owner-run, on the Mac).
//   npm run jobs:daily                         # POST http://localhost:3000/api/v1/internal/cron/run {job: DAILY}
//   npm run jobs:daily -- --job UN_SANCTIONS_REFRESH
//   npm run jobs:daily -- --target https://staging.example.com   # only https targets other than localhost
// Reads CRON_SECRET from the environment or .env.local. Never prints the secret; prints job outcomes only.
// =============================================================================
import fs from 'fs';
import path from 'path';

export function resolveTarget(raw: string | undefined): string {
  const t = (raw || 'http://localhost:3000').trim().replace(/\/$/, '');
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    throw new Error(`Refused: "${t}" is not a valid URL.`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(u.hostname);
  if (!local && u.protocol !== 'https:') throw new Error('Refused: only http://localhost or an https:// target may receive the scheduler secret.');
  if (u.username || u.password) throw new Error('Refused: the target must not contain credentials.');
  return `${u.protocol}//${u.host}`;
}

function readCronSecret(): string {
  if (process.env.CRON_SECRET) return process.env.CRON_SECRET.trim();
  const file = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(file)) return '';
  const m = /^CRON_SECRET=(.*)$/m.exec(fs.readFileSync(file, 'utf8'));
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const target = resolveTarget(arg('--target'));
  const job = (arg('--job') || 'DAILY').toUpperCase();
  const secret = readCronSecret();
  if (secret.length < 24) throw new Error('CRON_SECRET is missing or shorter than 24 characters (set it in .env.local).');
  const res = await fetch(`${target}/api/v1/internal/cron/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-secret': secret },
    body: JSON.stringify({ job }),
  });
  const json: any = await res.json().catch(() => ({}));
  console.log(`[jobs] ${new Date().toISOString()} ${job} → HTTP ${res.status}`);
  for (const [name, r] of Object.entries<any>(json.results || {})) {
    console.log(`  ${name}: ${r?.outcome ?? 'UNKNOWN'}${r?.businessDate ? ` (business date ${r.businessDate})` : ''}${r?.error ? ` — ${String(r.error).slice(0, 160)}` : ''}`);
  }
  if (!json.results && json.code) console.log(`  ${json.code}: ${json.error || ''}`);
  process.exit(res.ok && json.success ? 0 : 1);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`[jobs] ${String(err?.message || err)}`);
    process.exit(1);
  });
}
