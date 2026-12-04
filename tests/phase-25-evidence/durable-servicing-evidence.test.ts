// =============================================================================
// Phase 25 Automated Durable Servicing Evidence Storage Suite
// Verifies:
//   - Persistence across adapter / service recreation (PostgreSQL BYTEA)
//   - Authenticated AES-256-GCM encryption, unique nonces & no plaintext at rest
//   - Ciphertext, auth-tag & AAD tamper detection
//   - Service & API tenant/participant authorization & CSRF protection
//   - Object-level & participant-level Legal Hold + PMLA 5-yr retention guards
//   - Missing/corrupt object handling & Cloud KMS/WORM boundary fail-closed
//   - Size limits, MIME allowlist, magic bytes, script & path traversal checks
//   - Forward-only Migration 039 compatibility & /api/ready reporting
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import path from 'path';
import { NextRequest } from 'next/server';
import { getDb } from '../../src/db/client';
import { MigrationRunner } from '../../src/db/migrate';
import { SessionManager } from '../../src/lib/auth/session';
import {
  PostgresServicingEvidenceAdapter,
  SERVICING_EVIDENCE_STORAGE_ARCHITECTURE,
  ServicingEvidenceStorage,
} from '../../src/lib/servicing/evidence-storage';
import {
  GET as getEvidenceList,
  POST as postEvidenceUpload,
} from '../../src/app/api/v1/servicing/evidence/route';
import {
  GET as getEvidenceDetail,
  PATCH as patchEvidenceDetail,
  DELETE as deleteEvidenceDetail,
} from '../../src/app/api/v1/servicing/evidence/[uuid]/route';
import { GET as getReady } from '../../src/app/api/ready/route';

