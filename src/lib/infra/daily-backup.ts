// =============================================================================
// Phase 100: a daily encrypted copy of the sandbox database, kept on the owner's computer.
// The database is only read. Each copy is decrypted again and listed before it counts as a backup, and older copies are
// removed only after that. Never returns or logs a connection string, host name, user, password or key.
// =============================================================================
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { CloudBackupService } from './cloud-backup';
import { databaseRegion } from './data-residency';
import { LIVE_FLAGS } from '../ops/staging-release-preflight';

export const KEEP_DAYS = 14;
export const KEEP_MONTHS = 6;
const NAME = /^bankscart-daily-(\d{4}-\d{2}-\d{2})T\d{2}-\d{2}-\d{2}-\d{3}Z\.dump\.enc$/;

/** Why a backup may not run. Empty when it may. */
export function backupRefusals(env: Record<string, string | undefined>): string[] {
  const v = (k: string) => (env[k] || '').trim();
  const out: string[] = [];
  if (v('FINANCIAL_ENVIRONMENT').toLowerCase() !== 'sandbox') out.push('FINANCIAL_ENVIRONMENT is not sandbox');
  if (LIVE_FLAGS.some((f) => v(f).toLowerCase() === 'true')) out.push('a LIVE_* switch is on');
  if (['production', 'prod'].includes(v('APP_ENV').toLowerCase())) out.push('APP_ENV is production');
  const url = v('DATABASE_URL');
  const where = databaseRegion(url, v('DATABASE_REGION'));
  if (!url) out.push('DATABASE_URL is missing');
  else if (where.provider !== 'NEON' && where.inIndia !== true) out.push('DATABASE_URL is neither the Neon sandbox nor a database in India');
  if (url && v('PROD_DATABASE_URL') === url) out.push('DATABASE_URL is the production database');
  return out;
}

/** Keeps every copy from the last 14 days, the newest always, and the first copy of each of the last 6 months. Other files are never touched. */
export function backupsToRemove(names: string[], now: Date): string[] {
  const mine = names.filter((n) => NAME.test(n)).sort();
  const day = (n: string) => NAME.exec(n)![1];
  const cut = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const oldestMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (KEEP_MONTHS - 1), 1)).toISOString().slice(0, 7);
  const months = new Set<string>();
  return mine.filter((n, i) => {
    const month = day(n).slice(0, 7);
    const firstOfMonth = !months.has(month);
    months.add(month);
    return !(i === mine.length - 1 || day(n) >= cut || (firstOfMonth && month >= oldestMonth));
  });
}

/** The key is made once and reused, so one saved copy of it opens every backup. */
export function backupKey(keyDir: string): { key: Buffer; file: string; created: boolean } {
  const file = path.join(keyDir, 'daily-backup.key');
  const created = !fs.existsSync(file);
  if (created) {
    fs.mkdirSync(keyDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex') + '\n', { mode: 0o600, flag: 'wx' });
  }
  const hex = fs.readFileSync(file, 'utf8').trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('The backup key file is damaged. Restore it from your saved copy; do not make a new one, or older backups cannot be opened.');
  return { key: Buffer.from(hex, 'hex'), file, created };
}

const redact = (s: string) => s.replace(/postgres(ql)?:\/\/\S+/gi, '<url>').replace(/"[^"]*\.[a-z.]+"/gi, '"<host>"').replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>').replace(/user "[^"]*"/gi, 'user "<user>"').slice(0, 400);

export interface BackupResult { file: string; bytes: number; entries: number; removed: number; keyCreated: boolean; keyFile: string }

export function takeBackup(p: { databaseUrl: string; dir: string; keyDir: string; pgDump: string; pgRestore: string; now?: Date }): BackupResult {
  const url = new URL(p.databaseUrl);
  if (url.hostname.endsWith('.neon.tech')) url.hostname = url.hostname.replace('-pooler.', '.');
  const ca = url.searchParams.get('sslrootcert') || '';
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  const env = {
    ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, '')), PGCONNECT_TIMEOUT: '30', PGSSLMODE: ca ? 'verify-full' : local ? 'prefer' : 'require', ...(ca ? { PGSSLROOTCERT: ca } : {}),
  };
  const { key, file: keyFile, created } = backupKey(p.keyDir);
  const dump = spawnSync(p.pgDump, ['-Fc', '--no-owner', '--no-privileges'], { env, maxBuffer: 1024 ** 3 });
  if (dump.status !== 0 || !dump.stdout?.length) throw new Error(`pg_dump failed: ${redact(String(dump.stderr || dump.error?.message || ''))}`);
  const plain = dump.stdout as Buffer;
  const now = p.now || new Date();
  const fileName = `bankscart-daily-${now.toISOString().replace(/[:.]/g, '-')}.dump.enc`;
  const art = CloudBackupService.writeEncryptedBackupFile({ outputDir: p.dir, fileName, plaintext: plain, key32: key, prefix: 'bankscart/sandbox/daily' });
  try {
    const back = CloudBackupService.decryptPayload(fs.readFileSync(art.filePath), key);
    if (!back.equals(plain)) throw new Error('The saved backup does not open to the same data.');
    const list = spawnSync(p.pgRestore, ['--list'], { input: back, encoding: 'utf8', maxBuffer: 1024 ** 2 * 64 });
    const lines = (list.stdout || '').split('\n').filter((l) => /^\d+;/.test(l));
    if (list.status !== 0 || !lines.some((l) => / TABLE DATA public schema_migrations /.test(l))) throw new Error('The saved backup does not hold the Bankscart tables.');
    const old = backupsToRemove(fs.readdirSync(p.dir), now);
    for (const n of old) fs.rmSync(path.join(p.dir, n), { force: true });
    return { file: art.filePath, bytes: art.ciphertextBytes, entries: lines.length, removed: old.length, keyCreated: created, keyFile };
  } catch (e) {
    fs.renameSync(art.filePath, `${art.filePath}.not-verified`);
    throw e;
  }
}
