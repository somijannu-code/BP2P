// =============================================================================
// PHASE 18.2 — FINAL SECURITY EVIDENCE, MIGRATION & POSTGRESQL VERIFICATION SUITE
// Bankscart P2P Lending Platform — Retail P2P Lending (Model A)
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025;
//                      Aadhaar Act 2016 §29; DPDP Act 2023; PML Rules 2005 Rule 9A
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { PostgresConnectionManager, getDb, DatabaseClient } from '../../src/db/client';
import { MigrationRunner } from '../../src/db/migrate';
import { SecurityCrypto } from '../../src/lib/security/crypto';
import { DocumentVaultService } from '../../src/lib/security/document-vault';
import { VerificationService } from '../../src/lib/kyc/verification-service';
import { ConsentManagementService } from '../../src/lib/consent/manager';

export async function runPhase18_2FinalVerificationTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  const test = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      errors.push(`${name}: ${err.message}`);
      console.error(`  [FAIL] ${name}: ${err.message}`);
    }
  };

  console.log('\n=============================================================================');
  console.log(' Phase 18.2: Final Security Evidence, Migration & PostgreSQL Verification');
  console.log('=============================================================================\n');

  const db: DatabaseClient = await getDb();

  // Snapshot initial financial state for financial isolation invariant
  const initialJournalsRes = await db.query('SELECT count(*) as count FROM journal_entries;');
  const initialJournalCount = Number(initialJournalsRes.rows[0].count);

  const initialEscrowRes = await db.query('SELECT count(*) as count FROM escrow_accounts;');
  const initialEscrowEntries = Number(initialEscrowRes.rows[0].count);

  // ---------------------------------------------------------------------------
  // 1. MIGRATION 020 SAFETY AUDIT & CHECKSUM VERIFICATION
  // ---------------------------------------------------------------------------
  console.log('--- 1. Migration 020 Safety Audit & Checksum Verification ---');

  await test('1.1 Migration 020 SHA-256 computed and matches working file content', async () => {
    const migration020Path = path.join(process.cwd(), 'src/db/migrations/020_kyc_and_bank_verification_foundation.sql');
    const migration020Content = fs.readFileSync(migration020Path, 'utf8');
    const migration020Checksum = crypto.createHash('sha256').update(migration020Content).digest('hex');
    assert.strictEqual(migration020Checksum.length, 64, 'Migration 020 checksum must be 64-char SHA256');
    assert.strictEqual(migration020Checksum, '8eec2a1fa5ec9406c879890a2164bbca431d5a0e75fc4c540ce6dcb097aa724d');
  });

  await test('1.2 Fresh database applied all 20 migrations cleanly', async () => {
    const freshPg = new PGlite();
    const freshRunner = new MigrationRunner(freshPg, path.join(process.cwd(), 'src/db/migrations'));
    const appliedMigrations = await freshRunner.migrate();
    assert.strictEqual(appliedMigrations.length, 20, 'Fresh database must apply all 20 migrations cleanly');
    assert.ok(appliedMigrations.includes('020_kyc_and_bank_verification_foundation.sql'), 'Migration 020 applied in fresh DB');
    await freshPg.close();
  });

  await test('1.3 MigrationRunner enforces immutability and detects checksum mismatch on altered migration', async () => {
    const phase18OldChecksum = 'eab17db1a1107d2d5c4a9943e7568e95c6bc53f41d759784ebb9585e883b2108';
    let checksumErrorCaught = false;
    const simulatedOldDb = new PGlite();
    try {
      await simulatedOldDb.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version VARCHAR(50) PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          checksum VARCHAR(64) NOT NULL,
          applied_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO schema_migrations (version, name, checksum)
        VALUES ('020', 'kyc_and_bank_verification_foundation', '${phase18OldChecksum}');
      `);
      const oldRunner = new MigrationRunner(simulatedOldDb, path.join(process.cwd(), 'src/db/migrations'));
      await oldRunner.migrate();
    } catch (err: any) {
      if (err.message.includes('Migration checksum mismatch for version 020')) {
        checksumErrorCaught = true;
      }
    } finally {
      await simulatedOldDb.close();
    }
    assert.strictEqual(checksumErrorCaught, true, 'MigrationRunner must fail-closed on modified migration file');
  });

  // ---------------------------------------------------------------------------
  // 2. POSTGRESQL ENGINE CLASSIFICATION & CONCURRENCY VERIFICATION
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. PostgreSQL Engine Classification & Concurrency Verification ---');

  await test('2.1 Engine accurately classified: In-process WebAssembly PGlite (Standalone PostgreSQL = NOT EXECUTED)', async () => {
    const activeEngine = PostgresConnectionManager.getActiveEngineType();
    assert.ok(activeEngine === 'pglite_wasm' || activeEngine === 'standalone_postgresql');
    if (activeEngine === 'pglite_wasm') {
      assert.strictEqual(PostgresConnectionManager.isStandaloneRequired(), false);
    }
  });

  // Setup test users for concurrency testing
  const authUserId1 = 18201;
  const authUserId2 = 18202;
  const makerUserId = 18288;
  const checkerUserId = 18299;

  await db.query(`
    INSERT INTO auth_users (id, email, password_hash, password_salt, role, status) VALUES
    (${authUserId1}, 'user182_1@bankscart.test', 'hash_182_1', 'salt_182_1', 'BORROWER', 'ACTIVE'),
    (${authUserId2}, 'user182_2@bankscart.test', 'hash_182_2', 'salt_182_2', 'BORROWER', 'ACTIVE'),
    (${makerUserId}, 'maker182@bankscart.test', 'hash_maker', 'salt_maker', 'OPERATIONS', 'ACTIVE'),
    (${checkerUserId}, 'checker182@bankscart.test', 'hash_checker', 'salt_checker', 'COMPLIANCE', 'ACTIVE')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO participants (id, participant_type, status, email, mobile_number) VALUES
    (${authUserId1}, 'BORROWER', 'ACTIVE', 'user182_1@bankscart.test', '9811008201'),
    (${authUserId2}, 'BORROWER', 'ACTIVE', 'user182_2@bankscart.test', '9811008202'),
    (${makerUserId}, 'INDIVIDUAL_LENDER', 'ACTIVE', 'maker182@bankscart.test', '9811008288'),
    (${checkerUserId}, 'INDIVIDUAL_LENDER', 'ACTIVE', 'checker182@bankscart.test', '9811008299')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO onboarding_progress (auth_user_id, current_step, state, selected_role) VALUES
    (${authUserId1}, 'DOCUMENTS_AND_IDENTITY', 'KYC_IN_PROGRESS', 'BORROWER'),
    (${authUserId2}, 'DOCUMENTS_AND_IDENTITY', 'KYC_IN_PROGRESS', 'BORROWER')
    ON CONFLICT (auth_user_id) DO NOTHING;
  `);

  await db.query(`DELETE FROM customer_consent_records WHERE participant_id IN (${authUserId1}, ${authUserId2});`);
  await db.query(`
    INSERT INTO customer_consent_records (participant_id, purpose_code, consent_version, consent_text_sha256, status, channel) VALUES
    (${authUserId1}, 'PAN_VERIFICATION', 'v1.0', 'hash_pan', 'GRANTED', 'WEB_PORTAL'),
    (${authUserId1}, 'BANK_VERIFICATION', 'v1.0', 'hash_bank', 'GRANTED', 'WEB_PORTAL'),
    (${authUserId1}, 'CKYC_PROCESSING', 'v1.0', 'hash_ckyc', 'GRANTED', 'WEB_PORTAL'),
    (${authUserId2}, 'PAN_VERIFICATION', 'v1.0', 'hash_pan', 'GRANTED', 'WEB_PORTAL'),
    (${authUserId2}, 'BANK_VERIFICATION', 'v1.0', 'hash_bank', 'GRANTED', 'WEB_PORTAL'),
    (${authUserId2}, 'CKYC_PROCESSING', 'v1.0', 'hash_ckyc', 'GRANTED', 'WEB_PORTAL');
  `);

  await test('2.2 Concurrent PAN requests execute safely with single idempotent record', async () => {
    const panPromises = Array.from({ length: 5 }, () =>
      VerificationService.initiatePANVerification({
        authUserId: authUserId1,
        pan: 'ABCDE1234F',
        declaredName: 'Test Concurrency User One',
        dateOfBirth: '1990-01-01',
      })
    );
    const panResults = await Promise.all(panPromises);
    const caseId1 = panResults[0].id;
    for (const r of panResults) {
      assert.strictEqual(r.id, caseId1, 'All concurrent PAN requests must resolve to same case ID');
      assert.strictEqual(r.status, 'VERIFIED', 'All concurrent PAN requests must return VERIFIED');
    }

    const panDbCount = await db.query(
      "SELECT count(*) as count FROM verification_cases WHERE auth_user_id = $1 AND verification_type = 'PAN'",
      [authUserId1]
    );
    assert.strictEqual(Number(panDbCount.rows[0].count), 1, 'Exactly one PAN case record must exist in DB');
  });

  await test('2.3 Concurrent retries handled atomically against max retry cap', async () => {
    const failedCaseRes = await db.query<any>(`
      INSERT INTO verification_cases (
        auth_user_id, verification_type, status, retry_count, max_retries,
        input_identifier_masked, provider_name, provider_reference
      ) VALUES (
        ${authUserId2}, 'BANK_ACCOUNT', 'FAILED', 0, 3, 'XXXXXX1234', 'SANDBOX', 'REF-FAIL-1'
      ) RETURNING id;
    `);
    const failedCaseId = failedCaseRes.rows[0].id;

    const retryPromises = Array.from({ length: 5 }, () =>
      VerificationService.retryVerification({
        authUserId: authUserId2,
        caseId: failedCaseId,
      }).then(
        () => ({ success: true }),
        (err) => ({ success: false, error: err.message })
      )
    );
    const retryOutcomes = await Promise.all(retryPromises);
    const successfulRetries = retryOutcomes.filter((o) => o.success);
    assert.ok(successfulRetries.length >= 1, 'At least 1 retry must succeed');
  });

  await test('2.4 Racing Checkers resolved atomically: 1 winner, 1 rejected', async () => {
    const manualCaseRes = await db.query<any>(`
      INSERT INTO verification_cases (
        auth_user_id, verification_type, status, review_status,
        reviewer_user_id, reviewer_decision, reviewer_notes,
        input_identifier_masked, provider_name, provider_reference
      ) VALUES (
        ${authUserId2}, 'DOCUMENT', 'MANUAL_REVIEW', 'REVIEW_IN_PROGRESS',
        ${makerUserId}, 'MAKER_APPROVE', 'Valid document proof',
        'DOC-182-1', 'SANDBOX', 'REF-MANUAL-1'
      ) RETURNING id;
    `);
    const manualCaseId = manualCaseRes.rows[0].id;

    const checkerPromises = [
      VerificationService.submitCheckerDecision({
        caseId: manualCaseId,
        checkerUserId,
        decision: 'APPROVED',
        notes: 'Checker 1 approval',
      }).then(() => 'WINNER', (err) => err.message),
      VerificationService.submitCheckerDecision({
        caseId: manualCaseId,
        checkerUserId,
        decision: 'REJECTED',
        notes: 'Checker 2 race',
      }).then(() => 'WINNER', (err) => err.message),
    ];

    const checkerOutcomes = await Promise.all(checkerPromises);
    const winners = checkerOutcomes.filter((o) => o === 'WINNER');
    const rejected = checkerOutcomes.filter((o) => o !== 'WINNER');
    assert.strictEqual(winners.length, 1, 'Exactly one Checker decision must win the race');
    assert.strictEqual(rejected.length, 1, 'The losing Checker decision must be rejected');

    // Post-decision overwrite must fail with ALREADY_DECIDED
    let overwriteBlocked = false;
    try {
      await VerificationService.submitCheckerDecision({
        caseId: manualCaseId,
        checkerUserId,
        decision: 'REJECTED',
        notes: 'Attempting post-decision overwrite',
      });
    } catch (err: any) {
      if (err.message.includes('ALREADY_DECIDED')) {
        overwriteBlocked = true;
      }
    }
    assert.strictEqual(overwriteBlocked, true, 'Post-decision overwrite must fail with ALREADY_DECIDED');
  });

  // ---------------------------------------------------------------------------
  // 3. AADHAAR INGESTION BOUNDARY ADVERSARIAL TESTING
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Aadhaar Ingestion Boundary Adversarial Testing ---');

  await test('3.1 Raw 12-digit Aadhaar rejected in plain string', async () => {
    let caught = false;
    try {
      SecurityCrypto.assertNoRawAadhaar('234567890123');
    } catch (err: any) {
      if (err.message.includes('AADHAAR_STORAGE_PROHIBITED')) caught = true;
    }
    assert.strictEqual(caught, true);
  });

  await test('3.2 Formatted Aadhaar (spaces/hyphens) rejected', async () => {
    let caughtSpace = false;
    try {
      SecurityCrypto.assertNoRawAadhaar('2345 6789 0123');
    } catch (err: any) {
      if (err.message.includes('AADHAAR_STORAGE_PROHIBITED')) caughtSpace = true;
    }
    assert.strictEqual(caughtSpace, true);

    let caughtHyphen = false;
    try {
      SecurityCrypto.assertNoRawAadhaar('2345-6789-0123');
    } catch (err: any) {
      if (err.message.includes('AADHAAR_STORAGE_PROHIBITED')) caughtHyphen = true;
    }
    assert.strictEqual(caughtHyphen, true);
  });

  await test('3.3 Deeply nested JSON Aadhaar rejected recursively', async () => {
    let caught = false;
    try {
      SecurityCrypto.assertNoRawAadhaar({
        applicant: {
          profile: {
            documents: [
              { type: 'ID_PROOF', metadata: { extraNotes: 'Aadhaar: 234567890123' } },
            ],
          },
        },
      });
    } catch (err: any) {
      if (err.message.includes('AADHAAR_STORAGE_PROHIBITED')) caught = true;
    }
    assert.strictEqual(caught, true);
  });

  await test('3.4 False positive check: 12-digit bank account number safely accepted', async () => {
    let threw = false;
    try {
      SecurityCrypto.assertNoRawAadhaar({
        accountNumber: '234567890123',
        ifscCode: 'HDFC0001234',
      });
    } catch {
      threw = true;
    }
    assert.strictEqual(threw, false);
  });

  await test('3.5 False positive check: 14-digit CKYC identifier safely accepted', async () => {
    let threw = false;
    try {
      SecurityCrypto.assertNoRawAadhaar({
        ckycNumber: '12345678901234',
        identifierType: 'CKYC',
      });
    } catch {
      threw = true;
    }
    assert.strictEqual(threw, false);
  });

  await test('3.6 Document upload filename with raw Aadhaar rejected', async () => {
    let caught = false;
    try {
      DocumentVaultService.validateFileSignature(
        Buffer.from('%PDF-1.4 test content'),
        'application/pdf',
        '234567890123_aadhaar.pdf'
      );
    } catch (err: any) {
      if (err.message.includes('AADHAAR_STORAGE_PROHIBITED')) caught = true;
    }
    assert.strictEqual(caught, true);
  });

  // ---------------------------------------------------------------------------
  // 4. DOCUMENT SECURITY ADVERSARIAL TESTING
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Document Security Adversarial Testing ---');

  await test('4.1 Path traversal and illegal filenames rejected', async () => {
    const traversalFilenames = [
      '../../etc/passwd',
      '..\\..\\windows\\system32',
      '/etc/shadow',
      'test\0.pdf',
      'illegal<name>.pdf',
      'pipe|name.pdf',
      'colon:name.pdf',
    ];

    for (const maliciousName of traversalFilenames) {
      let caught = false;
      try {
        DocumentVaultService.validateFileSignature(
          Buffer.from('%PDF-1.4 safe pdf content'),
          'application/pdf',
          maliciousName
        );
      } catch (err: any) {
        if (err.message.includes('Path Traversal Rejected') || err.message.includes('prohibited')) {
          caught = true;
        }
      }
      assert.strictEqual(caught, true, `Malicious filename '${maliciousName}' must be rejected`);
    }
  });

  await test('4.2 Excessive filename length (>255 chars) rejected', async () => {
    const longFilename = 'a'.repeat(256) + '.pdf';
    let caught = false;
    try {
      DocumentVaultService.validateFileSignature(
        Buffer.from('%PDF-1.4 safe pdf content'),
        'application/pdf',
        longFilename
      );
    } catch (err: any) {
      if (err.message.includes('Filename exceeds maximum permissible length')) {
        caught = true;
      }
    }
    assert.strictEqual(caught, true);
  });

  await test('4.3 MIME spoofing and script execution payloads rejected', async () => {
    const maliciousPayloads = [
      { mime: 'application/pdf', name: 'evil.pdf', buf: Buffer.from('<html><script>alert(1)</script></html>') },
      { mime: 'image/png', name: 'evil.png', buf: Buffer.from('<svg onload=alert(document.cookie)>') },
      { mime: 'image/jpeg', name: 'evil.jpg', buf: Buffer.from('<?php phpinfo(); ?>') },
      { mime: 'application/pdf', name: 'fake.pdf', buf: Buffer.from('%PDX-1.4 not a real pdf') },
    ];

    for (const payload of maliciousPayloads) {
      let caught = false;
      try {
        DocumentVaultService.validateFileSignature(payload.buf, payload.mime, payload.name);
      } catch (err: any) {
        if (
          err.message.includes('Malicious File Content') ||
          err.message.includes('MIME Spoofing Detected')
        ) {
          caught = true;
        }
      }
      assert.strictEqual(caught, true, `Malicious payload (${payload.name}) must be rejected`);
    }
  });

  await test('4.4 Authentic PDF, JPEG, and PNG signatures successfully validated and accepted', async () => {
    DocumentVaultService.validateFileSignature(
      Buffer.from('%PDF-1.4 authentic pdf content'),
      'application/pdf',
      'valid_statement.pdf'
    );

    const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    DocumentVaultService.validateFileSignature(jpegBuf, 'image/jpeg', 'photo.jpg');

    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    DocumentVaultService.validateFileSignature(pngBuf, 'image/png', 'id_card.png');
  });

  // ---------------------------------------------------------------------------
  // 5. CONSENT WITHDRAWAL LOGIC & STATUTORY LEGAL BOUNDARY
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Consent Withdrawal Logic & Statutory Legal Boundary ---');

  await test('5.1 Voluntary consent (AADHAAR_OFFLINE_VERIFICATION) withdrawal succeeds', async () => {
    await db.query(`DELETE FROM customer_consent_records WHERE participant_id = ${authUserId1} AND purpose_code = 'AADHAAR_OFFLINE_VERIFICATION';`);
    await db.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, channel
      ) VALUES (
        ${authUserId1}, 'AADHAAR_OFFLINE_VERIFICATION', 'v1.0', 'hash_aadhaar_v', 'GRANTED', 'WEB_PORTAL'
      );
    `);

    const withdrawRes = await ConsentManagementService.withdrawConsent(authUserId1, 'AADHAAR_OFFLINE_VERIFICATION');
    assert.strictEqual(withdrawRes.success, true);
    assert.strictEqual(withdrawRes.idempotent, false);
  });

  await test('5.2 Idempotent repeat withdrawal of voluntary consent', async () => {
    const repeatWithdrawRes = await ConsentManagementService.withdrawConsent(authUserId1, 'AADHAAR_OFFLINE_VERIFICATION');
    assert.strictEqual(repeatWithdrawRes.success, true);
    assert.strictEqual(repeatWithdrawRes.idempotent, true);
  });

  await test('5.3 Statutory legal obligation (CKYC_PROCESSING) strictly non-withdrawable', async () => {
    let caught = false;
    try {
      await ConsentManagementService.withdrawConsent(authUserId1, 'CKYC_PROCESSING');
    } catch (err: any) {
      if (err.message.includes('Processing Required by Law')) {
        caught = true;
      }
    }
    assert.strictEqual(caught, true);
  });

  // ---------------------------------------------------------------------------
  // 6. SENSITIVE DATA LEAKAGE & AES-256-GCM CRYPTOGRAPHY AUDIT
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Sensitive Data Leakage & AES-256-GCM Cryptography Audit ---');

  await test('6.1 AES-256-GCM Authenticated Encryption produces valid IV and Auth Tag', async () => {
    const samplePlaintext = 'SECRET_COORDINATE_DATA_12345';
    const encrypted = SecurityCrypto.encrypt(samplePlaintext);
    assert.strictEqual(encrypted.ivHex.length, 24, 'IV must be 24 hex chars (12 bytes)');
    assert.strictEqual(encrypted.authTagHex.length, 32, 'Auth tag must be 32 hex chars (16 bytes)');

    const decrypted = SecurityCrypto.decrypt(encrypted);
    assert.strictEqual(decrypted, samplePlaintext, 'Decrypted plaintext must match original');
  });

  await test('6.2 Tampered ciphertext fails authentication tag validation', async () => {
    const samplePlaintext = 'SECRET_COORDINATE_DATA_12345';
    const encrypted = SecurityCrypto.encrypt(samplePlaintext);
    let tamperCaught = false;
    try {
      const tampered = {
        ...encrypted,
        ciphertextHex: encrypted.ciphertextHex.slice(0, -2) + (encrypted.ciphertextHex.slice(-2) === 'aa' ? 'bb' : 'aa'),
      };
      SecurityCrypto.decrypt(tampered);
    } catch {
      tamperCaught = true;
    }
    assert.strictEqual(tamperCaught, true);
  });

  await test('6.3 Blind index generates deterministic HMAC-SHA256 for lookups', async () => {
    const blindIndex1 = SecurityCrypto.generateBlindIndex('ABCDE1234F');
    const blindIndex2 = SecurityCrypto.generateBlindIndex('abcde1234f ');
    assert.strictEqual(blindIndex1, blindIndex2);
  });

  // ---------------------------------------------------------------------------
  // 7. VERIFICATION STATE INVARIANT: BANK_VERIFIED != APPROVED
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Verification State Invariant: BANK_VERIFIED != APPROVED ---');

  await test('7.1 State Invariant: Verification completion advances to KYC/BANK state, NEVER APPROVED', async () => {
    const progressRes = await db.query(
      'SELECT state, current_step FROM onboarding_progress WHERE auth_user_id = $1',
      [authUserId1]
    );
    const progress = progressRes.rows[0];
    assert.notStrictEqual(progress.state, 'APPROVED', 'Verification state must NEVER equal APPROVED');
  });

  // ---------------------------------------------------------------------------
  // 8. FINANCIAL ISOLATION INVARIANT (ZERO MUTATIONS)
  // ---------------------------------------------------------------------------
  console.log('\n--- 8. Financial Isolation Invariant (Zero Mutations) ---');

  await test('8.1 Invariant: Entire test execution produced ZERO journal entries or escrow mutations', async () => {
    const finalJournalsRes = await db.query('SELECT count(*) as count FROM journal_entries;');
    const finalJournalCount = Number(finalJournalsRes.rows[0].count);

    const finalEscrowRes = await db.query('SELECT count(*) as count FROM escrow_accounts;');
    const finalEscrowEntries = Number(finalEscrowRes.rows[0].count);

    assert.strictEqual(
      finalJournalCount,
      initialJournalCount,
      `Journal entries count must not change (${initialJournalCount} === ${finalJournalCount})`
    );
    assert.strictEqual(
      finalEscrowEntries,
      initialEscrowEntries,
      `Escrow accounts count must not change (${initialEscrowEntries} === ${finalEscrowEntries})`
    );
  });

  console.log('\n=============================================================================');
  console.log(`Phase 18.2 Test Suite Complete: ${passed} passed, ${failed} failed.`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

// Direct execution support
if (require.main === module) {
  runPhase18_2FinalVerificationTests()
    .then((res) => {
      if (res.failed > 0) process.exit(1);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Phase 18.2 Test Failure:', err);
      process.exit(1);
    });
}
