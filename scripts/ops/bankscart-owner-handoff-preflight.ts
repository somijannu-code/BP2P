#!/usr/bin/env npx tsx
// =============================================================================
// Bankscart Secret-Free Owner-Input Handoff Preflight CLI
// Usage:
//   npx tsx scripts/ops/bankscart-owner-handoff-preflight.ts [--env-file /etc/bankscart/bankscart.env]
// Never prints secret values, tokens, passwords, or connection strings.
// =============================================================================

import fs from 'fs';
import { OwnerInputPreflight } from '../../src/lib/security/owner-input-preflight';

function parseEnvFile(filePath: string): NodeJS.ProcessEnv {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    parsed[key] = val;
  }
  return parsed as NodeJS.ProcessEnv;
}

const args = process.argv.slice(2);
const envFileIdx = args.indexOf('--env-file');
const envFilePath = envFileIdx >= 0 ? args[envFileIdx + 1] : undefined;

const targetEnv: NodeJS.ProcessEnv = envFilePath
  ? parseEnvFile(envFilePath)
  : process.env;

const summary = OwnerInputPreflight.evaluate(targetEnv);

console.log(JSON.stringify(summary, null, 2));