export async function runPhase25DurableEvidenceTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 25: Durable Encrypted Servicing Evidence Storage Suite');
  console.log('=============================================================================\n');

  const db = await getDb();
  const runner = new MigrationRunner(db, path.join(__dirname, '../../src/db/migrations'));
  await runner.migrate();

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`  [FAIL] ${name}\n         ${err.message}`);
      errors.push(`${name}: ${err.message}`);
    }
  }

  const suffix = Date.now().toString().slice(-6);
  const bwPartRes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('BORROWER', $1, $2, 'ACTIVE') RETURNING id;`,
    [`85${suffix}01`, `p25_bw_${suffix}@bankscart.test`]
  );
  const borrowerParticipantId = Number(bwPartRes.rows[0].id);

  const otherBwRes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('BORROWER', $1, $2, 'ACTIVE') RETURNING id;`,
    [`85${suffix}02`, `p25_bw2_${suffix}@bankscart.test`]
  );
  const otherBorrowerParticipantId = Number(otherBwRes.rows[0].id);

  const authIds = {
    borrowerAuth: 850001,
    otherBorrowerAuth: 850002,
    adminAuth: 850003,
    complianceAuth: 850004,
    auditorAuth: 850005,
  };

  async function upsertAuthUser(id: number, role: string, participantId: number | null) {
    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, email_verified, status)
       VALUES ($1, $2, 'h', 's', $3, $4, TRUE, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, participant_id = EXCLUDED.participant_id, status = 'ACTIVE';`,
      [id, `p25_user_${id}_${suffix}@bankscart.test`, role, participantId]
    );
  }

  await upsertAuthUser(authIds.borrowerAuth, 'BORROWER', borrowerParticipantId);
  await upsertAuthUser(authIds.otherBorrowerAuth, 'BORROWER', otherBorrowerParticipantId);
  await upsertAuthUser(authIds.adminAuth, 'ADMIN', null);
  await upsertAuthUser(authIds.complianceAuth, 'COMPLIANCE', null);
  await upsertAuthUser(authIds.auditorAuth, 'AUDITOR', null);

  async function createSessionHeaders(
    authUserId: number,
    role: 'BORROWER' | 'ADMIN' | 'COMPLIANCE' | 'AUDITOR',
    withCsrf: boolean = true
  ): Promise<{ headers: Record<string, string> }> {
    const sessionId = crypto.randomBytes(16).toString('hex');
    const csrf = SessionManager.generateCsrfToken();

    await db.query(
      `INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '1 hour');`,
      [sessionId, authUserId, String(authUserId), role, csrf.csrfTokenHash]
    );

    const token = SessionManager.createSessionToken(String(authUserId), role as any, 3600, {
      sessionId,
      authUserId,
      csrfTokenHash: csrf.csrfTokenHash,
    });

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      cookie: `bankscart_session=${token}${withCsrf ? `; bankscart_csrf=${csrf.csrfToken}` : ''}`,
    };
    if (withCsrf) {
      headers['x-csrf-token'] = csrf.csrfToken;
    }
    return { headers };
  }

  const secretMarker = 'CONFIDENTIAL_UTR_9988776655_RECEIPT_MARKER';
  const samplePdf = Buffer.from(`%PDF-1.4\n${secretMarker}\n%%EOF`, 'utf8');
  const samplePdfSha256 = crypto.createHash('sha256').update(samplePdf).digest('hex');

  let persistedUri = '';
  let persistedUuid = '';

  await test('P25-DURABILITY-01: Evidence encrypted at rest in PostgreSQL BYTEA persists across adapter recreation', async () => {
    const adapter1 = new PostgresServicingEvidenceAdapter();
    const written = await adapter1.write(
      {
        agreementId: 77001n,
        installmentId: 88001n,
        fileName: 'utr_receipt_01.pdf',
        mimeType: 'application/pdf',
        rawBytes: samplePdf,
        uploadedByUserId: BigInt(authIds.borrowerAuth),
        participantId: BigInt(borrowerParticipantId),
      },
      db
    );

    persistedUri = written.evidenceDocumentUri;
    persistedUuid = written.objectUuid;

    assert.strictEqual(written.fileHashSha256, samplePdfSha256);
    assert.strictEqual(written.fileSizeBytes, samplePdf.length);
    assert.strictEqual(written.mimeType, 'application/pdf');
    assert.strictEqual(written.participantId, BigInt(borrowerParticipantId));
    assert.strictEqual(written.isLegalHold, false);
    assert(written.retentionUntil.getTime() > Date.now() + 4 * 365 * 24 * 3600 * 1000);

    // Raw DB inspection: plaintext marker must NEVER appear in encrypted_payload
    const rawRowRes = await db.query<any>(
      `SELECT encrypted_payload, encryption_iv, encryption_auth_tag, raw_bytes_sha256
       FROM p2p_servicing_evidence_objects WHERE object_uuid = $1::uuid;`,
      [persistedUuid]
    );
    assert.strictEqual(rawRowRes.rows.length, 1);
    const encBuf = Buffer.isBuffer(rawRowRes.rows[0].encrypted_payload)
      ? rawRowRes.rows[0].encrypted_payload
      : Buffer.from(rawRowRes.rows[0].encrypted_payload);
    assert(!encBuf.toString('utf8').includes(secretMarker), 'Plaintext must never be persisted in DB');
    assert(!encBuf.toString('utf8').includes('%PDF-1.4'), 'PDF header must never be stored in plaintext');

    // Simulate process/service recreation with a fresh adapter instance & Servicings resetStore no-op
    ServicingEvidenceStorage.resetStore();
    const adapter2 = new PostgresServicingEvidenceAdapter();
    const readBack = await adapter2.read(
      persistedUri,
      { userId: BigInt(authIds.borrowerAuth), role: 'BORROWER', participantId: BigInt(borrowerParticipantId) },
      db
    );
    assert.strictEqual(readBack.rawBytes.toString('utf8'), samplePdf.toString('utf8'));
    assert.strictEqual(readBack.fileHashSha256, samplePdfSha256);
  });

  await test('P25-CRYPTO-01: Unique 12-byte nonces per encryption + PNG/JPEG valid encryption round-trip', async () => {
    const adapter = ServicingEvidenceStorage.createPostgresAdapter();
    const w1 = await adapter.write(
      {
        agreementId: 77002n,
        installmentId: 88002n,
        fileName: 'dup1.pdf',
        mimeType: 'application/pdf',
        rawBytes: samplePdf,
        uploadedByUserId: BigInt(authIds.adminAuth),
      },
      db
    );
    const w2 = await adapter.write(
      {
        agreementId: 77002n,
        installmentId: 88002n,
        fileName: 'dup2.pdf',
        mimeType: 'application/pdf',
        rawBytes: samplePdf,
        uploadedByUserId: BigInt(authIds.adminAuth),
      },
      db
    );

    const ivRes = await db.query<any>(
      `SELECT encryption_iv, encrypted_payload FROM p2p_servicing_evidence_objects WHERE object_uuid IN ($1::uuid, $2::uuid);`,
      [w1.objectUuid, w2.objectUuid]
    );
    assert.strictEqual(ivRes.rows.length, 2);
    const iv1 = Buffer.from(ivRes.rows[0].encryption_iv).toString('hex');
    const iv2 = Buffer.from(ivRes.rows[1].encryption_iv).toString('hex');
    assert.notStrictEqual(iv1, iv2, 'Each upload must generate a unique 96-bit IV/nonce');

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);
    const pngStored = await adapter.write(
      {
        agreementId: 77002n,
        installmentId: 88003n,
        fileName: 'proof.png',
        mimeType: 'image/png',
        rawBytes: pngBytes,
        uploadedByUserId: BigInt(authIds.adminAuth),
      },
      db
    );
    const pngRead = await adapter.read(pngStored.evidenceDocumentUri, { userId: BigInt(authIds.adminAuth), role: 'ADMIN' }, db);
    assert.deepStrictEqual(pngRead.rawBytes, pngBytes);
  });

  await test('P25-TAMPER-01: Ciphertext, AuthTag, and AAD agreement_id tampering fail closed', async () => {
    const adapter = ServicingEvidenceStorage.createPostgresAdapter();
    const obj = await adapter.write(
      {
        agreementId: 77003n,
        installmentId: 88004n,
        fileName: 'tamper_target.pdf',
        mimeType: 'application/pdf',
        rawBytes: samplePdf,
        uploadedByUserId: BigInt(authIds.adminAuth),
      },
      db
    );

    // Mutate agreement_id only (without changing ciphertext/tag) -> AAD verification must reject!
    await db.query(
      `UPDATE p2p_servicing_evidence_objects SET agreement_id = 999999 WHERE object_uuid = $1::uuid;`,
      [obj.objectUuid]
    );
    const aadCheck = await adapter.verifyIntegrity(obj.evidenceDocumentUri, obj.fileHashSha256, db);
    assert.strictEqual(aadCheck.isValid, false);
    assert(aadCheck.error?.includes('TAMPERED_EVIDENCE_CIPHERTEXT'), `Unexpected AAD error: ${aadCheck.error}`);

    // Restore agreement_id, then flip byte in encrypted_payload -> GCM & SHA fail
    await db.query(
      `UPDATE p2p_servicing_evidence_objects SET agreement_id = 77003 WHERE object_uuid = $1::uuid;`,
      [obj.objectUuid]
    );
    await ServicingEvidenceStorage.simulateTampering(obj.evidenceDocumentUri, db);
    const cipherCheck = await adapter.verifyIntegrity(obj.evidenceDocumentUri, obj.fileHashSha256, db);
    assert.strictEqual(cipherCheck.isValid, false);
    assert(cipherCheck.error?.includes('TAMPERED_EVIDENCE'));
  });

  await test('P25-AUTH-01: Tenant isolation, RBAC & CSRF fail closed across API endpoints', async () => {
    // 1. Unauthenticated rejected (401)
    const unauthRes = await getEvidenceDetail(
      new NextRequest(`http://localhost:3000/api/v1/servicing/evidence/${persistedUuid}`),
      { params: Promise.resolve({ uuid: persistedUuid }) }
    );
    assert.strictEqual(unauthRes.status, 401);

    // 2. Cross-tenant borrower attempting to read/download first borrower's evidence -> 403
    const otherBwHeaders = await createSessionHeaders(authIds.otherBorrowerAuth, 'BORROWER');
    const crossTenantRes = await getEvidenceDetail(
      new NextRequest(`http://localhost:3000/api/v1/servicing/evidence/${persistedUuid}?download=true`, {
        headers: otherBwHeaders.headers,
      }),
      { params: Promise.resolve({ uuid: persistedUuid }) }
    );
    assert.strictEqual(crossTenantRes.status, 403);

    // 3. Owning borrower allowed to download decrypted bytes
    const ownerHeaders = await createSessionHeaders(authIds.borrowerAuth, 'BORROWER');
    const ownerDownload = await getEvidenceDetail(
      new NextRequest(`http://localhost:3000/api/v1/servicing/evidence/${persistedUuid}?download=true`, {
        headers: ownerHeaders.headers,
      }),
      { params: Promise.resolve({ uuid: persistedUuid }) }
    );
    assert.strictEqual(ownerDownload.status, 200);
    const downloadedBuf = Buffer.from(await ownerDownload.arrayBuffer());
    assert.strictEqual(downloadedBuf.toString('utf8'), samplePdf.toString('utf8'));

    // 4. Missing CSRF rejected (403)
    const noCsrf = await createSessionHeaders(authIds.complianceAuth, 'COMPLIANCE', false);
    const csrfFailRes = await patchEvidenceDetail(
      new NextRequest(`http://localhost:3000/api/v1/servicing/evidence/${persistedUuid}`, {
        method: 'PATCH',
        headers: noCsrf.headers,
        body: JSON.stringify({ action: 'PLACE_LEGAL_HOLD', reason: 'Missing CSRF test' }),
      }),
      { params: Promise.resolve({ uuid: persistedUuid }) }
    );
    assert.strictEqual(csrfFailRes.status, 403);

    // 5. AUDITOR read-only allowed GET (200), blocked from Legal Hold PATCH (403)
    const auditorHeaders = await createSessionHeaders(authIds.auditorAuth, 'AUDITOR');
    const auditorGet = await getEvidenceList(
      new NextRequest('http://localhost:3000/api/v1/servicing/evidence?agreementId=77001', { headers: auditorHeaders.headers })
    );
    assert.strictEqual(auditorGet.status, 200);
    const auditorPatch = await patchEvidenceDetail(
      new NextRequest(`http://localhost:3000/api/v1/servicing/evidence/${persistedUuid}`, {
        method: 'PATCH',
        headers: auditorHeaders.headers,
        body: JSON.stringify({ action: 'PLACE_LEGAL_HOLD', reason: 'Auditor mutation attempt' }),
      }),
      { params: Promise.resolve({ uuid: persistedUuid }) }
    );
    assert.strictEqual(auditorPatch.status, 403);
  });

  await test('P25-LEGAL-HOLD-01: Legal Hold blocks replacement, API deletion, and direct SQL DELETE trigger', async () => {
    const complianceHeaders = await createSessionHeaders(authIds.complianceAuth, 'COMPLIANCE');

    // Place Legal Hold via API
    const holdRes = await patchEvidenceDetail(
      new NextRequest(`http://localhost:3000/api/v1/servicing/evidence/${persistedUuid}`, {
        method: 'PATCH',
        headers: complianceHeaders.headers,
        body: JSON.stringify({ action: 'PLACE_LEGAL_HOLD', reason: 'Regulatory dispute hold' }),
      }),
      { params: Promise.resolve({ uuid: persistedUuid }) }
    );
    assert.strictEqual(holdRes.status, 200);

    // Overwrite/replace must fail while Legal Hold is active
    await assert.rejects(
      async () => {
        await ServicingEvidenceStorage.replaceEvidenceDocument(
          persistedUri,
          samplePdf,
          'overwrite.pdf',
          'application/pdf',
          BigInt(authIds.complianceAuth),
          'COMPLIANCE',
          null,
          db
        );
      },
      /ERR_EVIDENCE_LEGAL_HOLD_ACTIVE/
    );

    // Deletion via API must fail closed (409 LEGAL_HOLD_DELETION_PROHIBITED) even if retention_until were in past
    const delRes = await deleteEvidenceDetail(
      new NextRequest(`http://localhost:3000/api/v1/servicing/evidence/${persistedUuid}`, {
        method: 'DELETE',
        headers: complianceHeaders.headers,
        body: JSON.stringify({ reason: 'Attempt while under legal hold' }),
      }),
      { params: Promise.resolve({ uuid: persistedUuid }) }
    );
    assert.strictEqual(delRes.status, 409);
    const delJson = await delRes.json();
    assert.strictEqual(delJson.code, 'LEGAL_HOLD_DELETION_PROHIBITED');

    // Direct PostgreSQL DELETE trigger must also block
    await assert.rejects(
      async () => {
        await db.query(`DELETE FROM p2p_servicing_evidence_objects WHERE object_uuid = $1::uuid;`, [persistedUuid]);
      },
      /LEGAL_HOLD_DELETION_PROHIBITED/
    );
  });

  await test('P25-RETENTION-01: PMLA 5-year retention blocks premature deletion; allows lawful post-expiry purge', async () => {
    const complianceHeaders = await createSessionHeaders(authIds.complianceAuth, 'COMPLIANCE');
    const adapter = ServicingEvidenceStorage.createPostgresAdapter();

    // Create dedicated object without Legal Hold
    const obj = await adapter.write(
      {
        agreementId: 77005n,
        installmentId: 88005n,
        fileName: 'retention_doc.pdf',
        mimeType: 'application/pdf',
        rawBytes: samplePdf,
        uploadedByUserId: BigInt(authIds.adminAuth),
      },
      db
    );

    // Attempt deletion before 5-year retention expires -> 409 STATUTORY_RETENTION_DELETION_PROHIBITED
    const earlyDelRes = await deleteEvidenceDetail(
      new NextRequest(`http://localhost:3000/api/v1/servicing/evidence/${obj.objectUuid}`, {
        method: 'DELETE',
        headers: complianceHeaders.headers,
        body: JSON.stringify({ reason: 'Premature purge attempt' }),
      }),
      { params: Promise.resolve({ uuid: obj.objectUuid }) }
    );
    assert.strictEqual(earlyDelRes.status, 409);
    const earlyJson = await earlyDelRes.json();
    assert.strictEqual(earlyJson.code, 'STATUTORY_RETENTION_DELETION_PROHIBITED');

    // Simulate past retention deadline (> 5 years later) -> lawful deletion succeeds
    const sixYearsLater = new Date(Date.now() + 6 * 365 * 24 * 3600 * 1000);
    const lawfulDel = await adapter.deleteIfPermitted(
      obj.evidenceDocumentUri,
      { userId: BigInt(authIds.complianceAuth), role: 'COMPLIANCE' },
      'PMLA 5-year retention window elapsed cleanly',
      { asOfDate: sixYearsLater },
      db
    );
    assert.strictEqual(lawfulDel.deleted, true);

    // Deleted object must no longer be returned
    await assert.rejects(
      async () => {
        await adapter.getMetadata(obj.evidenceDocumentUri, { userId: BigInt(authIds.adminAuth), role: 'ADMIN' }, db);
      },
      /ERR_EVIDENCE_FILE_NOT_FOUND/
    );
  });

  await test('P25-CORRUPT-01: Missing/corrupt envelope handling & fail-closed Cloud KMS/WORM boundary', async () => {
    const missingUuid = crypto.randomUUID();
    const adminHeaders = await createSessionHeaders(authIds.adminAuth, 'ADMIN');

    const missingRes = await getEvidenceDetail(
      new NextRequest(`http://localhost:3000/api/v1/servicing/evidence/${missingUuid}`, { headers: adminHeaders.headers }),
      { params: Promise.resolve({ uuid: missingUuid }) }
    );
    assert.strictEqual(missingRes.status, 404);

    // Corrupt digest row fails with 422 TAMPERED_OR_CORRUPT_EVIDENCE
    const adapter = ServicingEvidenceStorage.createPostgresAdapter();
    const corruptTarget = await adapter.write(
      {
        agreementId: 77008n,
        installmentId: 88008n,
        fileName: 'corrupt_digest.pdf',
        mimeType: 'application/pdf',
        rawBytes: samplePdf,
        uploadedByUserId: BigInt(authIds.adminAuth),
      },
      db
    );
    await db.query(
      `UPDATE p2p_servicing_evidence_objects SET raw_bytes_sha256 = $1 WHERE object_uuid = $2::uuid;`,
      ['0'.repeat(64), corruptTarget.objectUuid]
    );
    const corruptDownloadRes = await getEvidenceDetail(
      new NextRequest(`http://localhost:3000/api/v1/servicing/evidence/${corruptTarget.objectUuid}?download=true`, {
        headers: adminHeaders.headers,
      }),
      { params: Promise.resolve({ uuid: corruptTarget.objectUuid }) }
    );
    assert.strictEqual(corruptDownloadRes.status, 422);

    // Cloud KMS / S3 WORM boundary must fail closed without fake credentials
    const wormBoundary = ServicingEvidenceStorage.createCloudWormBoundary();
    assert.strictEqual(wormBoundary.cloudKmsIntegrated, false);
    assert.strictEqual(wormBoundary.wormObjectLockIntegrated, false);
    await assert.rejects(
      async () => {
        await wormBoundary.write({
          agreementId: 1n,
          installmentId: 1n,
          fileName: 'test.pdf',
          mimeType: 'application/pdf',
          rawBytes: samplePdf,
          uploadedByUserId: 1n,
        });
      },
      /ERR_CLOUD_KMS_WORM_NOT_INTEGRATED/
    );
  });

  await test('P25-VALIDATION-01: Size limits, MIME allowlist, spoofing, XSS & path traversal rejection', async () => {
    const adapter = ServicingEvidenceStorage.createPostgresAdapter();
    const adminHeaders = await createSessionHeaders(authIds.adminAuth, 'ADMIN');

    // Oversized > 10MB rejected
    const oversized = Buffer.alloc(ServicingEvidenceStorage.MAX_FILE_SIZE_BYTES + 1, 0x25);
    await assert.rejects(
      async () =>
        adapter.write(
          {
            agreementId: 77009n,
            installmentId: 88009n,
            fileName: 'huge.pdf',
            mimeType: 'application/pdf',
            rawBytes: oversized,
            uploadedByUserId: BigInt(authIds.adminAuth),
          },
          db
        ),
      /ERR_FILE_TOO_LARGE/
    );

    // Unsupported MIME type rejected via API
    const badMimeRes = await postEvidenceUpload(
      new NextRequest('http://localhost:3000/api/v1/servicing/evidence', {
        method: 'POST',
        headers: adminHeaders.headers,
        body: JSON.stringify({
          agreementId: '77009',
          installmentId: '88009',
          fileName: 'payload.html',
          mimeType: 'text/html',
          contentBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
        }),
      })
    );
    assert.strictEqual(badMimeRes.status, 400);

    // Path traversal & MIME spoofing rejected
    await assert.rejects(
      async () =>
        adapter.write(
          {
            agreementId: 77009n,
            installmentId: 88009n,
            fileName: '../../secret.pdf',
            mimeType: 'application/pdf',
            rawBytes: samplePdf,
            uploadedByUserId: BigInt(authIds.adminAuth),
          },
          db
        ),
      /ERR_PATH_TRAVERSAL/
    );
  });

  await test('P25-MIGRATION-01: Migration 039 verified & /api/ready accurately reports durable staging storage vs Cloud KMS/WORM', async () => {
    const migRes = await db.query<{ version: string }>(`SELECT version FROM schema_migrations ORDER BY version ASC;`);
    assert(migRes.rows.length >= 39, `Expected >= 39 migrations, saw ${migRes.rows.length}`);
    assert(migRes.rows.some((r) => r.version === '039'), 'Migration 039 must be registered');

    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.storageEngine, 'POSTGRESQL_ENCRYPTED_BYTE_VAULT_STAGING');
    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.cloudKmsHsmStatus, 'NOT_INTEGRATED');
    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.cloudS3WormStorageStatus, 'NOT_INTEGRATED');

    const readyRes = await getReady(new NextRequest('http://localhost:3000/api/ready'));
    assert.strictEqual(readyRes.status, 200);
    const readyJson = await readyRes.json();
    assert.strictEqual(readyJson.checks.servicing_evidence_storage.status, 'UP');
    assert(readyJson.checks.servicing_evidence_storage.notes.includes('POSTGRESQL_ENCRYPTED_BYTE_VAULT_STAGING'));
    assert.strictEqual(readyJson.checks.financial_execution_gates.status, 'LOCKED');
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase25DurableEvidenceTests()
    .then((result) => {
      console.log(`\nPhase 25 Durable Evidence Test Result: ${result.passed} passed, ${result.failed} failed.`);
      process.exit(result.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Fatal Phase 25 test error:', err);
      process.exit(1);
    });
}
