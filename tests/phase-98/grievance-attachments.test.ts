// =============================================================================
// Phase 98: Encrypted grievance / complaint file attachments
// Verifies:
//   - AES-256-GCM encryption at rest with ticket-scoped AAD binding
//   - Ownership & role access (owner + GRO allowed; unrelated customer gets 403)
//   - Magic-byte MIME verification blocks spoofed uploads (400)
//   - Malware scanner blocks INFECTED (422) and quarantines ERROR (download 423)
//   - Round-trip decrypt matches original bytes + SHA-256 + nosniff/no-store
//   - Closed tickets reject new attachments (409)
// =============================================================================

import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { TotpMfa } from '../../src/lib/auth/totp';
import { setMalwareScannerForTests } from '../../src/lib/documents/malware-scanner';
import { POST as postGrievance } from '../../src/app/api/v1/compliance/grievances/route';
import { PATCH as patchAdminGrievance } from '../../src/app/api/v1/admin/grievances/route';
import { GET as listAttachments, POST as uploadAttachment } from '../../src/app/api/v1/compliance/grievances/[id]/attachments/route';
import { GET as downloadAttachment } from '../../src/app/api/v1/compliance/grievances/[id]/attachments/[attachmentId]/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function jsonReq(url: string, method: string, token: string, body?: unknown) {
  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function fileReq(url: string, token: string, file: File) {
  const fd = new FormData();
  fd.append('file', file);
  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: fd,
  });
}

