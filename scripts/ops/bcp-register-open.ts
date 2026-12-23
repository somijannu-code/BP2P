// =============================================================================
// Phase 87 — open a business-continuity servicing register file (.bksreg) and check it.
//   npx tsx scripts/ops/bcp-register-open.ts --in <file.bksreg> --out <folder outside the repo> [--key-file <path>]
// Asks for the key unless --key-file is given (a text file holding the key; keep it off shared machines).
// Checks the file's authentication tag and content hash, re-adds the register's own totals, then writes
// register.json and spreadsheet files (CSV). The output holds personal data: keep it on an encrypted disk
// and delete it when you are done. Reads and writes local files only; touches no database or network.
// =============================================================================

import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { openRegister, parseRegisterKey, readRegisterHeader, recheckRegister, registerToCsv, keyFingerprint } from '../../src/lib/bcp/servicing-register';

const REPO = path.resolve(__dirname, '../..');

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function stop(msg: string): never {
  console.error(`Stopped: ${msg}`);
  process.exit(1);
}

async function askKey(): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise<string>((resolve) => rl.question('Paste the key (64 characters, spaces are fine): ', resolve));
  rl.close();
  return answer;
}

async function main() {
  const input = arg('--in');
  const out = arg('--out');
  if (!input || !out) {
    console.error('Usage: npx tsx scripts/ops/bcp-register-open.ts --in <file.bksreg> --out <folder outside the repo> [--key-file <path>]');
    process.exit(2);
  }
  const outDir = path.resolve(out);
  // The output holds personal data: never write it where git could pick it up.
  if (outDir === REPO || outDir.startsWith(REPO + path.sep)) stop('choose an --out folder outside the repository (the register holds personal data).');
  if (fs.existsSync(outDir) && fs.readdirSync(outDir).length > 0) stop('the --out folder is not empty; choose a new or empty folder.');
  if (!fs.existsSync(input)) stop('the --in file does not exist.');

  const file = fs.readFileSync(input);
  let header: ReturnType<typeof readRegisterHeader>;
  try { header = readRegisterHeader(file); } catch (e) { stop((e as Error).message); }
  console.log(`File: register ${header.exportId ?? '(no id)'}, as of ${header.asOfDate}, schema ${header.schema}`);

  const keyFile = arg('--key-file');
  const keyText = keyFile ? fs.readFileSync(keyFile, 'utf8') : await askKey();
  let key: Buffer;
  try { key = parseRegisterKey(keyText); } catch (e) { stop((e as Error).message); }
  console.log(`Key fingerprint: ${keyFingerprint(key)} (compare with the register list in Admin → Business continuity)`);

  let opened: ReturnType<typeof openRegister>;
  try { opened = openRegister(file, key); } catch (e) { stop((e as Error).message); }
  const reg = opened.register;
  const problems = recheckRegister(reg);

  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const write = (name: string, content: string) => fs.writeFileSync(path.join(outDir, name), content, { mode: 0o600 });
  write('register.json', JSON.stringify(reg, null, 2) + '\n');
  for (const [name, content] of Object.entries(registerToCsv(reg))) write(name, content);

  const t = reg.header.totals;
  const r = (p: string) => `₹${(Number(BigInt(p)) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  console.log(`
Opened and checked: authentication tag and content hash match.
  Live loans ${reg.header.counts.liveLoans}, closed loans ${reg.header.counts.closedLoans}, people ${reg.header.counts.participants}, instalments ${reg.header.counts.installments}
  Outstanding ${r(t.outstandingTotalPaise)} (principal ${r(t.outstandingPrincipalPaise)}); overdue ${r(t.overduePaise)}
  Awaiting payout to lenders ${r(t.awaitingPayoutToLendersPaise)}; money in transit ${r(t.moneyInTransitPaise)}
  Checks when built: ${reg.header.reconciliation.ok ? 'all passed' : `${reg.header.reconciliation.issues.length} failed (listed in register.json)`}
  Re-check now: ${problems.length === 0 ? 'all passed' : problems.join('; ')}
Written to ${outDir}: register.json, ${Object.keys(registerToCsv(reg)).join(', ')}.
This folder now holds personal data. Keep it on an encrypted disk and delete it when you are done.`);
  if (problems.length > 0) process.exit(3);
}

main().catch((e) => stop(e instanceof Error ? e.message : String(e)));
