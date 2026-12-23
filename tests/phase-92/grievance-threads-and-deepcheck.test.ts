// =============================================================================
// Phase 92: Deep-check hygiene fixes & grievance reply threads.
// Verifies:
//   - No raw console.error in API routes fixed (integrations, deepvue webhook)
//   - CSPRNG used for agreement number suffix
//   - /admin/grievances allows resolving REOPENED complaints
//   - Grievance reply thread API enforces ownership/role, persists replies,
//     notifies customer on staff reply, and blocks replies on CLOSED tickets
//   - REOPEN writes a reply-thread entry instead of mutating description
// =============================================================================

import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { TotpMfa } from '../../src/lib/auth/totp';
import { POST as postGrievance } from '../../src/app/api/v1/compliance/grievances/route';
import { PATCH as patchAdminGrievance } from '../../src/app/api/v1/admin/grievances/route';
import { GET as getMessages, POST as postMessage } from '../../src/app/api/v1/compliance/grievances/[id]/messages/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function mkReq(url: string, method: string, token: string, body?: unknown) {
  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export async function runPhase92DeepCheckAndThreadsTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 92: Deep-check fixes & grievance reply threads');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const check = async (name: string, fn: () => boolean | Promise<boolean>) => {
    try {
      const ok = await fn();
      if (ok) { passed++; console.log(`  ✓ ${name}`); }
      else { failed++; errors.push(`P92 ${name}`); console.log(`  ✗ ${name}`); }
    } catch (err: any) {
      failed++;
      errors.push(`P92 ${name}: ${err?.message || err}`);
      console.log(`  ✗ ${name}: ${err?.message || err}`);
    }
  };

  await check('P92-01 integrations & deepvue webhook use StructuredLogger (no console.error)', () => {
    const a = read('src/app/api/v1/admin/integrations/route.ts');
    const b = read('src/app/api/v1/webhooks/deepvue/workflow-run/route.ts');
    return !/console\.error\(/.test(a) && !/console\.error\(/.test(b) && a.includes('StructuredLogger.') && b.includes('StructuredLogger.');
  });

  await check('P92-02 agreement-service uses crypto.randomInt (no Math.random)', () => {
    const src = read('src/lib/agreements/agreement-service.ts');
    return !/Math\.random\(/.test(src) && src.includes('crypto.randomInt(');
  });

  await check('P92-03 admin grievances screen lets GRO resolve REOPENED tickets & mounts GrievanceThread', () => {
    const src = read('src/app/admin/grievances/page.tsx');
    return src.includes("'REOPENED'") && src.includes('<GrievanceThread');
  });

  const db = await PostgresConnectionManager.getClient();
  const auth = new StagingAuthService(db);
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const pw = 'StrongPass!92#Test';

  const b1 = await auth.registerCustomer({ email: `p92.b1.${tag}@sandbox.test`, password: pw, role: 'BORROWER', emailVerified: true });
  const b2 = await auth.registerCustomer({ email: `p92.b2.${tag}@sandbox.test`, password: pw, role: 'BORROWER', emailVerified: true });
  const b1Tok = (await auth.login({ email: b1.user.email, password: pw })).token || '';
  const b2Tok = (await auth.login({ email: b2.user.email, password: pw })).token || '';

  const groProv = await auth.provisionPrivilegedAccount({ email: `p92.gro.${tag}@sandbox.test`, password: pw, role: 'GRO', enableMfa: true, allowBootstrap: true });
  const groTok = (await auth.login({ email: groProv.user.email, password: pw, totpCode: TotpMfa.generateCode(groProv.mfaSecret!) })).token || '';

  const subRes = await postGrievance(mkReq('/api/v1/compliance/grievances', 'POST', b1Tok, {
    action: 'SUBMIT',
    category: 'OTHER',
    subject: `Thread test ${tag}`,
    description: 'Original complaint description kept intact.',
  }));
  const ticketId = String((await subRes.json())?.ticket?.id || '');

  await check('P92-04 customer & GRO exchange replies; unrelated customer gets 403', async () => {
    const cPost = await postMessage(
      mkReq(`/api/v1/compliance/grievances/${ticketId}/messages`, 'POST', b1Tok, { messageText: 'Sharing extra detail about my complaint.' }),
      { params: Promise.resolve({ id: ticketId }) }
    );
    const foreignGet = await getMessages(
      mkReq(`/api/v1/compliance/grievances/${ticketId}/messages`, 'GET', b2Tok),
      { params: Promise.resolve({ id: ticketId }) }
    );
    const sPost = await postMessage(
      mkReq(`/api/v1/compliance/grievances/${ticketId}/messages`, 'POST', groTok, { messageText: 'We received your detail and are checking it.' }),
      { params: Promise.resolve({ id: ticketId }) }
    );
    const listRes = await getMessages(
      mkReq(`/api/v1/compliance/grievances/${ticketId}/messages`, 'GET', b1Tok),
      { params: Promise.resolve({ id: ticketId }) }
    );
    const list = (await listRes.json())?.messages || [];
    const notif = (await db.query<any>(
      `SELECT id FROM in_app_notifications WHERE recipient_id = $1 AND event_key LIKE $2;`,
      [b1.user.participant_id, `GRIEVANCE_REPLIED:grievance:${ticketId}:%`]
    )).rows;
    return cPost.status === 201 && foreignGet.status === 403 && sPost.status === 201 && list.length === 2 && notif.length >= 1;
  });

  await check('P92-05 REOPEN records a thread message without mutating original description', async () => {
    await patchAdminGrievance(mkReq('/api/v1/admin/grievances', 'PATCH', groTok, { ticketId, status: 'ACKNOWLEDGED', assignToSelf: true }));
    await patchAdminGrievance(mkReq('/api/v1/admin/grievances', 'PATCH', groTok, { ticketId, status: 'RESOLVED', resolutionSummary: 'First resolution provided during synthetic test.' }));
    const r = await postGrievance(mkReq('/api/v1/compliance/grievances', 'POST', b1Tok, { action: 'REOPEN', ticketId, reason: 'Issue still happens after the first resolution.' }));
    const t = (await db.query<any>(`SELECT status, description FROM grievance_tickets WHERE id = $1;`, [ticketId])).rows[0];
    const msgs = (await db.query<any>(`SELECT message_text FROM grievance_messages WHERE ticket_id = $1 ORDER BY id DESC LIMIT 1;`, [ticketId])).rows[0];
    return r.status === 200 && t.status === 'REOPENED' && t.description === 'Original complaint description kept intact.' && String(msgs?.message_text || '').startsWith('[Reopened]');
  });

  await check('P92-06 replies are blocked with 409 once ticket is CLOSED', async () => {
    await patchAdminGrievance(mkReq('/api/v1/admin/grievances', 'PATCH', groTok, { ticketId, status: 'RESOLVED', resolutionSummary: 'Second resolution after reviewing reopened ticket.' }));
    await patchAdminGrievance(mkReq('/api/v1/admin/grievances', 'PATCH', groTok, { ticketId, status: 'CLOSED', resolutionSummary: 'Second resolution after reviewing reopened ticket.' }));
    const blocked = await postMessage(
      mkReq(`/api/v1/compliance/grievances/${ticketId}/messages`, 'POST', b1Tok, { messageText: 'Trying to reply after closure.' }),
      { params: Promise.resolve({ id: ticketId }) }
    );
    return blocked.status === 409;
  });

  console.log(`\nPhase 92 Summary: ${passed} passed, ${failed} failed\n`);
  return { passed, failed, errors };
}
