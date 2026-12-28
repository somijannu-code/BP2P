// =============================================================================
// Phase 100 — owner-run, or run daily by scripts/ops/install-daily-backup.sh: an encrypted backup of the sandbox database.
//   npm run backup:daily                                   # take one now
//   npm run backup:daily -- --status                       # when was the last good one?
//   npm run backup:daily -- --open <file> --to <new file>  # decrypt one, ready for pg_restore
// Backups go to ~/.bankscart-backups, the key to ~/.bankscart-backup-keys. See docs/operations/DAILY_BACKUPS.md.
// Never prints a connection string, host name, password or key.
// =============================================================================
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { backupKey, backupRefusals, takeBackup } from '../../src/lib/infra/daily-backup';
import { CloudBackupService } from '../../src/lib/infra/cloud-backup';

const REPO = path.resolve(__dirname, '../..');
const DIR = path.join(os.homedir(), '.bankscart-backups');
const KEYS = path.join(os.homedir(), '.bankscart-backup-keys');
const STATUS = path.join(DIR, 'last-backup.json');
const home = (p: string) => p.replace(os.homedir(), '~');

function tool(name: string): string {
  for (const c of [`/opt/homebrew/opt/postgresql@18/bin/${name}`, `/usr/local/opt/postgresql@18/bin/${name}`, name]) {
    const r = spawnSync(c, ['--version'], { encoding: 'utf8' });
    const m = /(\d+)\.\d+/.exec(r.stdout || '');
    if (r.status === 0 && m && Number(m[1]) >= 18) return c;
  }
  throw new Error(`${name} 18 was not found. Install it with: brew install postgresql@18`);
}

function save(ok: boolean, detail: Record<string, unknown>) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  let last: any = {};
  try { last = JSON.parse(fs.readFileSync(STATUS, 'utf8')); } catch { /* first run */ }
  const at = new Date().toISOString();
  fs.writeFileSync(STATUS, JSON.stringify({ lastRunAt: at, ok, lastGoodAt: ok ? at : last.lastGoodAt || null, ...detail }, null, 2) + '\n', { mode: 0o600 });
}

function main() {
  const args = process.argv.slice(2);
  const arg = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  if (args.includes('--status')) {
    if (!fs.existsSync(STATUS)) { console.log('No backup has run yet.'); process.exit(1); }
    const s = JSON.parse(fs.readFileSync(STATUS, 'utf8'));
    const hours = s.lastGoodAt ? (Date.now() - new Date(s.lastGoodAt).getTime()) / 3_600_000 : Infinity;
    console.log(s.lastGoodAt ? `Last good backup: ${new Date(s.lastGoodAt).toLocaleString('en-IN')} (${Math.round(hours)} hours ago).` : 'There is no good backup yet.');
    if (!s.ok) console.log(`The latest try failed: ${s.reason}`);
    process.exit(s.ok && hours < 49 ? 0 : 1);
  }
  if (args.includes('--open')) {
    const from = path.resolve(arg('--open') || '');
    const to = path.resolve(arg('--to') || '');
    if (!arg('--open') || !arg('--to')) throw new Error('Use: --open <backup file> --to <new file>');
    if (to.startsWith(REPO + path.sep)) throw new Error('The opened backup holds personal data. Choose a place outside the project folder.');
    if (!fs.existsSync(path.join(KEYS, 'daily-backup.key'))) throw new Error('The backup key is not on this computer. Put your saved copy back in ~/.bankscart-backup-keys/daily-backup.key first.');
    fs.writeFileSync(to, CloudBackupService.decryptPayload(fs.readFileSync(from), backupKey(KEYS).key), { mode: 0o600, flag: 'wx' });
    console.log(`Opened. Restore it into an EMPTY database with pg_restore, then delete ${home(to)}: it holds personal data and is not encrypted.`);
    return;
  }
  require('dotenv').config({ path: path.join(REPO, '.env.local'), quiet: true });
  const no = backupRefusals(process.env);
  if (no.length) throw new Error(`Refused: ${no.join('; ')}`);
  const r = takeBackup({ databaseUrl: String(process.env.DATABASE_URL).trim(), dir: DIR, keyDir: KEYS, pgDump: tool('pg_dump'), pgRestore: tool('pg_restore') });
  save(true, { file: path.basename(r.file), bytes: r.bytes, entries: r.entries, removedOld: r.removed });
  console.log(`[backup] ${new Date().toISOString()} good: ${home(r.file)} (${Math.ceil(r.bytes / 1024)} KB, checked, ${r.removed} old removed)`);
  if (r.keyCreated) console.log(`[backup] A new key was made: ${home(r.keyFile)}. Save a copy of that file in your password manager. Without it no backup can be opened.`);
}

try {
  main();
} catch (e: any) {
  const reason = String(e?.message || e).slice(0, 400);
  console.error(`[backup] ${new Date().toISOString()} FAILED: ${reason}`);
  if (!process.argv.includes('--status') && !process.argv.includes('--open')) {
    try { save(false, { reason }); } catch { /* the message above is enough */ }
    if (process.platform === 'darwin') spawnSync('/usr/bin/osascript', ['-e', 'display notification "Today\u2019s Bankscart backup failed. Run: npm run backup:daily" with title "Bankscart backup"']);
  }
  process.exit(1);
}
