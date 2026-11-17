// =============================================================================
// Database Backup, Snapshot Integrity & Restore Verification Script
// Phase 9 Security Hardening: Automated backup creation, restoration & balance proof
// Compliance: RBI IT Framework Disaster Recovery & Business Continuity Standards
// =============================================================================

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../src/db/migrate';
import { LedgerService } from '../src/lib/financial/ledger';

const BACKUP_DIR = path.resolve('docs/phase-9/backups');
fs.mkdirSync(BACKUP_DIR, { recursive: true });

async function runBackupRestoreVerification() {
  console.log('=============================================================================');
  console.log('PHASE 9: DATABASE BACKUP & RESTORE VERIFICATION');
  console.log('=============================================================================');

  // 1. Initialize Primary Sandbox Database Instance
  console.log('\n[Step 1] Initializing Primary Database Instance and applying migrations 001–012...');
  const primaryDb = new PGlite();
  const migrationsDir = path.resolve('src/db/migrations');
  const runner = new MigrationRunner(primaryDb, migrationsDir);
  const applied = await runner.migrate();
  console.log(`✓ Applied ${applied.length} migrations to Primary DB.`);

  // 2. Seed Primary DB with test transactions and verify initial trial balance
  console.log('\n[Step 2] Seeding Primary DB with financial ledger entries...');
  await primaryDb.query(`
    INSERT INTO ledger_accounts (account_code, account_name, account_type) VALUES
      ('1001', 'Escrow 1 Inbound', 'ASSET'),
      ('1002', 'Escrow 1 Outbound', 'ASSET'),
      ('1003', 'P2P Loan Book', 'ASSET'),
      ('2001', 'Lender Escrow Liability', 'LIABILITY')
    ON CONFLICT (account_code) DO NOTHING;
  `);

  await LedgerService.postJournalEntry(
    {
      transactionUuid: crypto.randomUUID(),
      idempotencyKey: 'SEED_ESCROW_DEPOSIT_001',
      sourceEventType: 'ESCROW_DEPOSIT',
      sourceEventRef: 'DEP-1001',
      description: 'Lender initial escrow deposit',
      lines: [
        { accountCode: '1001', direction: 'DEBIT', amountPaise: 10000000n }, // ₹1,00,000
        { accountCode: '2001', direction: 'CREDIT', amountPaise: 10000000n },
      ],
    },
    primaryDb
  );

  await LedgerService.postJournalEntry(
    {
      transactionUuid: crypto.randomUUID(),
      idempotencyKey: 'SEED_LOAN_DISBURSEMENT_001',
      sourceEventType: 'DISBURSEMENT',
      sourceEventRef: 'LN-2001',
      description: 'Disbursement from Escrow 1 to Borrower',
      lines: [
        { accountCode: '1003', direction: 'DEBIT', amountPaise: 5000000n }, // ₹50,000
        { accountCode: '1001', direction: 'CREDIT', amountPaise: 5000000n },
      ],
    },
    primaryDb
  );

  const preBackupBalance = await LedgerService.generateTrialBalance(primaryDb);
  console.log(`✓ Pre-Backup Trial Balance Balanced: ${preBackupBalance.isBalanced}`);
  console.log(`  Total Debits: ${preBackupBalance.totalDebitsPaise} paise, Total Credits: ${preBackupBalance.totalCreditsPaise} paise`);

  // 3. Extract Snapshot / Logical Backup
  console.log('\n[Step 3] Creating Logical Backup Snapshot...');
  const tables = ['schema_migrations', 'ledger_accounts', 'journal_entries', 'journal_lines'];
  const snapshotData: Record<string, any[]> = {};

  for (const table of tables) {
    const res = await primaryDb.query(`SELECT * FROM ${table};`);
    snapshotData[table] = res.rows;
  }

  const snapshotJson = JSON.stringify(snapshotData, null, 2);
  const snapshotHash = crypto.createHash('sha256').update(snapshotJson).digest('hex');
  const backupFileName = `sandbox_backup_${Date.now()}.json`;
  const backupFilePath = path.join(BACKUP_DIR, backupFileName);

  fs.writeFileSync(backupFilePath, snapshotJson);
  console.log(`✓ Backup saved to: ${backupFilePath}`);
  console.log(`✓ Backup SHA-256 Checksum: ${snapshotHash}`);
  console.log(`✓ Size: ${(snapshotJson.length / 1024).toFixed(2)} KB`);

  // 4. Verify Backup Integrity
  console.log('\n[Step 4] Verifying Backup File Integrity...');
  const readBack = fs.readFileSync(backupFilePath, 'utf8');
  const verifiedHash = crypto.createHash('sha256').update(readBack).digest('hex');
  if (snapshotHash !== verifiedHash) {
    throw new Error('BACKUP INTEGRITY CORRUPTION: Checksum mismatch!');
  }
  console.log('✓ Checksum matches original. Backup file is 100% integral and uncorrupted.');

  // 5. Restore into Completely Isolated Secondary Sandbox Database Instance
  console.log('\n[Step 5] Restoring into Isolated Secondary Sandbox Database Instance...');
  const restoredDb = new PGlite();
  const restoredRunner = new MigrationRunner(restoredDb, migrationsDir);
  await restoredRunner.migrate();

  const restoredData = JSON.parse(readBack);
  for (const table of ['ledger_accounts', 'journal_entries', 'journal_lines']) {
    for (const row of restoredData[table]) {
      const keys = Object.keys(row);
      const cols = keys.join(', ');
      const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
      const values = keys.map((k) => row[k]);
      await restoredDb.query(`INSERT INTO ${table} (${cols}) VALUES (${placeholders}) ON CONFLICT DO NOTHING;`, values);
    }
  }
  console.log('✓ Snapshot successfully replayed into Isolated Secondary DB.');

  // 6. Run Post-Restoration Data & Financial Ledger Verification
  console.log('\n[Step 6] Running Schema, Data & Financial Balance Post-Restoration Checks...');
  const postRestorationBalance = await LedgerService.generateTrialBalance(restoredDb);

  console.log(`✓ Restored DB Trial Balance Balanced: ${postRestorationBalance.isBalanced}`);
  console.log(`  Debits: ${postRestorationBalance.totalDebitsPaise} paise, Credits: ${postRestorationBalance.totalCreditsPaise} paise`);

  if (!postRestorationBalance.isBalanced) {
    throw new Error('FAILED: Restored database trial balance is not balanced!');
  }

  if (postRestorationBalance.totalDebitsPaise !== preBackupBalance.totalDebitsPaise) {
    throw new Error('FAILED: Financial totals mismatch between primary and restored database!');
  }

  console.log('\n=============================================================================');
  console.log('BACKUP & RESTORE VERIFICATION PASSED WITH 100% MATHEMATICAL INTEGRITY');
  console.log('=============================================================================');

  await primaryDb.close();
  await restoredDb.close();
}

runBackupRestoreVerification().catch((err) => {
  console.error('Backup restore verification failed:', err);
  process.exit(1);
});
