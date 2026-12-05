// =============================================================================
// Phase 57: CI Workflow Integrity & Legacy Prototype Route Decommissioning
// 57.1 — GitHub Actions workflow must be parseable (no unquoted "name: X: Y"),
//        dispatchable, and the audit gate must not be neutralised by "|| true".
//        The test runner (tsx) must be a declared devDependency.
// 57.2 — Every legacy SQLite prototype route fails closed with HTTP 410 for all
//        methods, never imports the SQLite layer, and Model A 403 guards remain.
// =============================================================================

import fs from 'fs';
import path from 'path';
import {
  DECOMMISSIONED_LEGACY_ROUTES,
  LEGACY_ROUTE_DECOMMISSIONED_CODE,
} from '../../src/lib/legacy/decommissioned-route';

export interface SuiteResult {
  passed: number;
  failed: number;
  errors: string[];
}

const ROOT = path.resolve(__dirname, '../..');

const LEGACY_ROUTE_DIRS: Record<string, string> = {
  '/api/escrow/deposit': 'escrow/deposit',
  '/api/escrow/withdraw': 'escrow/withdraw',
  '/api/marketplace/fund': 'marketplace/fund',
  '/api/borrower/apply': 'borrower/apply',
  '/api/kyc/verify': 'kyc/verify',
  '/api/simulate/monthly-cycle': 'simulate/monthly-cycle',
  '/api/pin': 'pin',
  '/api/state': 'state',
};

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

export async function runPhase57CiAndLegacyDecommissionTests(): Promise<SuiteResult> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  [PASS] ${label}`);
    } else {
      failed++;
      errors.push(label);
      console.error(`  [FAIL] ${label}`);
    }
  };

  console.log('\n=============================================================================');
  console.log(' Phase 57: CI Workflow Integrity & Legacy Prototype Route Decommissioning');
  console.log('=============================================================================\n');

  // ---------------------------------------------------------------------------
  // 57.1 — CI workflow syntax & gate integrity
  // ---------------------------------------------------------------------------
  const ciPath = path.join(ROOT, '.github/workflows/ci.yml');
  const ci = fs.readFileSync(ciPath, 'utf8');
  const nameLines = ci.split('\n').filter((l) => /^\s*-?\s*name:\s/.test(l));
  const unquotedColonNames = nameLines.filter((l) => {
    const value = l.replace(/^\s*-?\s*name:\s*/, '');
    const quoted = value.startsWith('"') || value.startsWith("'");
    return !quoted && value.includes(': ');
  });
  assert(nameLines.length >= 9, `57.1 ci.yml declares workflow/step names (found ${nameLines.length})`);
  assert(
    unquotedColonNames.length === 0,
    `57.1 ci.yml has no unquoted "name:" values containing ": " (offending: ${unquotedColonNames.length})`
  );
  assert(/^\s*workflow_dispatch:\s*$/m.test(ci), '57.1 ci.yml supports manual workflow_dispatch');
  assert(!/npm audit[^\n]*\|\|\s*true/.test(ci), '57.1 audit gate is not neutralised with "|| true"');
  assert(/npm audit --omit=dev --audit-level=high/.test(ci), '57.1 audit gate fails on high/critical production vulnerabilities');
  assert(/node-version:\s*22/.test(ci), '57.1 CI uses Node.js 22 (matches local runtime)');
  for (const gate of ['npx tsc --noEmit', 'npm run lint', 'npm run test', 'npm run build']) {
    assert(ci.includes(gate), `57.1 CI retains quality gate: ${gate}`);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert(Boolean(pkg.devDependencies?.tsx), '57.1 tsx is a declared devDependency (reproducible test runner)');
  assert(!String(pkg.scripts?.test || '').includes('npx '), '57.1 npm test does not download tools on the fly via npx');
  for (const k of ['test:phase3', 'test:phase5', 'test:phase6']) {
    assert(!String(pkg.scripts?.[k] || '').includes('ts-node'), `57.1 ${k} no longer uses the broken ts-node CommonJS runner`);
  }

  // ---------------------------------------------------------------------------
  // 57.2 — Legacy route decommissioning
  // ---------------------------------------------------------------------------
  const registryKeys = Object.keys(DECOMMISSIONED_LEGACY_ROUTES).sort();
  assert(
    JSON.stringify(registryKeys) === JSON.stringify(Object.keys(LEGACY_ROUTE_DIRS).sort()),
    '57.2 decommission registry covers exactly the 8 legacy prototype routes'
  );
  for (const [key, spec] of Object.entries(DECOMMISSIONED_LEGACY_ROUTES)) {
    assert(spec.path === key, `57.2 registry path matches key for ${key}`);
    assert(spec.replacement.length > 0, `57.2 registry documents governed replacement for ${key}`);
  }

  for (const [routePath, dir] of Object.entries(LEGACY_ROUTE_DIRS)) {
    const file = path.join(ROOT, 'src/app/api', dir, 'route.ts');
    const src = fs.readFileSync(file, 'utf8');
    assert(!/@\/lib\/db['"]/.test(src), `57.2 ${routePath} no longer imports the SQLite prototype layer`);
    assert(!/better-sqlite3/.test(src), `57.2 ${routePath} no longer opens lendenclub_p2p.db`);

    const mod: any = await import(file);
    for (const method of METHODS) {
      const handler = mod[method];
      if (typeof handler !== 'function') {
        assert(false, `57.2 ${routePath} exports a fail-closed ${method} handler`);
        continue;
      }
      const req = new Request(`http://localhost:3000${routePath}`, {
        method,
        headers: { 'content-type': 'application/json', 'x-client-ip': '203.0.113.7' },
        body: method === 'GET' ? undefined : JSON.stringify({ amount: 100000, loanId: 'L1', pin: '1234' }),
      });
      const res: Response = await handler(req);
      const body: any = await res.json();
      assert(
        res.status === 410 && body.success === false && body.code === LEGACY_ROUTE_DECOMMISSIONED_CODE,
        `57.2 ${method} ${routePath} fails closed with 410 ${LEGACY_ROUTE_DECOMMISSIONED_CODE}`
      );
    }
  }

  // Remaining SQLite-layer importers must be limited to the dev-only persona switch.
  const apiRoot = path.join(ROOT, 'src/app/api');
  const importers: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'route.ts' && /from '@\/lib\/db'/.test(fs.readFileSync(p, 'utf8'))) {
        importers.push(path.relative(apiRoot, p));
      }
    }
  };
  walk(apiRoot);
  assert(
    importers.length === 1 && importers[0] === path.join('role', 'switch', 'route.ts'),
    `57.2 only the dev-gated persona switch still imports @/lib/db (found: ${importers.join(', ') || 'none'})`
  );

  // Model A guards must remain intact (regression guard).
  const modelA: Array<[string, string]> = [
    ['fmpp/invest', 'POST'],
    ['v1/marketplace/auto-invest', 'POST'],
    ['v1/marketplace/pools', 'POST'],
  ];
  for (const [dir, method] of modelA) {
    const mod: any = await import(path.join(apiRoot, dir, 'route.ts'));
    const res: Response = await mod[method](new Request(`http://localhost:3000/api/${dir}`, { method }));
    assert(res.status === 403, `57.2 Model A guard /api/${dir} still returns 403`);
  }

  console.log(`\n  Phase 57 suite: ${passed} passed, ${failed} failed`);
  return { passed, failed, errors };
}
