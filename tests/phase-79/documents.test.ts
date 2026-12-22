// Phase 79: KYC files kept encrypted (migration 066), access-checked short-lived links with an
// access log, malware scanning (ClamAV adapter, fake clamd here), and customer document PDFs.
import * as fs from 'fs';
import * as path from 'path';
import net from 'net';
import crypto from 'crypto';
import { PostgresConnectionManager } from '../../src/db/client';
import { DocumentVault } from '../../src/lib/security/document-vault';
import { issueKycDocumentLink, downloadKycDocument, KycDocumentAccessError, LEGACY_NOT_STORED_MESSAGE } from '../../src/lib/documents/kyc-document-store';
import { ClamAvScanner, NotConfiguredScanner, setMalwareScannerForTests, configuredMalwareScanner } from '../../src/lib/documents/malware-scanner';
import { uploadErrorResponse } from '../../src/lib/documents/upload-errors';
import { renderPdf } from '../../src/lib/documents/pdf/render';
import {
  borrowerStatementSpec, noDuesCertificateSpec, interestCertificateSpec, loanAgreementSpec, interestCertificatePdf,
} from '../../src/lib/documents/pdf/customer-documents';

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(256)]);

/** Minimal clamd: reads a zINSTREAM stream, answers per mode. */
function fakeClamd(mode: 'clean' | 'infected' | 'silent'): Promise<{ port: number; close: () => void; bytesSeen: () => number }> {
  let seen = 0;
  const server = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    let headerDone = false;
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!headerDone) {
        const z = buf.indexOf(0);
        if (z < 0) return;
        buf = buf.subarray(z + 1);
        headerDone = true;
      }
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0);
        if (len === 0) {
          if (mode === 'clean') sock.end('stream: OK\0');
          else if (mode === 'infected') sock.end('stream: Eicar-Test-Signature FOUND\0');
          else sock.end();
          return;
        }
        if (buf.length < 4 + len) return;
        seen += len;
        buf = buf.subarray(4 + len);
      }
    });
    sock.on('error', () => {});
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const port = (server.address() as net.AddressInfo).port;
    resolve({ port, close: () => server.close(), bytesSeen: () => seen });
  }));
}

