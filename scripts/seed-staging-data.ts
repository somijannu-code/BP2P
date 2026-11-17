// =============================================================================
// LenDenClub Institutional Indian P2P Lending Platform
// Phase 10: Deterministic Staging Test Fixture & Persona Seeder
// Generates 10 Staging Personas and End-to-End Operational Lifecycle Records
// =============================================================================

import { PostgresConnectionManager } from '../src/db/client';

export interface SeedResult {
  personasCreated: number;
  loansSeeded: number;
  allocationsSeeded: number;
  repaymentsSeeded: number;
  collectionCasesSeeded: number;
  grievanceTicketsSeeded: number;
  amlCasesSeeded: number;
  reconciliationExceptionsSeeded: number;
}

export async function seedStagingData(): Promise<SeedResult> {
  const db = await PostgresConnectionManager.getClient();
  console.log('Seeding deterministic staging personas and test fixtures...');

  // 1. Seed 10 Staging Personas in `participants` table
  await db.query(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    -- Persona 1: Borrower Applicant (Fresh registration, pending KYC)
    (1001, 'BORROWER', '9900001001', 'rahul.applicant@sandbox-lendenclub.in', 'PENDING_VERIFICATION'),
    -- Persona 2: Borrower with Completed Sandbox KYC (Active in servicing/repayments)
    (1002, 'BORROWER', '9900001002', 'priya.verified@sandbox-lendenclub.in', 'ACTIVE'),
    -- Persona 3: Borrower with Rejected Sandbox KYC (Document name mismatch)
    (1003, 'BORROWER', '9900001003', 'amit.rejected@sandbox-lendenclub.in', 'BLOCKED'),
    -- Persona 4: Lender with Completed Sandbox Onboarding (Ready to fund, risk declaration signed)
    (2001, 'INDIVIDUAL_LENDER', '9900002001', 'vikram.lender@sandbox-lendenclub.in', 'ACTIVE'),
    -- Persona 5: Lender with Pending Verification (Awaiting bank penny-drop confirmation)
    (2002, 'INDIVIDUAL_LENDER', '9900002002', 'sunita.pending@sandbox-lendenclub.in', 'PENDING_VERIFICATION'),
    -- Persona 6: Operations Maker (Underwriting maker role)
    (3001, 'INSTITUTIONAL_LENDER', '9900003001', 'ops.maker@sandbox-lendenclub.in', 'ACTIVE'),
    -- Persona 7: Operations Checker (Underwriting checker role, maker-checker separation)
    (3002, 'INSTITUTIONAL_LENDER', '9900003002', 'ops.checker@sandbox-lendenclub.in', 'ACTIVE'),
    -- Persona 8: Compliance Reviewer (AML, Sanctions, PEP, EDD)
    (4001, 'INSTITUTIONAL_LENDER', '9900004001', 'compliance.reviewer@sandbox-lendenclub.in', 'ACTIVE'),
    -- Persona 9: Grievance Redressal Officer (RBI Paras 51-53)
    (5001, 'INSTITUTIONAL_LENDER', '9900005001', 'gro.officer@sandbox-lendenclub.in', 'ACTIVE'),
    -- Persona 10: Suspended User (Sanctions watch-list simulation match)
    (6001, 'BORROWER', '9900006001', 'farhan.suspended@sandbox-lendenclub.in', 'SUSPENDED')
    ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status;
  `);

  // 2. Customer Profiles
  await db.query(`
    INSERT INTO customer_profiles (
      participant_id, first_name, last_name, date_of_birth, occupation_type, source_of_funds, annual_income_paise
    ) VALUES
    (1001, 'Rahul', '[SANDBOX DEMO] Verma', '1992-05-14', 'SALARIED', 'SALARY', 60000000),
    (1002, 'Priya', '[SANDBOX DEMO] Sharma', '1988-11-20', 'SALARIED', 'SALARY', 120000000),
    (1003, 'Amit', '[SANDBOX DEMO] Kumar', '1995-03-08', 'SALARIED', 'SALARY', 36000000),
    (2001, 'Vikram', '[SANDBOX DEMO] Malhotra', '1982-07-25', 'SELF_EMPLOYED', 'BUSINESS_PROFITS', 250000000),
    (2002, 'Sunita', '[SANDBOX DEMO] Patel', '1990-09-12', 'SALARIED', 'SALARY', 90000000),
    (3001, 'Rajesh', '[SANDBOX DEMO] OpsMaker', '1985-01-15', 'OPERATIONS', 'EMPLOYMENT', 80000000),
    (3002, 'Anita', '[SANDBOX DEMO] OpsChecker', '1987-04-18', 'OPERATIONS', 'EMPLOYMENT', 95000000),
    (4001, 'Suresh', '[SANDBOX DEMO] AMLOfficer', '1980-12-05', 'COMPLIANCE', 'EMPLOYMENT', 110000000),
    (5001, 'Meera', '[SANDBOX DEMO] Iyer (GRO)', '1983-06-30', 'LEGAL_COMPLIANCE', 'EMPLOYMENT', 130000000),
    (6001, 'Farhan', '[SANDBOX DEMO] Suspended', '1991-08-22', 'SALARIED', 'SALARY', 50000000)
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  // 3. Borrower & Lender Profiles
  await db.query(`
    INSERT INTO borrower_profiles (
      participant_id, employment_type, verified_monthly_income_paise,
      residential_status, bureau_score, calculated_foir_bps
    ) VALUES
    (1001, 'SALARIED', 4500000, 'RENTED', 680, 4200),
    (1002, 'SALARIED', 9500000, 'OWNED', 790, 2200),
    (1003, 'SALARIED', 3000000, 'RENTED', 590, 5800),
    (6001, 'SALARIED', 5000000, 'RENTED', 620, 4500)
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO lender_profiles (
      participant_id, active_platform_investments_paise, unallocated_escrow_float_paise,
      has_valid_ca_net_worth_cert
    ) VALUES
    (2001, 1500000, 8500000, false),
    (2002, 0, 5000000, false)
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  // 4. Onboarding Applications & KYC
  await db.query(`
    INSERT INTO customer_onboarding_applications (
      id, participant_id, application_type, current_stage, status
    ) VALUES
    (101, 1001, 'BORROWER_INDIVIDUAL', 'IDENTITY_VERIFICATION', 'KYC_PENDING'),
    (102, 1002, 'BORROWER_INDIVIDUAL', 'VERIFIED', 'KYC_VERIFIED'),
    (103, 1003, 'BORROWER_INDIVIDUAL', 'REJECTED', 'KYC_REJECTED'),
    (104, 2001, 'LENDER_INDIVIDUAL', 'VERIFIED', 'KYC_VERIFIED'),
    (105, 2002, 'LENDER_INDIVIDUAL', 'BANK_VERIFICATION', 'KYC_IN_PROGRESS'),
    (106, 6001, 'BORROWER_INDIVIDUAL', 'COMPLIANCE_REVIEW', 'SUSPENDED')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO identity_verification_requests (
      id, participant_id, verification_type, provider_name, status, input_identifier_masked
    ) VALUES
    ('a0000000-0000-0000-0000-000000000201', 1001, 'PAN', 'NSDL_SIMULATOR', 'INITIATED', 'ABCDE****F'),
    ('a0000000-0000-0000-0000-000000000202', 1002, 'PAN', 'NSDL_SIMULATOR', 'SUCCESS', 'FGHIJ****K'),
    ('a0000000-0000-0000-0000-000000000203', 1003, 'PAN', 'NSDL_SIMULATOR', 'NAME_MISMATCH', 'KLMNO****P'),
    ('a0000000-0000-0000-0000-000000000204', 2001, 'PAN', 'NSDL_SIMULATOR', 'SUCCESS', 'PQRST****U'),
    ('a0000000-0000-0000-0000-000000000205', 2002, 'PAN', 'NSDL_SIMULATOR', 'INITIATED', 'UVWXY****Z')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO bank_verification_requests (
      id, participant_id, account_number_masked, ifsc_code, declared_holder_name, provider_name, penny_drop_status
    ) VALUES
    ('b0000000-0000-0000-0000-000000000301', 1002, 'XXXXXX5432', 'HDFC0001234', 'Priya Sharma', 'BANK_PENNY_DROP_SIM', 'SUCCESS'),
    ('b0000000-0000-0000-0000-000000000302', 2001, 'XXXXXX9876', 'ICIC0000456', 'Vikram Malhotra', 'BANK_PENNY_DROP_SIM', 'SUCCESS'),
    ('b0000000-0000-0000-0000-000000000303', 2002, 'XXXXXX1122', 'SBIN0007890', 'Sunita Patel', 'BANK_PENNY_DROP_SIM', 'PENDING')
    ON CONFLICT (id) DO NOTHING;
  `);

  // 5. Consents
  await db.query(`
    INSERT INTO customer_consent_records (
      id, participant_id, purpose_code, consent_version, consent_text_sha256, status
    ) VALUES
    ('c0000000-0000-0000-0000-000000000401', 1002, 'BORROWER_IDENTITY_DISCLOSURE', 'v1.0', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'GRANTED'),
    ('c0000000-0000-0000-0000-000000000402', 1002, 'MARKETPLACE_ANONYMOUS_LISTING', 'v1.0', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'GRANTED'),
    ('c0000000-0000-0000-0000-000000000403', 1002, 'CREDIT_REPORTING', 'v1.0', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'GRANTED'),
    ('c0000000-0000-0000-0000-000000000404', 2001, 'LENDER_MODEL_A_DECLARATION', 'v1.0', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'GRANTED'),
    ('c0000000-0000-0000-0000-000000000405', 1001, 'MARKETPLACE_ANONYMOUS_LISTING', 'v1.0', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'GRANTED'),
    ('c0000000-0000-0000-0000-000000000406', 1003, 'MARKETPLACE_ANONYMOUS_LISTING', 'v1.0', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'WITHDRAWN')
    ON CONFLICT (id) DO NOTHING;
  `);

  // 6. Loans & Allocations
  await db.query(`
    INSERT INTO loan_applications (
      id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status
    ) VALUES
    (201, 1002, 'PERSONAL_P2P', 5000000, 12, '[SANDBOX DEMO] Medical & Health Equipment', 'FULLY_FUNDED'),
    (202, 1002, 'PERSONAL_P2P', 3000000, 9, '[SANDBOX DEMO] Working Capital for Artisan Shop', 'FULLY_FUNDED'),
    (203, 1002, 'PERSONAL_P2P', 2500000, 6, '[SANDBOX DEMO] Education Semester Fees', 'APPROVED')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO loans (
      id, application_id, borrower_id, principal_amount_paise, funded_amount_paise,
      tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status
    ) VALUES
    (201, 201, 1002, 5000000, 5000000, 12, 1350, 1520, 447814, 'ACTIVE'),
    (202, 202, 1002, 3000000, 3000000, 9, 1400, 1610, 353000, 'DELINQUENT_SMA'),
    (203, 203, 1002, 2500000, 2500000, 6, 1200, 1380, 431400, 'CLOSED')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO loan_allocations (
      id, loan_id, lender_id, slice_amount_paise, allocation_status
    ) VALUES
    (501, 201, 2001, 5000000, 'APPROVED_BY_LENDER'),
    (502, 202, 2001, 3000000, 'APPROVED_BY_LENDER'),
    (503, 203, 2001, 2500000, 'DISBURSED')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO loan_servicing_accounts (
      loan_id, account_number, status, current_principal_outstanding_paise, current_dpd, dpd_bucket
    ) VALUES
    (201, 'LSA-2026-201', 'ACTIVE', 4212467, 0, 'CURRENT'),
    (202, 'LSA-2026-202', 'OVERDUE', 2360290, 62, 'SMA_2'),
    (203, 'LSA-2026-203', 'CLOSED', 0, 0, 'CURRENT')
    ON CONFLICT (loan_id) DO NOTHING;
  `);

  // 7. Repayments
  await db.query(`
    INSERT INTO repayment_schedules (
      id, loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status
    ) VALUES
    (901, 201, 1, CURRENT_DATE - INTERVAL '60 days', 391564, 56250, 447814, 'PAID'),
    (902, 201, 2, CURRENT_DATE - INTERVAL '30 days', 395969, 51845, 447814, 'PAID'),
    (903, 201, 3, CURRENT_DATE + INTERVAL '1 day', 400424, 47390, 447814, 'PENDING')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO repayments (
      id, loan_id, installment_id, amount_realized_paise, payment_method, bank_utr
    ) VALUES
    (801, 201, 901, 447814, 'ENACH_AUTOPAY', 'UTR-SBX-REP-801-HDFC'),
    (802, 201, 902, 447814, 'UPI_AUTOPAY', 'UTR-SBX-REP-802-UPI')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO repayment_allocations (
      id, repayment_id, loan_id, lender_id, principal_share_paise, interest_share_paise, platform_fee_paise, net_payout_to_lender_paise, payout_status
    ) VALUES
    (701, 801, 201, 2001, 391564, 56250, 5000, 442814, 'PAID_TO_LENDER'),
    (702, 802, 201, 2001, 395969, 51845, 5000, 442814, 'PAID_TO_LENDER')
    ON CONFLICT (id) DO NOTHING;
  `);

  // 8. Delinquency & Collections
  await db.query(`
    INSERT INTO collection_cases (
      case_uuid, loan_id, borrower_id, status, current_dpd, total_overdue_paise
    ) VALUES
    ('CASE-UUID-COL-202', 202, 1002, 'ASSIGNED', 62, 706000)
    ON CONFLICT (loan_id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO loan_settlement_quotes (
      quote_uuid, loan_id, valid_until, principal_balance_paise, interest_accrued_paise, prepayment_waiver_paise, total_settlement_paise, is_accepted
    ) VALUES
    ('SETTLE-QUOTE-UUID-202', 202, CURRENT_DATE + INTERVAL '15 days', 2200000, 100000, 100000, 2200000, false)
    ON CONFLICT (quote_uuid) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO loan_closure_records (
      loan_id, closure_type, closed_by_user_id, final_ledger_reconciled, certificate_hash, noc_document_json
    ) VALUES
    (203, 'NORMAL_MATURITY', 'USR-OPS-CHECKER-3002', true, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', '{\"noc_issued\": true, \"issued_to\": \"Priya Sharma\", \"loan_id\": 203}'::jsonb)
    ON CONFLICT (loan_id) DO NOTHING;
  `);

  // 9. Compliance & AML
  await db.query(`
    INSERT INTO aml_screening_requests (
      id, participant_id, screening_type, provider_name, list_sources, match_status, reviewer_decision
    ) VALUES
    ('d0000000-0000-0000-0000-000000000501', 6001, 'SANCTIONS', 'MOCK_UNSC_FEED', 'UN_1267,MHA_UAPA', 'CONFIRMED_MATCH', 'REJECTED'),
    ('d0000000-0000-0000-0000-000000000502', 1002, 'PEP', 'MOCK_PEP_FEED', 'INDIAN_PEP_DATABASE', 'NO_MATCH', 'CLEARED')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO compliance_cases (
      id, participant_id, case_type, priority, status, maker_user_id, checker_user_id
    ) VALUES
    ('e0000000-0000-0000-0000-000000000601', 1001, 'KYC_REVIEW', 'MEDIUM', 'MAKER_RECOMMENDED', 3001, NULL),
    ('e0000000-0000-0000-0000-000000000602', 1002, 'PERIODIC_REVIEW', 'LOW', 'CHECKER_APPROVED', 3001, 3002)
    ON CONFLICT (id) DO NOTHING;
  `);

  // 10. Grievance Redressal (Paras 51-53) & Reconciliation Exceptions
  await db.query(`
    INSERT INTO grievance_tickets (
      ticket_number, participant_id, category, subject, description, status
    ) VALUES
    ('TKT-2026-001', 1002, 'DISPUTED_CHARGES', '[SANDBOX DEMO] Inquired regarding KFS breakdown', 'Borrower requested clarification on APR vs nominal rate.', 'RESOLVED'),
    ('TKT-2026-002', 2001, 'OTHER', '[SANDBOX DEMO] Request for annual interest certificate', 'Lender requested tax certificate for FY 2025-26.', 'SUBMITTED')
    ON CONFLICT (ticket_number) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO escrow_reconciliation_batches (
      id, batch_uuid, reconciliation_date, total_bank_credits_paise, total_bank_debits_paise, total_app_credits_paise, total_app_debits_paise, matched_count, unmatched_count, status
    ) VALUES
    (901, 'BATCH-UUID-2026-001', CURRENT_DATE, 5000000, 0, 5000000, 0, 10, 1, 'DISCREPANCY_FLAGGED')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO reconciliation_exceptions (
      id, batch_id, exception_type, reference_id, expected_amount_paise, actual_amount_paise, discrepancy_amount_paise, investigation_notes, status
    ) VALUES
    (1, 901, 'TIMING_LAG', 'TXN-BANK-SETTLE-001', 5000000, 5000000, 0, '[SANDBOX DEMO] Batch timing gap between Escrow Bank MT940 and platform ledger.', 'RESOLVED'),
    (2, 901, 'MISSING_IN_APP', 'TXN-UNKNOWN-DEP-999', 150000, 150000, 150000, '[SANDBOX DEMO] Inbound IMPS credit without matching virtual account identifier.', 'INVESTIGATING')
    ON CONFLICT (id) DO NOTHING;
  `);

  console.log('Staging personas and operational fixtures seeded successfully!');

  return {
    personasCreated: 10,
    loansSeeded: 3,
    allocationsSeeded: 3,
    repaymentsSeeded: 2,
    collectionCasesSeeded: 1,
    grievanceTicketsSeeded: 2,
    amlCasesSeeded: 2,
    reconciliationExceptionsSeeded: 2,
  };
}

if (require.main === module) {
  seedStagingData().then(res => {
    console.log('Seed summary:', JSON.stringify(res, null, 2));
    process.exit(0);
  }).catch(err => {
    console.error('Seed execution error:', err);
    process.exit(1);
  });
}
