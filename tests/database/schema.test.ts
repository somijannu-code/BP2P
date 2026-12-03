// =============================================================================
// PostgreSQL Schema & Migration Automated Test Suite
// Verifies: Migration execution, checksum tracking, foreign keys, and check constraints
// Database Engine: Embedded PGlite (PostgreSQL 16 WebAssembly)
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../../src/db/migrate';
import path from 'path';

export async function runSchemaTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function assert(condition: boolean, testName: string) {
    if (condition) {
      passed++;
      console.log(`  ✓ ${testName}`);
    } else {
      failed++;
      errors.push(`Assertion failed: ${testName}`);
      console.error(`  ✗ ${testName}`);
    }
  }

  console.log('\n--- Running Database Schema & Migration Tests ---');

  const db = new PGlite();

  // Test 1: Run Migrations via MigrationRunner
  try {
    const migrationsDir = path.join(__dirname, '../../src/db/migrations');
    const runner = new MigrationRunner(db, migrationsDir);
    const applied = await runner.migrate();
    assert(applied.length === 38, `MigrationRunner applied exactly 38 migrations: ${applied.join(', ')}`);

    // Verify migration records in schema_migrations table
    const migRecords = await db.query<any>('SELECT version, name, checksum FROM schema_migrations ORDER BY version ASC;');
    assert(migRecords.rows.length === 38, 'schema_migrations contains 38 rows');
    assert(migRecords.rows[0].version === '001', 'First migration is version 001');
    assert(migRecords.rows[1].version === '002', 'Second migration is version 002');
    assert(migRecords.rows[2].version === '003', 'Third migration is version 003');
    assert(migRecords.rows[3].version === '004', 'Fourth migration is version 004');
    assert(migRecords.rows[4].version === '005', 'Fifth migration is version 005');
    assert(migRecords.rows[5].version === '006', 'Sixth migration is version 006');
    assert(migRecords.rows[6].version === '007', 'Seventh migration is version 007');
    assert(migRecords.rows[7].version === '008', 'Eighth migration is version 008');
    assert(migRecords.rows[8].version === '009', 'Ninth migration is version 009');
    assert(migRecords.rows[9].version === '010', 'Tenth migration is version 010');
    assert(migRecords.rows[10].version === '011', 'Eleventh migration is version 011');
    assert(migRecords.rows[11].version === '012', 'Twelfth migration is version 012');
    assert(migRecords.rows[12].version === '013', 'Thirteenth migration is version 013');
    assert(migRecords.rows[13].version === '014', 'Fourteenth migration is version 014');
    assert(migRecords.rows[14].version === '015', 'Fifteenth migration is version 015');
    assert(migRecords.rows[15].version === '016', 'Sixteenth migration is version 016');
    assert(migRecords.rows[16].version === '017', 'Seventeenth migration is version 017');
    assert(migRecords.rows[17].version === '018', 'Eighteenth migration is version 018');
    assert(migRecords.rows[18].version === '019', 'Nineteenth migration is version 019');
    assert(migRecords.rows[19].version === '020', 'Twentieth migration is version 020');
    assert(migRecords.rows[20].version === '021', 'Twenty-first migration is version 021');
    assert(migRecords.rows[21].version === '022', 'Twenty-second migration is version 022');
    assert(migRecords.rows[22].version === '023', 'Twenty-third migration is version 023');
    assert(migRecords.rows[23].version === '024', 'Twenty-fourth migration is version 024');
    assert(migRecords.rows[24].version === '025', 'Twenty-fifth migration is version 025');
    assert(migRecords.rows[25].version === '026', 'Twenty-sixth migration is version 026');
    assert(migRecords.rows[26].version === '027', 'Twenty-seventh migration is version 027');
    assert(migRecords.rows[27].version === '028', 'Twenty-eighth migration is version 028');
    assert(migRecords.rows[28].version === '029', 'Twenty-ninth migration is version 029');
    assert(migRecords.rows[29].version === '030', 'Thirtieth migration is version 030');
    assert(migRecords.rows[30].version === '031', 'Thirty-first migration is version 031');
    assert(migRecords.rows[31].version === '032', 'Thirty-second migration is version 032');
    assert(migRecords.rows[32].version === '033', 'Thirty-third migration is version 033');
    assert(migRecords.rows[33].version === '034', 'Thirty-fourth migration is version 034');
    assert(migRecords.rows[34].version === '035', 'Thirty-fifth migration is version 035');
    assert(migRecords.rows[35].version === '036', 'Thirty-sixth migration is version 036');
  } catch (err: any) {
    failed++;
    errors.push(`MigrationRunner error: ${err.message}`);
  }

  // Test 2: Verify Key Tables Created
  try {
    const tablesRes = await db.query<any>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;"
    );
    const tableNames = new Set(tablesRes.rows.map(r => r.table_name));
    
    assert(tableNames.has('participants'), "Table 'participants' exists");
    assert(tableNames.has('lender_profiles'), "Table 'lender_profiles' exists");
    assert(tableNames.has('borrower_profiles'), "Table 'borrower_profiles' exists");
    assert(tableNames.has('loans'), "Table 'loans' exists");
    assert(tableNames.has('loan_allocations'), "Table 'loan_allocations' exists");
    assert(tableNames.has('lender_approvals'), "Table 'lender_approvals' exists");
    assert(tableNames.has('ledger_accounts'), "Table 'ledger_accounts' exists");
    assert(tableNames.has('journal_entries'), "Table 'journal_entries' exists");
    assert(tableNames.has('journal_lines'), "Table 'journal_lines' exists");
    assert(tableNames.has('repayments'), "Table 'repayments' exists");
    assert(tableNames.has('repayment_allocations'), "Table 'repayment_allocations' exists");
    assert(tableNames.has('idempotency_keys'), "Table 'idempotency_keys' exists");
    assert(tableNames.has('transactional_outbox'), "Table 'transactional_outbox' exists");
    assert(tableNames.has('underwriting_rule_sets'), "Table 'underwriting_rule_sets' exists");
    assert(tableNames.has('underwriting_evaluations'), "Table 'underwriting_evaluations' exists");
    assert(tableNames.has('manual_review_tasks'), "Table 'manual_review_tasks' exists");
    assert(tableNames.has('marketplace_listings'), "Table 'marketplace_listings' exists");
    assert(tableNames.has('lender_consent_records'), "Table 'lender_consent_records' exists");
    assert(tableNames.has('in_app_notifications'), "Table 'in_app_notifications' exists");
    assert(tableNames.has('escrow_provider_accounts'), "Table 'escrow_provider_accounts' exists");
    assert(tableNames.has('loan_agreements'), "Table 'loan_agreements' exists");
    assert(tableNames.has('collection_mandates'), "Table 'collection_mandates' exists");
    assert(tableNames.has('repayment_schedules'), "Table 'repayment_schedules' exists");
    assert(tableNames.has('fineract_sync_events'), "Table 'fineract_sync_events' exists");
    assert(tableNames.has('loan_servicing_accounts'), "Table 'loan_servicing_accounts' exists");
    assert(tableNames.has('loan_servicing_events'), "Table 'loan_servicing_events' exists");
    assert(tableNames.has('repayment_allocation_events'), "Table 'repayment_allocation_events' exists");
    assert(tableNames.has('delinquency_history'), "Table 'delinquency_history' exists");
    assert(tableNames.has('collection_cases'), "Table 'collection_cases' exists");
    assert(tableNames.has('collection_case_actions'), "Table 'collection_case_actions' exists");
    assert(tableNames.has('promise_to_pay_records'), "Table 'promise_to_pay_records' exists");
    assert(tableNames.has('loan_settlement_quotes'), "Table 'loan_settlement_quotes' exists");
    assert(tableNames.has('loan_closure_records'), "Table 'loan_closure_records' exists");
    assert(tableNames.has('servicing_reconciliation_batches'), "Table 'servicing_reconciliation_batches' exists");
    assert(tableNames.has('rbi_registration_records'), "Table 'rbi_registration_records' exists");
    assert(tableNames.has('rbi_registration_audit_log'), "Table 'rbi_registration_audit_log' exists");
    assert(tableNames.has('consent_purposes'), "Table 'consent_purposes' exists");
    assert(tableNames.has('dpdp_commencement_register'), "Table 'dpdp_commencement_register' exists");

    // Verify migration 010 columns and data
    const cpCols = await db.query<any>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'consent_purposes';"
    );
    const cpColNames = new Set(cpCols.rows.map(r => r.column_name));
    assert(cpColNames.has('processing_legal_basis'), "consent_purposes has 'processing_legal_basis' column (Migration 010)");
    assert(cpColNames.has('withdrawal_behavior'), "consent_purposes has 'withdrawal_behavior' column (Migration 010)");
    assert(cpColNames.has('legal_basis_status'), "consent_purposes has 'legal_basis_status' column (Migration 011)");
    assert(cpColNames.has('statutory_legal_source'), "consent_purposes has 'statutory_legal_source' column (Migration 011)");
    assert(cpColNames.has('contract_reference'), "consent_purposes has 'contract_reference' column (Migration 011)");
    assert(cpColNames.has('responsible_entity_type'), "consent_purposes has 'responsible_entity_type' column (Migration 012)");
    assert(cpColNames.has('regulatory_status'), "consent_purposes has 'regulatory_status' column (Migration 012)");
    assert(cpColNames.has('applicable_activity_level'), "consent_purposes has 'applicable_activity_level' column (Migration 012)");

    assert(tableNames.has('borrower_identity_access_logs'), "Table 'borrower_identity_access_logs' exists (Migration 013)");
    assert(tableNames.has('selective_erasure_audit_log'), "Table 'selective_erasure_audit_log' exists (Migration 011)");
    assert(tableNames.has('consent_purpose_legal_basis_history'), "Table 'consent_purpose_legal_basis_history' exists (Migration 012)");
    assert(tableNames.has('lender_commitments'), "Table 'lender_commitments' exists (Migration 026)");
    assert(tableNames.has('lender_commitment_lifecycle_events'), "Table 'lender_commitment_lifecycle_events' exists (Migration 026)");
    assert(tableNames.has('ca_certification_verification_cases'), "Table 'ca_certification_verification_cases' exists (Migration 027)");
    assert(tableNames.has('loan_formation_readiness_evaluations'), "Table 'loan_formation_readiness_evaluations' exists (Migration 028)");
    assert(tableNames.has('loan_formation_readiness_audit_events'), "Table 'loan_formation_readiness_audit_events' exists (Migration 028)");
    assert(tableNames.has('participant_eligibility_policies'), "Table 'participant_eligibility_policies' exists (Migration 029)");
    assert(tableNames.has('participant_eligibility_decisions'), "Table 'participant_eligibility_decisions' exists (Migration 029)");
    assert(tableNames.has('participant_eligibility_audit_events'), "Table 'participant_eligibility_audit_events' exists (Migration 029)");

    // Verify Migration 030 columns on participant_eligibility_policies
    const polCols = await db.query<any>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'participant_eligibility_policies';"
    );
    const polColNames = new Set(polCols.rows.map((r: any) => r.column_name));
    assert(polColNames.has('approval_status'), "participant_eligibility_policies has 'approval_status' (Migration 030)");
    assert(polColNames.has('is_board_approved'), "participant_eligibility_policies has 'is_board_approved' (Migration 030)");
    assert(polColNames.has('is_production_authorized'), "participant_eligibility_policies has 'is_production_authorized' (Migration 030)");
    assert(polColNames.has('provisional_notice'), "participant_eligibility_policies has 'provisional_notice' (Migration 030)");

    // Verify Sec_6_4_6 exists in dpdp_commencement_register
    const regRes = await db.query<any>(
      "SELECT provision_section, commencement_status FROM dpdp_commencement_register WHERE provision_section = 'Sec_6_4_6';"
    );
    assert(regRes.rows.length === 1, "dpdp_commencement_register contains 'Sec_6_4_6'");
    assert(regRes.rows[0].commencement_status === 'FUTURE_COMMENCEMENT', "Sec_6_4_6 is FUTURE_COMMENCEMENT");

    // Verify Migration 032 & 033 servicing tables and sequence constraints
    assert(tableNames.has('p2p_repayment_schedules'), "Table 'p2p_repayment_schedules' exists (Migration 032)");
    assert(tableNames.has('p2p_repayment_installments'), "Table 'p2p_repayment_installments' exists (Migration 032)");
    assert(tableNames.has('p2p_simulated_payment_events'), "Table 'p2p_simulated_payment_events' exists (Migration 032)");
    assert(tableNames.has('p2p_lender_repayment_attributions'), "Table 'p2p_lender_repayment_attributions' exists (Migration 032)");
    assert(tableNames.has('p2p_servicing_cases'), "Table 'p2p_servicing_cases' exists (Migration 032)");

    // Migration 033: payment_sequence_number NOT NULL, positive check, and UNIQUE constraint
    const seqColRes = await db.query<any>(
      `SELECT column_name, is_nullable, data_type 
       FROM information_schema.columns 
       WHERE table_name = 'p2p_simulated_payment_events' AND column_name = 'payment_sequence_number';`
    );
    assert(seqColRes.rows.length === 1, "p2p_simulated_payment_events has 'payment_sequence_number' column (Migration 033)");
    assert(seqColRes.rows[0].is_nullable === 'NO', "'payment_sequence_number' is NOT NULL (Migration 033)");

    const constrRes = await db.query<any>(
      `SELECT constraint_name 
       FROM information_schema.table_constraints 
       WHERE table_name = 'p2p_simulated_payment_events' AND constraint_type = 'UNIQUE';`
    );
    const constrNames = constrRes.rows.map((r: any) => r.constraint_name);
    assert(constrNames.includes('uq_p2p_installment_payment_seq'), "Unique constraint 'uq_p2p_installment_payment_seq' exists (Migration 033)");

    // Verify positive check constraint
    const chkRes = await db.query<any>(
      `SELECT constraint_name 
       FROM information_schema.table_constraints 
       WHERE table_name = 'p2p_simulated_payment_events' AND constraint_type = 'CHECK';`
    );
    const chkNames = chkRes.rows.map((r: any) => r.constraint_name);
    assert(chkNames.includes('chk_p2p_payment_sequence_positive'), "Check constraint 'chk_p2p_payment_sequence_positive' exists (Migration 033)");

    // Verify redundant secondary index was eliminated
    const idxRes = await db.query<any>(
      `SELECT indexname FROM pg_indexes WHERE tablename = 'p2p_simulated_payment_events';`
    );
    const indexNames = idxRes.rows.map((r: any) => r.indexname);
    assert(!indexNames.includes('idx_p2p_payment_events_installment_seq'), "Redundant secondary index is omitted (Migration 033)");

    // Migration 034: chronology_classification, external_settlement_reference, settlement_proof_reference, manual_reconciliation_ref
    const chronColRes = await db.query<any>(
      `SELECT column_name, is_nullable, data_type 
       FROM information_schema.columns 
       WHERE table_name = 'p2p_simulated_payment_events' AND column_name = 'chronology_classification';`
    );
    assert(chronColRes.rows.length === 1, "p2p_simulated_payment_events has 'chronology_classification' column (Migration 034)");
    assert(chronColRes.rows[0].is_nullable === 'NO', "'chronology_classification' is NOT NULL (Migration 034)");

    const extRefColRes = await db.query<any>(
      `SELECT column_name 
       FROM information_schema.columns 
       WHERE table_name = 'p2p_simulated_payment_events' AND column_name = 'external_settlement_reference';`
    );
    assert(extRefColRes.rows.length === 1, "p2p_simulated_payment_events has 'external_settlement_reference' column (Migration 034)");

    const revProofColRes = await db.query<any>(
      `SELECT column_name 
       FROM information_schema.columns 
       WHERE table_name = 'p2p_simulated_payment_reversals' AND column_name = 'settlement_proof_reference';`
    );
    assert(revProofColRes.rows.length === 1, "p2p_simulated_payment_reversals has 'settlement_proof_reference' column (Migration 034)");

    const revManualColRes = await db.query<any>(
      `SELECT column_name 
       FROM information_schema.columns 
       WHERE table_name = 'p2p_simulated_payment_reversals' AND column_name = 'manual_reconciliation_ref';`
    );
    assert(revManualColRes.rows.length === 1, "p2p_simulated_payment_reversals has 'manual_reconciliation_ref' column (Migration 034)");

    const chronChkRes = await db.query<any>(
      `SELECT constraint_name 
       FROM information_schema.table_constraints 
       WHERE table_name = 'p2p_simulated_payment_events' AND constraint_name = 'chk_p2p_chronology_classification';`
    );
    assert(chronChkRes.rows.length === 1, "Check constraint 'chk_p2p_chronology_classification' exists (Migration 034)");

    // Migration 035: p2p_chronology_reconciliation_cases & events, reconciliation_case_id
    assert(tableNames.has('p2p_chronology_reconciliation_cases'), "Table 'p2p_chronology_reconciliation_cases' exists (Migration 035)");
    assert(tableNames.has('p2p_chronology_reconciliation_events'), "Table 'p2p_chronology_reconciliation_events' exists (Migration 035)");

    const revCaseIdCol = await db.query<any>(
      `SELECT column_name FROM information_schema.columns 
       WHERE table_name = 'p2p_simulated_payment_reversals' AND column_name = 'reconciliation_case_id';`
    );
    assert(revCaseIdCol.rows.length === 1, "p2p_simulated_payment_reversals has 'reconciliation_case_id' column (Migration 035)");

    const reconCasesChk = await db.query<any>(
      `SELECT constraint_name FROM information_schema.table_constraints 
       WHERE table_name = 'p2p_chronology_reconciliation_cases' AND constraint_name = 'chk_maker_checker_distinct';`
    );
    assert(reconCasesChk.rows.length === 1, "Constraint 'chk_maker_checker_distinct' exists on cases (Migration 035)");

    const reconEventsUnq = await db.query<any>(
      `SELECT constraint_name FROM information_schema.table_constraints 
       WHERE table_name = 'p2p_chronology_reconciliation_events' AND constraint_name = 'uq_p2p_recon_event_case_seq';`
    );
    assert(reconEventsUnq.rows.length === 1, "Unique constraint 'uq_p2p_recon_event_case_seq' exists on events (Migration 035)");

    // Migration 036: Evidence Authenticity & Transactional Safety Columns & Constraints
    const instLedgerVerCol = await db.query<any>(
      `SELECT column_name, data_type, column_default FROM information_schema.columns 
       WHERE table_name = 'p2p_repayment_installments' AND column_name = 'ledger_version';`
    );
    assert(instLedgerVerCol.rows.length === 1, "p2p_repayment_installments has 'ledger_version' column (Migration 036)");

    const caseSnapCols = await db.query<any>(
      `SELECT column_name FROM information_schema.columns 
       WHERE table_name = 'p2p_chronology_reconciliation_cases' 
         AND column_name IN ('approved_installment_version', 'approved_event_set_hash', 'evidence_verification_summary');`
    );
    const caseSnapColNames = new Set(caseSnapCols.rows.map((r: any) => r.column_name));
    assert(caseSnapColNames.has('approved_installment_version'), "cases has 'approved_installment_version' (Migration 036)");
    assert(caseSnapColNames.has('approved_event_set_hash'), "cases has 'approved_event_set_hash' (Migration 036)");
    assert(caseSnapColNames.has('evidence_verification_summary'), "cases has 'evidence_verification_summary' (Migration 036)");

    const eventVerifCols = await db.query<any>(
      `SELECT column_name FROM information_schema.columns 
       WHERE table_name = 'p2p_chronology_reconciliation_events' 
         AND column_name IN ('evidence_verification_status', 'evidence_document_uri', 'evidence_raw_bytes_sha256', 
                             'verified_by_user_id', 'verified_at', 'verification_reason', 'is_reference_only', 'evidence_version');`
    );
    const eventVerifColNames = new Set(eventVerifCols.rows.map((r: any) => r.column_name));
    assert(eventVerifColNames.has('evidence_verification_status'), "events has 'evidence_verification_status' (Migration 036)");
    assert(eventVerifColNames.has('evidence_document_uri'), "events has 'evidence_document_uri' (Migration 036)");
    assert(eventVerifColNames.has('evidence_raw_bytes_sha256'), "events has 'evidence_raw_bytes_sha256' (Migration 036)");
    assert(eventVerifColNames.has('verified_by_user_id'), "events has 'verified_by_user_id' (Migration 036)");
    assert(eventVerifColNames.has('verified_at'), "events has 'verified_at' (Migration 036)");
    assert(eventVerifColNames.has('verification_reason'), "events has 'verification_reason' (Migration 036)");
    assert(eventVerifColNames.has('is_reference_only'), "events has 'is_reference_only' (Migration 036)");
    assert(eventVerifColNames.has('evidence_version'), "events has 'evidence_version' (Migration 036)");

    const eventVerifChk = await db.query<any>(
      `SELECT constraint_name FROM information_schema.table_constraints 
       WHERE table_name = 'p2p_chronology_reconciliation_events' 
         AND constraint_name IN ('chk_p2p_recon_event_verif_status', 'chk_event_verified_attribution');`
    );
    const eventVerifChkNames = new Set(eventVerifChk.rows.map((r: any) => r.constraint_name));
    assert(eventVerifChkNames.has('chk_p2p_recon_event_verif_status'), "Constraint 'chk_p2p_recon_event_verif_status' exists (Migration 036)");
    assert(eventVerifChkNames.has('chk_event_verified_attribution'), "Constraint 'chk_event_verified_attribution' exists (Migration 036)");
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 3: Verify Statutory Check Constraint (Single Borrower Cap: Max ₹50,000 / 5,000,000 paise)
  try {
    // Seed participant, lender, borrower, product, application, and loan
    await db.exec(`
      INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
      (1, 'BORROWER', '9876543210', 'borrower1@test.com', 'ACTIVE'),
      (2, 'INDIVIDUAL_LENDER', '9876543211', 'lender1@test.com', 'ACTIVE');

      INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status) VALUES
      (1, 'SALARIED', 5000000, 'RENTED');

      INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, unallocated_escrow_float_paise) VALUES
      (2, 0, 10000000);

      INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps) VALUES
      ('TEST_PROD', 'Test Product', 1000000, 10000000, 1, 36, 1200, 2400, 200);

      INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status) VALUES
      (1, 1, 'TEST_PROD', 5000000, 12, 'Emergency', 'APPROVED');

      INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, funded_amount_paise, tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status) VALUES
      (1, 1, 1, 5000000, 0, 12, 1200, 1400, 444244, 'LISTED');
    `);

    // Attempt to insert allocation exceeding ₹50,000 (5,000,001 paise) -> MUST FAIL CHECK CONSTRAINT
    let checkConstraintTriggered = false;
    try {
      await db.query(`
        INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status) VALUES
        (1, 2, 5000001, 'PENDING_APPROVAL');
      `);
    } catch (err: any) {
      if (err.message.includes('check constraint') || err.message.includes('chk_') || err.message.includes('slice_amount_paise')) {
        checkConstraintTriggered = true;
      }
    }
    assert(checkConstraintTriggered, 'Database CHECK constraint rejects slice > ₹50,000 (5,000,000 paise)');

    // Attempt valid slice of ₹50,000 (5,000,000 paise) -> MUST SUCCEED
    await db.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status) VALUES
      (1, 2, 5000000, 'APPROVED_BY_LENDER');
    `);
    assert(true, 'Database accepts valid slice of exactly ₹50,000 (5,000,000 paise)');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 4: Foreign Key Rejection on Orphaned Allocations
  try {
    let fkRejected = false;
    try {
      await db.query(`
        INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status) VALUES
        (99999, 2, 100000, 'PENDING_APPROVAL');
      `);
    } catch (err: any) {
      if (err.message.includes('foreign key') || err.message.includes('violates foreign key')) {
        fkRejected = true;
      }
    }
    assert(fkRejected, 'Foreign Key constraint rejects allocation for non-existent loan ID 99999');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  await db.close();
  return { passed, failed, errors };
}

if (require.main === module) {
  runSchemaTests().then((res) => {
    console.log(`Schema Tests: ${res.passed} passed, ${res.failed} failed`);
    if (res.errors.length) console.error(res.errors);
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