export async function runPhase79DocumentTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`79D ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 220)}`); console.log(`  ✗ ${name}`); }
  };
  const savedEnv = { ...process.env };
  process.env.DOCUMENT_VAULT_MASTER_KEY = crypto.randomBytes(48).toString('base64');
  process.env.DOCUMENT_VAULT_TOKEN_SECRET = crypto.randomBytes(48).toString('base64');
  const db: any = await PostgresConnectionManager.getClient();
  try {
    const tag = crypto.randomBytes(3).toString('hex');
    const mkParticipant = async (n: number) => Number((await db.query(
      `INSERT INTO participants (participant_type, mobile_number, email, status) VALUES ('BORROWER', $1, $2, 'PENDING_VERIFICATION') RETURNING id;`,
      [`8${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`, `p79.${n}.${tag}@sandbox.test`]
    )).rows[0].id);
    const owner = await mkParticipant(1);
    const other = await mkParticipant(2);
    const ownerActor = { userId: 900001, role: 'BORROWER', participantId: String(owner) };
    const otherActor = { userId: 900002, role: 'BORROWER', participantId: String(other) };
    const staffActor = { userId: 900003, role: 'KYC_OFFICER', participantId: null };
    const lenderStaffLike = { userId: 900004, role: 'FINANCE_OPERATOR', participantId: null };

    // ---- Schema ----------------------------------------------------------------------------------
    const def = (await db.query(`SELECT column_default FROM information_schema.columns WHERE table_name = 'kyc_documents' AND column_name = 'malware_scan_status';`)).rows[0];
    check('79D.1 migration 066: scan status defaults to PENDING, never CLEAN', /PENDING/.test(String(def?.column_default)), def);
    const sql = read('src/db/migrations/066_kyc_document_storage_and_scanning.sql');
    check('79D.2 migration 066 is additive (no DROP TABLE / DROP COLUMN)', !/DROP\s+(TABLE|COLUMN)/i.test(sql));

    // ---- Store, encrypted at rest, no scanner = SKIPPED ---------------------------------------------
    setMalwareScannerForTests(new NotConfiguredScanner());
    const doc = await DocumentVault.uploadDocument({ participantId: owner, documentType: 'PAN_CARD', fileName: 'pan.png', mimeType: 'image/png', fileBuffer: PNG }, db);
    const row = (await db.query(`SELECT d.has_stored_file, d.malware_scan_status, b.ciphertext, b.plaintext_sha256 FROM kyc_documents d JOIN kyc_document_blobs b ON b.document_id = d.id WHERE d.id = $1;`, [doc.id])).rows[0];
    const ct = row ? Buffer.from(row.ciphertext) : Buffer.alloc(0);
    check('79D.3 upload keeps the file bytes, encrypted (not the plaintext)', Boolean(row?.has_stored_file) && ct.length >= PNG.length && !ct.includes(PNG.subarray(8, 40)), { has: row?.has_stored_file, len: ct.length });
    check('79D.4 without a scanner the file is recorded SKIPPED, not CLEAN', row?.malware_scan_status === 'SKIPPED', row?.malware_scan_status);

    // ---- Access control, links, download, log --------------------------------------------------------
    const link = await issueKycDocumentLink(db, String(doc.id), ownerActor);
    const token = new URL(link.url, 'http://x').searchParams.get('token') || '';
    const file = await downloadKycDocument(db, String(doc.id), ownerActor, token);
    check('79D.5 owner gets a short-lived link and the exact original bytes', file.bytes.equals(PNG) && new Date(link.expiresAt).getTime() - Date.now() <= 5 * 60 * 1000 + 1000);
    const refusal = async (fn: () => Promise<unknown>) => { try { await fn(); return null; } catch (e) { return e instanceof KycDocumentAccessError ? e : (e as Error); } };
    const e1 = await refusal(() => issueKycDocumentLink(db, String(doc.id), otherActor));
    check('79D.6 another customer is refused as not found', e1 instanceof KycDocumentAccessError && e1.status === 404, (e1 as any)?.code);
    const e2 = await refusal(() => downloadKycDocument(db, String(doc.id), otherActor, token));
    check('79D.7 a link is bound to the user it was issued to', e2 instanceof KycDocumentAccessError && e2.status === 403, (e2 as any)?.code);
    const staffLink = await issueKycDocumentLink(db, String(doc.id), staffActor);
    const staffFile = await downloadKycDocument(db, String(doc.id), staffActor, new URL(staffLink.url, 'http://x').searchParams.get('token') || '');
    check('79D.8 KYC staff can open it', staffFile.bytes.equals(PNG));
    const e3 = await refusal(() => issueKycDocumentLink(db, String(doc.id), lenderStaffLike));
    check('79D.9 staff outside the KYC roles are refused', e3 instanceof KycDocumentAccessError && e3.status === 404);
    const expired = DocumentVault.generateSecureAccessToken(String(doc.id), ownerActor.userId, -1).token;
    const e4 = await refusal(() => downloadKycDocument(db, String(doc.id), ownerActor, expired));
    check('79D.10 an expired link is refused', e4 instanceof KycDocumentAccessError && e4.status === 403);
    const log = (await db.query(`SELECT outcome, COUNT(*)::int AS n FROM kyc_document_access_log WHERE document_id = $1 GROUP BY outcome;`, [doc.id])).rows;
    const n = (o: string) => Number(log.find((r: any) => r.outcome === o)?.n || 0);
    check('79D.11 every grant and refusal is logged', n('GRANTED') >= 4 && n('DENIED') >= 4, log);

    // ---- Legacy rows without bytes -------------------------------------------------------------------
    const legacy = (await db.query(
      `INSERT INTO kyc_documents (participant_id, document_type, file_name, mime_type, file_size_bytes, file_hash_sha256, storage_vault_path, is_encrypted, encryption_algorithm, malware_scan_status, verification_status)
       VALUES ($1, 'PAN_CARD', 'old.png', 'image/png', 10, $2, 'legacy', TRUE, 'AES-256-GCM', 'SKIPPED', 'PENDING') RETURNING id;`,
      [owner, 'a'.repeat(64)]
    )).rows[0].id;
    const e5 = await refusal(() => issueKycDocumentLink(db, String(legacy), ownerActor));
    check('79D.12 a file uploaded before storage says it was not stored', e5 instanceof KycDocumentAccessError && e5.status === 410 && e5.message === LEGACY_NOT_STORED_MESSAGE);

    // ---- Upload checks ------------------------------------------------------------------------------------
    const bad = await refusal(() => DocumentVault.uploadDocument({ participantId: owner, documentType: 'PAN_CARD', fileName: 'fake.png', mimeType: 'image/png', fileBuffer: Buffer.from('not really a png file') }, db));
    check('79D.13 a file whose bytes do not match its type is rejected (422)', uploadErrorResponse(bad)?.status === 422);
    const big = await refusal(() => DocumentVault.uploadDocument({ participantId: owner, documentType: 'PAN_CARD', fileName: 'big.png', mimeType: 'image/png', fileBuffer: Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]) }, db));
    check('79D.14 a file over 10 MB is rejected (413)', uploadErrorResponse(big)?.status === 413);

    // ---- ClamAV adapter against a fake clamd ---------------------------------------------------------------
    const clean = await fakeClamd('clean');
    const r1 = await new ClamAvScanner('127.0.0.1', clean.port, 3000).scan(Buffer.concat([PNG, Buffer.alloc(150 * 1024)]));
    check('79D.15 clamd INSTREAM: clean file is CLEAN and every byte was streamed', r1.outcome === 'CLEAN' && clean.bytesSeen() === PNG.length + 150 * 1024, { r1, seen: clean.bytesSeen() });
    setMalwareScannerForTests(new ClamAvScanner('127.0.0.1', clean.port, 3000));
    const cleanDoc = await DocumentVault.uploadDocument({ participantId: owner, documentType: 'PAN_CARD', fileName: 'clean.png', mimeType: 'image/png', fileBuffer: PNG }, db);
    check('79D.16 a scanned clean upload is recorded CLEAN with the engine', cleanDoc.malwareScanStatus === 'CLEAN');
    clean.close();

    const infected = await fakeClamd('infected');
    setMalwareScannerForTests(new ClamAvScanner('127.0.0.1', infected.port, 3000));
    const before = Number((await db.query(`SELECT COUNT(*)::int AS n FROM kyc_documents WHERE participant_id = $1;`, [owner])).rows[0].n);
    const e6 = await refusal(() => DocumentVault.uploadDocument({ participantId: owner, documentType: 'PAN_CARD', fileName: 'eicar.png', mimeType: 'image/png', fileBuffer: PNG }, db));
    const after = Number((await db.query(`SELECT COUNT(*)::int AS n FROM kyc_documents WHERE participant_id = $1;`, [owner])).rows[0].n);
    check('79D.17 an infected file is rejected (422) and nothing is stored', uploadErrorResponse(e6)?.status === 422 && before === after, { before, after });
    infected.close();

    const silent = await fakeClamd('silent');
    setMalwareScannerForTests(new ClamAvScanner('127.0.0.1', silent.port, 3000));
    const qDoc = await DocumentVault.uploadDocument({ participantId: owner, documentType: 'PAN_CARD', fileName: 'q.png', mimeType: 'image/png', fileBuffer: PNG }, db);
    check('79D.18 a scanner error quarantines the file (never CLEAN)', qDoc.malwareScanStatus === 'QUARANTINED');
    const e7 = await refusal(() => issueKycDocumentLink(db, String(qDoc.id), ownerActor));
    check('79D.19 a quarantined file cannot be opened', e7 instanceof KycDocumentAccessError && e7.status === 423);
    silent.close();
    const unreachable = await new ClamAvScanner('127.0.0.1', 1, 1000).scan(PNG);
    check('79D.20 an unreachable scanner is an ERROR, not CLEAN', unreachable.outcome === 'ERROR');
    setMalwareScannerForTests(null);
    check('79D.21 no CLAMAV_HOST means the not-configured scanner', configuredMalwareScanner({} as any).engine === 'NONE' && configuredMalwareScanner({ CLAMAV_HOST: 'clamd' } as any).engine === 'CLAMAV');

    // ---- PDFs ------------------------------------------------------------------------------------------------
    const flat = (spec: any) => JSON.stringify(spec);
    const st = {
      loan: { agreementNumber: 'BKC-P2P-TEST-1', principalPaise: '4000000', interestRateBps: 1350, tenureMonths: 12, emiPaise: '358208', processingFeePaise: '80000', disbursedOn: '2026-12-18' },
      entries: [{ date: '2026-12-18', description: 'Loan paid out', debitPaise: '4000000', creditPaise: '0' }],
      installments: [{ installmentNumber: 1, dueDate: '2027-01-17', principalPaise: '313208', interestPaise: '45000', emiPaise: '358208', paidPaise: '358208', outstandingPaise: '0', status: 'PAID' }],
      totals: { paidPaise: '358208', outstandingPaise: '3686792' }, coolingOffExit: null,
      byFinancialYear: [{ financialYear: '2026-27', interestPaidPaise: '45000', principalPaidPaise: '313208' }], generatedOn: '2026-12-22',
    };
    const sSpec = flat(borrowerStatementSpec(st));
    check('79D.22 statement PDF carries the loan, EMI, paise-exact amounts and the FY summary', sSpec.includes('BKC-P2P-TEST-1') && sSpec.includes('₹3,582.08') && sSpec.includes('₹450.00') && sSpec.includes('17 Jan 2027') && sSpec.includes('2026-27'));
    const nSpec = flat(noDuesCertificateSpec({ agreementId: '2', agreementNumber: 'BKC-2', principalPaise: '1000000', tenureMonths: 1, totalRepaidPaise: '1011250', nocNumber: 'NOC-BKC-1', issuedAt: '2026-12-18T10:00:00Z', borrowerName: 'Test Borrower', panMasked: 'XXXXX1234X' }));
    check('79D.23 no-dues PDF carries the certificate number, name, PAN mask and totals', nSpec.includes('NOC-BKC-1') && nSpec.includes('Test Borrower') && nSpec.includes('XXXXX1234X') && nSpec.includes('₹10,112.50') && nSpec.includes('1 month'));
    const iSpec = flat(interestCertificateSpec({ name: 'Tara', participantRef: 'L-000045' }, { financialYear: '2026-27', period: { label: 'FY 2026-27' }, loans: [{ loan: 'BKC-1', payouts: 1, interestPaise: '11250', principalPaise: '1000000' }], totalInterestPaise: '56250', totalPrincipalReturnedPaise: '1313208', taxDeductedPaise: '0', basis: 'basis' }));
    check('79D.24 interest certificate PDF keeps paise (₹112.50, ₹562.50)', iSpec.includes('₹112.50') && iSpec.includes('₹562.50') && iSpec.includes('L-000045'));
    const aSpec = flat(loanAgreementSpec({ agreement_number: 'BKC-A', status: 'DISBURSED' }, { version_number: 2, content_hash: 'f'.repeat(64), rendered_agreement_text: 'LOAN AGREEMENT\nClause 1. Terms.' }));
    check('79D.25 agreement PDF is the published text, with version and content hash', aSpec.includes('Clause 1. Terms.') && aSpec.includes('v2') && aSpec.includes('ffffffffffffffff'));
    let threw = false;
    try { loanAgreementSpec({ agreement_number: 'X' }, { version_number: 1, rendered_agreement_text: '' }); } catch { threw = true; }
    check('79D.26 no PDF for an agreement with no published text', threw);
    const pdf = await interestCertificatePdf({ name: 'Tara', participantRef: 'L-1' }, { financialYear: '2026-27', loans: [], totalInterestPaise: '0', totalPrincipalReturnedPaise: '0', taxDeductedPaise: '0' });
    const txt = pdf.toString('latin1');
    check('79D.27 renders a valid PDF marked as sandbox in the sandbox', txt.startsWith('%PDF-') && /%%EOF\s*$/.test(txt) && txt.includes('sandbox'));
    const live = (await renderPdf({ title: 'T', reference: 'R', blocks: [{ kind: 'paragraph', text: 'x' }], sandbox: false })).toString('latin1');
    check('79D.28 the sandbox mark is not added outside the sandbox', live.startsWith('%PDF-') && !live.includes('sandbox'));

    // ---- Routes keep their checks before the PDF branch ------------------------------------------------------
    const order = (file: string, guard: RegExp) => { const s = read(file); const g = s.search(guard); const p = s.indexOf("=== 'pdf'"); return g > 0 && p > g; };
    check('79D.29 every PDF branch sits after the route\'s own access check',
      order('src/app/api/v1/borrower/loans/[id]/statement/route.ts', /requireBorrowerParticipantId/) &&
      order('src/app/api/v1/borrower/repayments/noc/route.ts', /requireBorrowerParticipantId/) &&
      order('src/app/api/v1/lender/interest-certificate/route.ts', /resolveLender\(/) &&
      order('src/app/api/v1/agreements/[id]/route.ts', /FORBIDDEN_IDOR/));
    check('79D.30 the no-dues PDF only serves one of the caller\'s own certificates', /nocsForBorrower\(String\(borrowerId\)\)[\s\S]{0,400}certificates\.find/.test(read('src/app/api/v1/borrower/repayments/noc/route.ts')));
    const pkg = JSON.parse(read('package.json'));
    check('79D.31 pdfkit is pinned and kept out of the bundle', pkg.dependencies?.pdfkit === '0.21.0' && /serverExternalPackages:[^\]]*'pdfkit'/.test(read('next.config.js')));
    check('79D.32 the embedded fonts ship with their licence', fs.existsSync(path.join(ROOT, 'assets/fonts/geist/OFL.txt')) && fs.existsSync(path.join(ROOT, 'assets/fonts/geist/Geist-Regular.ttf')));
  } catch (e: any) {
    errors.push(`79D UNEXPECTED: ${String(e?.stack || e).slice(0, 400)}`);
    console.log(`  ✗ unexpected error: ${String(e?.message || e)}`);
  } finally {
    setMalwareScannerForTests(null);
    for (const k of ['DOCUMENT_VAULT_MASTER_KEY', 'DOCUMENT_VAULT_TOKEN_SECRET']) {
      if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k];
    }
  }
  return { passed, failed: errors.length, errors };
}

if (require.main === module) {
  (process.env as any).NODE_ENV = 'test';
  runPhase79DocumentTests().then((r) => { console.log(`Phase 79 documents: ${r.passed} passed, ${r.failed} failed`); if (r.failed) { console.log(r.errors.join('\n')); process.exit(1); } process.exit(0); });
}
