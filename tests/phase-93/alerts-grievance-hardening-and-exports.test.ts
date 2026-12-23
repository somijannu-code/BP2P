// =============================================================================
// Phase 93: Staff alert bell, grievance route hardening, & audit-logged CSV exports.
// Verifies:
//   - GET /api/v1/admin/alerts enforces auth & role scoping (no cross-role leakage)
//   - POST /api/v1/compliance/grievances keeps route-level CSRF + throttle + audit;
//     GET does not run mutation CSRF or write throttle
//   - GET /api/v1/admin/exports/[kind] enforces kind validation, RBAC, PII masking,
//     CSV formula-injection neutralization, and audit_events logging
//   - ADMIN_PAGE_ACCESS, AdminAppShell, and admin export buttons are wired properly
// =============================================================================

import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { TotpMfa } from '../../src/lib/auth/totp';
import { ADMIN_PAGE_ACCESS } from '../../src/lib/admin/page-access';
import { GET as getAlerts } from '../../src/app/api/v1/admin/alerts/route';
import { GET as getExport } from '../../src/app/api/v1/admin/exports/[kind]/route';
import { POST as postGrievance } from '../../src/app/api/v1/compliance/grievances/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function mkReq(url: string, method: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export async function runPhase93AlertsExportsHardeningTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 93: Staff alerts, grievance route hardening & CSV exports');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const check = async (name: string, fn: () => boolean | Promise<boolean>) => {
    try {
      const ok = await fn();
      if (ok) { passed++; console.log(`  ✓ ${name}`); }
      else { failed++; errors.push(`P93 ${name}`); console.log(`  ✗ ${name}`); }
    } catch (err: any) {
      failed++;
      errors.push(`P93 ${name}: ${err?.message || err}`);
      console.log(`  ✗ ${name}: ${err?.message || err}`);
    }
  };

  await check('P93-01 POST grievances has CSRF/throttle/audit; GET does not apply write guards', () => {
    const src = read('src/app/api/v1/compliance/grievances/route.ts');
    const [getPart, postPart] = src.split('export async function POST(');
    return (
      Boolean(getPart && postPart) &&
      !getPart.includes('requireCsrfForCookieMutation') &&
      !getPart.includes('grievanceWrite') &&
      postPart.includes('RBACGuard.requireCsrfForCookieMutation(req, auth)') &&
      postPart.includes('THROTTLE_RULES.grievanceWrite') &&
      postPart.includes("StructuredLogger.audit('GRIEVANCE_SUBMITTED'") &&
      postPart.includes('RBACGuard.handleAuthError(err)')
    );
  });

  await check('P93-02 ADMIN_PAGE_ACCESS, alert bell, and Export CSV buttons are wired', () => {
    const shell = read('src/components/admin/AdminAppShell.tsx');
    const bPage = read('src/app/admin/borrowers/page.tsx');
    const lPage = read('src/app/admin/lenders/page.tsx');
    const gPage = read('src/app/admin/grievances/page.tsx');
    const aPage = read('src/app/admin/audit-logs/page.tsx');
    return (
      ADMIN_PAGE_ACCESS['/admin/alerts']?.permission === 'VIEW_EXECUTIVE_OVERVIEW' &&
      ADMIN_PAGE_ACCESS['/admin/alerts']?.api === '/api/v1/admin/alerts' &&
      shell.includes('notificationsHref="/admin/alerts"') &&
      shell.includes('unreadCount={alertCount}') &&
      bPage.includes('<AdminCsvExportButton kind="borrowers"') &&
      lPage.includes('<AdminCsvExportButton kind="lenders"') &&
      gPage.includes('<AdminCsvExportButton kind="grievances"') &&
      aPage.includes('<AdminCsvExportButton kind="audit-logs"') &&
      read('src/components/admin/AdminCsvExportButton.tsx').includes('/api/v1/admin/exports/${kind}')
    );
  });

  const db = await PostgresConnectionManager.getClient();
  const auth = new StagingAuthService(db);
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const pw = 'StrongPass!93#Test';

  const b1 = await auth.registerCustomer({ email: `p93.b1.${tag}@sandbox.test`, password: pw, role: 'BORROWER', emailVerified: true });
  await db.query(`UPDATE participants SET mobile_number = $1 WHERE id = $2;`, ['9876543210', b1.user.participant_id]);
  const b1Tok = (await auth.login({ email: b1.user.email, password: pw })).token || '';

  const groProv = await auth.provisionPrivilegedAccount({ email: `p93.gro.${tag}@sandbox.test`, password: pw, role: 'GRO', enableMfa: true, allowBootstrap: true });
  const groTok = (await auth.login({ email: groProv.user.email, password: pw, totpCode: TotpMfa.generateCode(groProv.mfaSecret!) })).token || '';

  const adminProv = await auth.provisionPrivilegedAccount({ email: `p93.admin.${tag}@sandbox.test`, password: pw, role: 'ADMIN', enableMfa: true, allowBootstrap: true });
  const adminTok = (await auth.login({ email: adminProv.user.email, password: pw, totpCode: TotpMfa.generateCode(adminProv.mfaSecret!) })).token || '';

  // Seed a grievance with a CSV formula-injection subject and make it past the 48h ack target.
  const subRes = await postGrievance(mkReq('/api/v1/compliance/grievances', 'POST', b1Tok, {
    action: 'SUBMIT',
    category: 'OTHER',
    subject: `=SUM(1,1) ${tag}`,
    description: 'Testing overdue alert and CSV formula neutralization.',
  }));
  const ticketId = String((await subRes.json())?.ticket?.id || '');
  await db.query(
    `UPDATE grievance_tickets SET acknowledgment_due_at = CURRENT_TIMESTAMP - INTERVAL '72 hours' WHERE id = $1;`,
    [ticketId]
  );

  await check('P93-03 /api/v1/admin/alerts denies unauth (401) and customer (403)', async () => {
    const u = await getAlerts(mkReq('/api/v1/admin/alerts', 'GET'));
    const c = await getAlerts(mkReq('/api/v1/admin/alerts', 'GET', b1Tok));
    return u.status === 401 && c.status === 403;
  });

  await check('P93-04 /api/v1/admin/alerts scopes queues to GRO role and flags overdue complaint', async () => {
    const r = await getAlerts(mkReq('/api/v1/admin/alerts', 'GET', groTok));
    const j = await r.json();
    const keys = new Set<string>((j.items || []).map((i: any) => i.key));
    return (
      r.status === 200 &&
      j.success === true &&
      j.urgentCount >= 1 &&
      keys.has('grievances_ack_overdue') &&
      !keys.has('underwriting_pending') &&
      !keys.has('income_verifications_pending') &&
      !keys.has('kyc_pending')
    );
  });

  await check('P93-05 /api/v1/admin/exports/[kind] validates kind (400) and blocks unauthorized roles (403)', async () => {
    const bad = await getExport(
      mkReq('/api/v1/admin/exports/unknown', 'GET', adminTok),
      { params: Promise.resolve({ kind: 'unknown' }) }
    );
    const cust = await getExport(
      mkReq('/api/v1/admin/exports/borrowers', 'GET', b1Tok),
      { params: Promise.resolve({ kind: 'borrowers' }) }
    );
    const groAudit = await getExport(
      mkReq('/api/v1/admin/exports/audit-logs', 'GET', groTok),
      { params: Promise.resolve({ kind: 'audit-logs' }) }
    );
    return bad.status === 400 && cust.status === 403 && groAudit.status === 403;
  });

  await check('P93-06 borrowers CSV masks mobile and writes immutable audit_events entry', async () => {
    const r = await getExport(
      mkReq('/api/v1/admin/exports/borrowers', 'GET', adminTok),
      { params: Promise.resolve({ kind: 'borrowers' }) }
    );
    const csv = await r.text();
    const auditRows = (await db.query<any>(
      `SELECT id FROM audit_events WHERE action_type = 'ADMIN_CSV_EXPORT_DOWNLOADED' AND target_entity_id = 'borrowers' ORDER BY id DESC LIMIT 1;`
    )).rows;
    return (
      r.status === 200 &&
      String(r.headers.get('content-type') || '').includes('text/csv') &&
      r.headers.get('x-content-type-options') === 'nosniff' &&
      r.headers.get('cache-control') === 'no-store' &&
      !csv.includes('9876543210') &&
      csv.includes('XXXXXX3210') &&
      auditRows.length === 1
    );
  });

  await check('P93-07 grievances CSV neutralizes leading formula characters', async () => {
    const r = await getExport(
      mkReq('/api/v1/admin/exports/grievances', 'GET', groTok),
      { params: Promise.resolve({ kind: 'grievances' }) }
    );
    const csv = await r.text();
    return r.status === 200 && csv.includes(`"'=SUM(1,1) ${tag}"`) && !csv.includes(`"=SUM(1,1) ${tag}"`);
  });

  console.log(`\nPhase 93 Summary: ${passed} passed, ${failed} failed\n`);
  return { passed, failed, errors };
}