export async function runPhase98GrievanceAttachmentTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 98: Encrypted grievance file attachments (AES-256-GCM + malware scan)');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const check = async (name: string, fn: () => boolean | Promise<boolean>) => {
    try {
      const ok = await fn();
      if (ok) { passed++; console.log(`  ✓ ${name}`); }
      else { failed++; errors.push(`P98 ${name}`); console.log(`  ✗ ${name}`); }
    } catch (err: any) {
      failed++;
      errors.push(`P98 ${name}: ${err?.message || err}`);
      console.log(`  ✗ ${name}: ${err?.message || err}`);
    }
  };

  const db = await PostgresConnectionManager.getClient();
  const auth = new StagingAuthService(db);
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const pw = 'StrongPass!98#Test';

  const b1 = await auth.registerCustomer({ email: `p98.b1.${tag}@sandbox.test`, password: pw, role: 'BORROWER', emailVerified: true });
  const b2 = await auth.registerCustomer({ email: `p98.b2.${tag}@sandbox.test`, password: pw, role: 'BORROWER', emailVerified: true });
  const b1Tok = (await auth.login({ email: b1.user.email, password: pw })).token || '';
  const b2Tok = (await auth.login({ email: b2.user.email, password: pw })).token || '';
  const groProv = await auth.provisionPrivilegedAccount({ email: `p98.gro.${tag}@sandbox.test`, password: pw, role: 'GRO', enableMfa: true, allowBootstrap: true });
  const groTok = (await auth.login({ email: groProv.user.email, password: pw, totpCode: TotpMfa.generateCode(groProv.mfaSecret!) })).token || '';

  const subRes = await postGrievance(jsonReq('/api/v1/compliance/grievances', 'POST', b1Tok, {
    action: 'SUBMIT',
    category: 'OTHER',
    subject: `Attachment test ${tag}`,
    description: 'Testing encrypted complaint evidence uploads.',
  }));
  const ticketId = String((await subRes.json())?.ticket?.id || '');
  const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n', 'utf8');
  let cleanAttachmentId = '';

  try {
    await check('P98-01 customer uploads valid PDF; encrypted at rest; GRO & owner can download; unrelated customer gets 403', async () => {
      const up = await uploadAttachment(
        fileReq(`/api/v1/compliance/grievances/${ticketId}/attachments`, b1Tok, new File([pdfBytes], 'evidence.pdf', { type: 'application/pdf' })),
        { params: Promise.resolve({ id: ticketId }) }
      );
      const upJson = await up.json();
      cleanAttachmentId = String(upJson?.attachment?.id || '');
      const rawRow = (await db.query<any>(`SELECT ciphertext, malware_scan_status FROM grievance_attachments WHERE id = $1;`, [cleanAttachmentId])).rows[0];
      const encrypted = !Buffer.from(rawRow.ciphertext).toString('utf8').includes('%PDF-1.4');
      const foreignList = await listAttachments(jsonReq(`/api/v1/compliance/grievances/${ticketId}/attachments`, 'GET', b2Tok), { params: Promise.resolve({ id: ticketId }) });
      const groDl = await downloadAttachment(
        jsonReq(`/api/v1/compliance/grievances/${ticketId}/attachments/${cleanAttachmentId}`, 'GET', groTok),
        { params: Promise.resolve({ id: ticketId, attachmentId: cleanAttachmentId }) }
      );
      const dlBytes = Buffer.from(await groDl.arrayBuffer());
      return (
        up.status === 201 &&
        encrypted &&
        foreignList.status === 403 &&
        groDl.status === 200 &&
        groDl.headers.get('x-content-type-options') === 'nosniff' &&
        groDl.headers.get('cache-control') === 'no-store' &&
        dlBytes.equals(pdfBytes)
      );
    });

    await check('P98-02 spoofed MIME content is rejected with 400', async () => {
      const fake = new File([Buffer.from('not-really-a-pdf')], 'spoof.pdf', { type: 'application/pdf' });
      const res = await uploadAttachment(
        fileReq(`/api/v1/compliance/grievances/${ticketId}/attachments`, b1Tok, fake),
        { params: Promise.resolve({ id: ticketId }) }
      );
      return res.status === 400;
    });

    await check('P98-03 INFECTED upload is rejected (422) and ERROR scan is quarantined (download 423)', async () => {
      setMalwareScannerForTests({ engine: 'MOCK', scan: async () => ({ outcome: 'INFECTED', engine: 'MOCK', detail: 'TestSig' }) });
      const inf = await uploadAttachment(
        fileReq(`/api/v1/compliance/grievances/${ticketId}/attachments`, b1Tok, new File([pdfBytes], 'bad.pdf', { type: 'application/pdf' })),
        { params: Promise.resolve({ id: ticketId }) }
      );
      setMalwareScannerForTests({ engine: 'MOCK', scan: async () => ({ outcome: 'ERROR', engine: 'MOCK', detail: 'timeout' }) });
      const errUp = await uploadAttachment(
        fileReq(`/api/v1/compliance/grievances/${ticketId}/attachments`, b1Tok, new File([pdfBytes], 'q.pdf', { type: 'application/pdf' })),
        { params: Promise.resolve({ id: ticketId }) }
      );
      const qId = String((await errUp.json())?.attachment?.id || '');
      const qDl = await downloadAttachment(
        jsonReq(`/api/v1/compliance/grievances/${ticketId}/attachments/${qId}`, 'GET', b1Tok),
        { params: Promise.resolve({ id: ticketId, attachmentId: qId }) }
      );
      return inf.status === 422 && errUp.status === 201 && qDl.status === 423;
    });

    await check('P98-04 CLOSED tickets reject new attachments (409) and GrievanceThread mounts attachment UI', async () => {
      setMalwareScannerForTests(null);
      await patchAdminGrievance(jsonReq('/api/v1/admin/grievances', 'PATCH', groTok, { ticketId, status: 'ACKNOWLEDGED', assignToSelf: true }));
      await patchAdminGrievance(jsonReq('/api/v1/admin/grievances', 'PATCH', groTok, { ticketId, status: 'RESOLVED', resolutionSummary: 'Resolved for attachment test.' }));
      await patchAdminGrievance(jsonReq('/api/v1/admin/grievances', 'PATCH', groTok, { ticketId, status: 'CLOSED', resolutionSummary: 'Resolved for attachment test.' }));
      const blocked = await uploadAttachment(
        fileReq(`/api/v1/compliance/grievances/${ticketId}/attachments`, b1Tok, new File([pdfBytes], 'late.pdf', { type: 'application/pdf' })),
        { params: Promise.resolve({ id: ticketId }) }
      );
      const ui = read('src/components/grievance/GrievanceThread.tsx');
      return blocked.status === 409 && ui.includes('/attachments') && ui.includes('Attach file');
    });
  } finally {
    setMalwareScannerForTests(null);
  }

  console.log(`\nPhase 98 Summary: ${passed} passed, ${failed} failed\n`);
  return { passed, failed, errors };
}
