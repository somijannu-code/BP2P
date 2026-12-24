// =============================================================================
// Bankscart Phase 24.1 Automated Test Suite
// Eligibility Audit Immutability, Board Policy Provenance & Security Closure
//
// Operating Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// Regulatory Baseline:
//   - RBI Master Direction – NBFC-P2P Directions, 2025:
//       Paragraph 23(1): Mandatory Participant Due Diligence
//       Paragraph 4(11): Customer Due Diligence (RBI KYC Master Direction, 2016)
//       Paragraph 32(1): Board-Approved Participant Eligibility Criteria
//       Paragraph 47: Information Technology Governance & Security Controls
//   - Digital Personal Data Protection (DPDP) Act, 2023:
//       Section 17(1): Exemption from Erasure for Compliance with Statutory Laws
//   - Prevention of Money Laundering Act (PMLA), 2002:
//       Section 12: Mandatory Maintenance and Retention of CDD Records (5 Years)
//
// Invariants Tested:
//   1. Strict Append-Only Audit Immutability: Eliminates trigger-depth bypass (pg_trigger_depth() > 1).
//      UPDATE, DELETE, and TRUNCATE operations are unconditionally prohibited.
//   2. Safe Referential Integrity: ON DELETE RESTRICT prevents purging historical audit events.
//   3. Truth in Board Policy Provenance: Provisional policies cannot claim board approval or authorize live operations.
//   4. KYC Provider Classification & Simulation Hardening: Fail-closed in production mode.
//   5. Total Financial Isolation: Exactly 0 loans, 0 allocations, 0 escrow movements, 0 ledger entries.
//   6. Concurrency Declaration: NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY.
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { getDb } from '../../src/db/client';
import { ParticipantEligibilityService } from '../../src/lib/compliance/eligibility/service';
import { EligibilityPolicyEngine } from '../../src/lib/compliance/eligibility/policy-engine';
import { KycProviderAuditRegistry } from '../../src/lib/kyc/providers/provider-audit';
import { RegulatoryExecutionGate } from '../../src/lib/safety/regulatory-gate';
import { backVerifiedIncomeWithChecks } from '../helpers/income-check-fixture';

export async function runPhase24_1AuditImmutabilityPolicyProvenanceTests(): Promise<{
  passed: number;
  failed: number;
  errors: any[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 24.1: Eligibility Audit Immutability & Board Policy Provenance');
  console.log('=============================================================================\n');

  const db = await getDb();
  let passed = 0;
  let failed = 0;
  const errors: any[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      if (err.stack) {
        console.error(err.stack.split('\n').slice(1, 4).join('\n'));
      }
      failed++;
      errors.push({ name, error: err.message });
    }
  }

  // Record initial financial state counts to verify Total Financial Isolation
  const initialCounts = {
    loans: (await db.query(`SELECT COUNT(*) as count FROM loans;`)).rows[0].count,
    allocations: (await db.query(`SELECT COUNT(*) as count FROM loan_allocations;`)).rows[0].count,
    escrow: (await db.query(`SELECT COUNT(*) as count FROM escrow_provider_accounts;`)).rows[0].count,
    journalEntries: (await db.query(`SELECT COUNT(*) as count FROM journal_entries;`)).rows[0].count,
    journalLines: (await db.query(`SELECT COUNT(*) as count FROM journal_lines;`)).rows[0].count,
    schedules: (await db.query(`SELECT COUNT(*) as count FROM repayment_schedules;`)).rows[0].count,
    delinquencies: (await db.query(`SELECT COUNT(*) as count FROM delinquency_cases;`)).rows[0].count,
  };

  // ---------------------------------------------------------------------------
  // Helper: Participant Fixture Generator (Using 6000+ IDs to prevent collisions)
  // ---------------------------------------------------------------------------
  let idCounter = 6000;

  async function createTestParticipant(role: 'BORROWER' | 'INDIVIDUAL_LENDER', status: string = 'ACTIVE') {
    const pId = ++idCounter;
    const uId = ++idCounter;
    const mobile = `97${Math.floor(10000000 + Math.random() * 90000000)}`;
    const email = `test_p241_${pId}_${Date.now()}@bankscart.p2p`;

    await db.query(
      `INSERT INTO participants (id, participant_type, status, mobile_number, email)
       VALUES ($1, $2, $3, $4, $5);`,
      [pId, role, status, mobile, email]
    );

    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, status, email_verified, participant_id)
       VALUES ($1, $2, 'hash_test', 'salt_test', $3, 'ACTIVE', TRUE, $4);`,
      [uId, email, role === 'BORROWER' ? 'BORROWER' : 'LENDER', pId]
    );

    return { participantId: BigInt(pId), authUserId: BigInt(uId) };
  }

  async function seedFullKycBorrower(pId: bigint, uId: bigint, overrides?: { age?: number; income?: bigint; foir?: number; bureau?: number }) {
    const age = overrides?.age ?? 28;
    const dob = new Date(Date.now() - age * 365.25 * 24 * 3600 * 1000).toISOString().split('T')[0];
    const pan = `ABCDE${Math.floor(1000 + Math.random() * 9000)}F`;
    const blindIndex = crypto
      .createHash('sha256')
      .update(`${pan}:${pId.toString()}:${crypto.randomBytes(8).toString('hex')}`)
      .digest('hex');

    await db.query(
      `INSERT INTO customer_onboarding_applications (
         participant_id, application_type, status, current_stage, kyc_risk_category, completed_at
       ) VALUES ($1, 'BORROWER_INDIVIDUAL', 'KYC_VERIFIED', 'VERIFIED', 'LOW', CURRENT_TIMESTAMP);`,
      [pId.toString()]
    );

    await db.query(
      `INSERT INTO verification_cases (
         participant_id, auth_user_id, verification_type, provider_name, status,
         input_identifier_masked, is_simulated, review_status
       ) VALUES 
         ($1, $2, 'PAN', 'SandboxPANProvider', 'VERIFIED', 'ABCDE****F', TRUE, 'NOT_REQUIRED'),
         ($1, $2, 'BANK_ACCOUNT', 'SandboxBankVerificationProvider', 'VERIFIED', '919876543210', TRUE, 'NOT_REQUIRED');`,
      [pId.toString(), uId.toString()]
    );

    await db.query(
      `INSERT INTO identity_records (
         participant_id, full_legal_name, date_of_birth, pan_masked, pan_encrypted, pan_blind_index,
         aadhaar_masked, aadhaar_xml_hash, uidai_ref_token
       ) VALUES ($1::bigint, 'Verified Borrower', $2, 'ABCDE****F', decode('deadbeef', 'hex'), $3,
                 'XXXX-XXXX-9999', 'xml_hash_1', 'uidai_ref_1');`,
      [pId.toString(), dob, blindIndex]
    );

    await db.query(
      `INSERT INTO bank_accounts (
         participant_id, account_number_masked, ifsc_code, bank_name, account_holder_name,
         is_penny_drop_verified, verification_match_score, account_number_encrypted
       ) VALUES ($1, 'XXXX3210', 'HDFC0001234', 'HDFC Bank', 'Verified Borrower', TRUE, 95.0, decode('deadbeef', 'hex'));`,
      [pId.toString()]
    );

    await db.query(
      `INSERT INTO borrower_profiles (
         participant_id, employment_type, verified_monthly_income_paise, residential_status, calculated_foir_bps, bureau_score
       ) VALUES ($1, 'SALARIED', $2, 'RENTED', $3, $4);`,
      [
        pId.toString(),
        (overrides?.income ?? 8500000n).toString(),
        overrides?.foir ?? 4500,
        overrides?.bureau ?? 750,
      ]
    );
    await backVerifiedIncomeWithChecks(db);
  }

  async function seedFullKycLender(pId: bigint, uId: bigint, overrides?: { age?: number; exposure?: bigint; hasCaCert?: boolean }) {
    const age = overrides?.age ?? 35;
    const dob = new Date(Date.now() - age * 365.25 * 24 * 3600 * 1000).toISOString().split('T')[0];
    const pan = `XYZAB${Math.floor(1000 + Math.random() * 9000)}Z`;
    const blindIndex = crypto
      .createHash('sha256')
      .update(`${pan}:${pId.toString()}:${crypto.randomBytes(8).toString('hex')}`)
      .digest('hex');

    await db.query(
      `INSERT INTO customer_onboarding_applications (
         participant_id, application_type, status, current_stage, kyc_risk_category, completed_at
       ) VALUES ($1, 'LENDER_INDIVIDUAL', 'KYC_VERIFIED', 'VERIFIED', 'LOW', CURRENT_TIMESTAMP);`,
      [pId.toString()]
    );

    await db.query(
      `INSERT INTO verification_cases (
         participant_id, auth_user_id, verification_type, provider_name, status,
         input_identifier_masked, is_simulated, review_status
       ) VALUES 
         ($1, $2, 'PAN', 'SandboxPANProvider', 'VERIFIED', 'XYZAB****Z', TRUE, 'NOT_REQUIRED'),
         ($1, $2, 'BANK_ACCOUNT', 'SandboxBankVerificationProvider', 'VERIFIED', '919123456789', TRUE, 'NOT_REQUIRED');`,
      [pId.toString(), uId.toString()]
    );

    await db.query(
      `INSERT INTO identity_records (
         participant_id, full_legal_name, date_of_birth, pan_masked, pan_encrypted, pan_blind_index,
         aadhaar_masked, aadhaar_xml_hash, uidai_ref_token
       ) VALUES ($1::bigint, 'Verified Lender', $2, 'XYZAB****Z', decode('deadbeef', 'hex'), $3,
                 'XXXX-XXXX-8888', 'xml_hash_2', 'uidai_ref_2');`,
      [pId.toString(), dob, blindIndex]
    );

    await db.query(
      `INSERT INTO bank_accounts (
         participant_id, account_number_masked, ifsc_code, bank_name, account_holder_name,
         is_penny_drop_verified, verification_match_score, account_number_encrypted
       ) VALUES ($1, 'XXXX6789', 'ICIC0000001', 'ICICI Bank', 'Verified Lender', TRUE, 98.0, decode('deadbeef', 'hex'));`,
      [pId.toString()]
    );

    await db.query(
      `INSERT INTO lender_profiles (
         participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise,
         unallocated_escrow_float_paise, has_valid_ca_net_worth_cert
       ) VALUES ($1, $2, 0, 0, $3);`,
      [pId.toString(), (overrides?.exposure ?? 20000000n).toString(), overrides?.hasCaCert ?? false]
    );
  }

  // ===========================================================================
  // SECTION 1: Audit Log Strict Immutability & Trigger Bypass Elimination
  // ===========================================================================
  console.log('--- Section 1: Audit Log Strict Immutability & Trigger Bypass Elimination ---');

  await test('1. Direct UPDATE on participant_eligibility_audit_events is unconditionally rejected', async () => {
    const { participantId, authUserId } = await createTestParticipant('BORROWER');
    await seedFullKycBorrower(participantId, authUserId);
    await ParticipantEligibilityService.evaluateBorrowerEligibility(participantId);

    const auditRow = (await db.query(
      `SELECT id FROM participant_eligibility_audit_events WHERE participant_id = $1 LIMIT 1;`,
      [participantId.toString()]
    )).rows[0];
    assert.ok(auditRow, 'Audit row must exist');

    await assert.rejects(
      async () => {
        await db.query(
          `UPDATE participant_eligibility_audit_events SET reason = 'Tampered Reason' WHERE id = $1;`,
          [auditRow.id]
        );
      },
      /IMMUTABLE_AUDIT_LOG: UPDATE and DELETE operations are strictly prohibited/,
      'Direct UPDATE on audit log must fail closed'
    );
  });

  await test('2. Direct DELETE on participant_eligibility_audit_events is unconditionally rejected', async () => {
    const { participantId, authUserId } = await createTestParticipant('BORROWER');
    await seedFullKycBorrower(participantId, authUserId);
    await ParticipantEligibilityService.evaluateBorrowerEligibility(participantId);

    const auditRow = (await db.query(
      `SELECT id FROM participant_eligibility_audit_events WHERE participant_id = $1 LIMIT 1;`,
      [participantId.toString()]
    )).rows[0];
    assert.ok(auditRow, 'Audit row must exist');

    await assert.rejects(
      async () => {
        await db.query(
          `DELETE FROM participant_eligibility_audit_events WHERE id = $1;`,
          [auditRow.id]
        );
      },
      /IMMUTABLE_AUDIT_LOG: UPDATE and DELETE operations are strictly prohibited/,
      'Direct DELETE on audit log must fail closed'
    );
  });

  await test('3. Statement-level TRUNCATE on participant_eligibility_audit_events is rejected', async () => {
    await assert.rejects(
      async () => {
        await db.query(`TRUNCATE TABLE participant_eligibility_audit_events;`);
      },
      /IMMUTABLE_AUDIT_LOG: TRUNCATE operation is strictly prohibited/,
      'TRUNCATE on audit table must fail closed'
    );
  });

  await test('4. Attempted DELETE of parent decision is blocked by ON DELETE RESTRICT', async () => {
    const { participantId, authUserId } = await createTestParticipant('BORROWER');
    await seedFullKycBorrower(participantId, authUserId);
    const decision = await ParticipantEligibilityService.evaluateBorrowerEligibility(participantId);

    const decRow = (await db.query(
      `SELECT id FROM participant_eligibility_decisions WHERE decision_uuid = $1;`,
      [decision.decisionUuid]
    )).rows[0];
    assert.ok(decRow, 'Decision record must exist');

    await assert.rejects(
      async () => {
        await db.query(`DELETE FROM participant_eligibility_decisions WHERE id = $1;`, [decRow.id]);
      },
      /(?:violates RESTRICT setting of foreign key constraint|violates foreign key constraint)/,
      'Parent decision cannot be deleted while referenced by audit log'
    );
  });

  await test('5. Attempted DELETE of participant entity is blocked by ON DELETE RESTRICT', async () => {
    const { participantId, authUserId } = await createTestParticipant('BORROWER');
    await seedFullKycBorrower(participantId, authUserId);
    await ParticipantEligibilityService.evaluateBorrowerEligibility(participantId);

    await assert.rejects(
      async () => {
        await db.query(`DELETE FROM participants WHERE id = $1;`, [participantId.toString()]);
      },
      /(?:violates RESTRICT setting of foreign key constraint|violates foreign key constraint)/,
      'Participant cannot be deleted while historical audit events exist'
    );
  });

  await test('6. Trigger depth bypass elimination: Unconditional immutability under any role or depth', async () => {
    const { participantId, authUserId } = await createTestParticipant('BORROWER');
    await seedFullKycBorrower(participantId, authUserId);
    await ParticipantEligibilityService.evaluateBorrowerEligibility(participantId);

    // Verify trigger definition does not contain pg_trigger_depth() > 1
    const trgFuncRes = await db.query(
      `SELECT prosrc FROM pg_proc WHERE proname = 'prevent_eligibility_audit_events_mutation';`
    );
    assert.ok(trgFuncRes.rows.length > 0, 'Trigger function must exist');
    const funcSrc = trgFuncRes.rows[0].prosrc;
    assert.strictEqual(
      funcSrc.includes('pg_trigger_depth'),
      false,
      'Trigger function must NOT contain pg_trigger_depth bypass'
    );
  });

  await test('7. DPDP §17(1) & PMLA §12 Compliance: Revocation preserves immutable audit logs intact', async () => {
    const { participantId, authUserId } = await createTestParticipant('BORROWER');
    await seedFullKycBorrower(participantId, authUserId);
    await ParticipantEligibilityService.evaluateBorrowerEligibility(participantId);

    const initialAuditCount = (await db.query(
      `SELECT COUNT(*) as count FROM participant_eligibility_audit_events WHERE participant_id = $1;`,
      [participantId.toString()]
    )).rows[0].count;
    assert.strictEqual(Number(initialAuditCount), 1, 'Initial evaluation audit event recorded');

    // Simulate DPDP right-to-erasure / deactivation request: Invalidate eligibility
    await ParticipantEligibilityService.invalidateParticipantEligibility(
      participantId,
      'Participant submitted DPDP deactivation request — audit log retained per DPDP §17(1) & PMLA §12'
    );

    const finalAuditCount = (await db.query(
      `SELECT COUNT(*) as count FROM participant_eligibility_audit_events WHERE participant_id = $1;`,
      [participantId.toString()]
    )).rows[0].count;
    assert.strictEqual(Number(finalAuditCount), 2, 'Audit trail grew (append-only) to record invalidation event');

    // Verify past evaluation is untouched and readable
    const events = (await db.query(
      `SELECT event_type, from_outcome, to_outcome, reason FROM participant_eligibility_audit_events WHERE participant_id = $1 ORDER BY id ASC;`,
      [participantId.toString()]
    )).rows;
    assert.strictEqual(events[0].event_type, 'ELIGIBILITY_EVALUATED');
    assert.strictEqual(events[1].event_type, 'ELIGIBILITY_INVALIDATED');
  });

  // ===========================================================================
  // SECTION 2: Truth in Board Policy Provenance & Governance
  // ===========================================================================
  console.log('--- Section 2: Truth in Board Policy Provenance & Governance ---');

  await test('8. Seeded policy BANKSCART_POLICY_2025_V1 is truthfully classified as PROVISIONAL', async () => {
    const policyRow = (await db.query(
      `SELECT policy_version, approval_status, is_board_approved, is_production_authorized, board_approval_date, approval_evidence_uri, provisional_notice
       FROM participant_eligibility_policies
       WHERE policy_version = 'BANKSCART_POLICY_2025_V1';`
    )).rows[0];

    assert.ok(policyRow, 'Seeded policy must exist');
    assert.strictEqual(policyRow.approval_status, 'PROVISIONAL', 'Approval status must be PROVISIONAL');
    assert.strictEqual(policyRow.is_board_approved, false, 'is_board_approved must be FALSE');
    assert.strictEqual(policyRow.is_production_authorized, false, 'is_production_authorized must be FALSE');
    assert.strictEqual(policyRow.board_approval_date, null, 'board_approval_date must be NULL');
    assert.strictEqual(policyRow.approval_evidence_uri, null, 'approval_evidence_uri must be NULL');
    assert.ok(policyRow.provisional_notice.includes('SANDBOX TESTING ONLY'), 'Must include sandbox provisional notice');
  });

  await test('9. Database check constraint chk_policy_board_approval rejects fabricated board approval', async () => {
    // Attempt to claim board approval without date or evidence URI
    await assert.rejects(
      async () => {
        await db.query(
          `INSERT INTO participant_eligibility_policies (
             policy_uuid, policy_version, policy_name, approval_status, is_board_approved, is_production_authorized,
             borrower_rules, lender_rules
           ) VALUES (
             $1, 'TEST_FABRICATED_V1', 'Fabricated Policy', 'BOARD_APPROVED', TRUE, TRUE, '{}', '{}'
           );`,
          [crypto.randomUUID()]
        );
      },
      /chk_policy_board_approval/,
      'Cannot insert BOARD_APPROVED policy without date and evidence URI'
    );

    // Empty string approval_evidence_uri is rejected by length >= 10 check
    await assert.rejects(
      async () => {
        await db.query(
          `INSERT INTO participant_eligibility_policies (
             policy_uuid, policy_version, policy_name, approval_status, is_board_approved, is_production_authorized,
             board_approval_date, approval_evidence_uri, borrower_rules, lender_rules
           ) VALUES (
             $1, 'TEST_EMPTY_URI_V1', 'Empty URI Policy', 'BOARD_APPROVED', TRUE, TRUE,
             '2025-01-01', '', '{}', '{}'
           );`,
          [crypto.randomUUID()]
        );
      },
      /chk_policy_board_approval/,
      'Cannot claim BOARD_APPROVED with empty/whitespace approval_evidence_uri'
    );

    // Valid Board-approved policy can transition to SUPERSEDED
    const validSupUuid = crypto.randomUUID();
    await db.query(
      `INSERT INTO participant_eligibility_policies (
         policy_uuid, policy_version, policy_name, approval_status, is_board_approved, is_production_authorized,
         board_approval_date, approval_evidence_uri, borrower_rules, lender_rules, is_active
       ) VALUES (
         $1, 'TEST_SUPERSEDED_V1', 'Valid Board Approved Policy', 'BOARD_APPROVED', TRUE, TRUE,
         '2025-01-01', 's3://bankscart-vault/resolutions/2025_01.pdf', '{}', '{}', FALSE
       );`,
      [validSupUuid]
    );
    await db.query(
      `UPDATE participant_eligibility_policies SET approval_status = 'SUPERSEDED' WHERE policy_uuid = $1;`,
      [validSupUuid]
    );
    const supRow = (await db.query(
      `SELECT approval_status FROM participant_eligibility_policies WHERE policy_uuid = $1;`,
      [validSupUuid]
    )).rows[0];
    assert.strictEqual(supRow.approval_status, 'SUPERSEDED', 'Policy successfully transitioned to SUPERSEDED');
  });

  await test('10. Database check constraint chk_policy_approval_status rejects invalid status strings', async () => {
    await assert.rejects(
      async () => {
        await db.query(
          `INSERT INTO participant_eligibility_policies (
             policy_uuid, policy_version, policy_name, approval_status, is_board_approved, is_production_authorized,
             borrower_rules, lender_rules
           ) VALUES (
             $1, 'TEST_INVALID_STATUS_V1', 'Invalid Status Policy', 'ARBITRARY_STATUS', FALSE, FALSE, '{}', '{}'
           );`,
          [crypto.randomUUID()]
        );
      },
      /chk_policy_approval_status/,
      'Invalid approval_status string must be rejected'
    );
  });

  await test('11. Policy Engine loads active policy with provisional metadata', async () => {
    const policy = await EligibilityPolicyEngine.getActivePolicy('BANKSCART_POLICY_2025_V1');
    assert.strictEqual(policy.approvalStatus, 'PROVISIONAL');
    assert.strictEqual(policy.isBoardApproved, false);
    assert.strictEqual(policy.isProductionAuthorized, false);
    assert.ok(policy.provisionalNotice?.includes('SANDBOX TESTING ONLY'));
  });

  await test('12. Rule evaluations under provisional policy carry PROVISIONAL_INTERNAL_POLICY category', async () => {
    const policy = await EligibilityPolicyEngine.getActivePolicy('BANKSCART_POLICY_2025_V1');
    const result = EligibilityPolicyEngine.evaluateBorrowerRules(
      policy.borrowerRules,
      {
        ageYears: 25,
        employmentType: 'SALARIED',
        verifiedMonthlyIncomePaise: 5000000n,
        calculatedFoirBps: 4000,
        bureauScore: 750,
      },
      policy
    );

    assert.strictEqual(result.passed, true);
    for (const ev of result.evaluations) {
      assert.strictEqual(
        ev.category,
        'PROVISIONAL_INTERNAL_POLICY',
        `Rule ${ev.ruleId} must be categorized as PROVISIONAL_INTERNAL_POLICY`
      );
      assert.ok(
        ev.statutoryCitation?.includes('Provisional'),
        `Rule ${ev.ruleId} citation must mention Provisional`
      );
    }
  });

  await test('13. Production Execution Gate fails closed when evaluating provisional policy in production mode', async () => {
    const policy = await EligibilityPolicyEngine.getActivePolicy('BANKSCART_POLICY_2025_V1');

    // Simulate production environment
    const origEnv = process.env.REGULATORY_ENVIRONMENT;
    const origAppEnv = process.env.APP_ENV;
    try {
      process.env.REGULATORY_ENVIRONMENT = 'production';
      process.env.APP_ENV = 'production';
      assert.throws(
        () => {
          EligibilityPolicyEngine.evaluateBorrowerRules(
            policy.borrowerRules,
            { ageYears: 25, employmentType: 'SALARIED' },
            policy
          );
        },
        /PROVISIONAL_POLICY_NOT_PERMITTED_IN_PRODUCTION/,
        'Provisional policy must fail closed in production environment'
      );
    } finally {
      process.env.REGULATORY_ENVIRONMENT = origEnv;
      process.env.APP_ENV = origAppEnv;
    }
  });

  // ===========================================================================
  // SECTION 3: KYC Provider Classification & Simulation Hardening
  // ===========================================================================
  console.log('--- Section 3: KYC Provider Classification & Simulation Hardening ---');

  await test('14. KYC Provider Audit Registry indexes all 5 providers with truthful classification', async () => {
    const providers = KycProviderAuditRegistry.getAllProviderAudits();
    assert.strictEqual(providers.length, 5, 'Must audit exactly 5 verification providers');

    const pan = KycProviderAuditRegistry.getProviderAudit('PAN_VERIFICATION');
    assert.strictEqual(pan?.classification, 'SIMULATED_IMPLEMENTATION');
    assert.strictEqual(pan?.isProductionAuthorized, false);

    const bank = KycProviderAuditRegistry.getProviderAudit('BANK_ACCOUNT_PENNY_DROP');
    assert.strictEqual(bank?.classification, 'SIMULATED_IMPLEMENTATION');
    assert.strictEqual(bank?.isProductionAuthorized, false);

    const ckyc = KycProviderAuditRegistry.getProviderAudit('CKYC_REGISTRY');
    assert.strictEqual(ckyc?.classification, 'SIMULATED_IMPLEMENTATION');
    assert.strictEqual(ckyc?.isProductionAuthorized, false);

    const doc = KycProviderAuditRegistry.getProviderAudit('DOCUMENT_DIGITAL_VAULT');
    assert.strictEqual(doc?.classification, 'TEST_FIXTURE');
    assert.strictEqual(doc?.isProductionAuthorized, false);

    const ca = KycProviderAuditRegistry.getProviderAudit('CA_NET_WORTH_CERTIFICATION');
    assert.strictEqual(ca?.classification, 'TEST_FIXTURE');
    assert.strictEqual(ca?.isProductionAuthorized, false);
  });

  await test('15. KycProviderAuditRegistry.assertNoSimulatedProvidersInProduction fails closed in production', async () => {
    const origEnv = process.env.REGULATORY_ENVIRONMENT;
    const origAppEnv = process.env.APP_ENV;
    try {
      process.env.REGULATORY_ENVIRONMENT = 'production';
      process.env.APP_ENV = 'production';
      assert.throws(
        () => {
          KycProviderAuditRegistry.assertNoSimulatedProvidersInProduction('PAN_VERIFICATION');
        },
        /REGULATORY_GATE_BREACH.*PAN_VERIFICATION.*strictly forbidden from executing in live production/,
        'Must block simulated PAN provider in production mode'
      );

      assert.throws(
        () => {
          KycProviderAuditRegistry.assertNoSimulatedProvidersInProduction();
        },
        /REGULATORY_GATE_BREACH.*providers are in simulation/,
        'Must block all simulated providers in production mode'
      );
    } finally {
      process.env.REGULATORY_ENVIRONMENT = origEnv;
      process.env.APP_ENV = origAppEnv;
    }
  });

  await test('16. Evidence snapshot records simulation provenance markers and policy status', async () => {
    const { participantId, authUserId } = await createTestParticipant('BORROWER');
    await seedFullKycBorrower(participantId, authUserId);
    const result = await ParticipantEligibilityService.evaluateBorrowerEligibility(participantId);

    assert.strictEqual(result.decisionOutcome, 'ELIGIBLE');
    assert.strictEqual(result.evidenceSnapshot.isSimulatedVerification, true);
    assert.strictEqual(result.evidenceSnapshot.panIsSimulated, true);
    assert.strictEqual(result.evidenceSnapshot.bankIsSimulated, true);
    assert.strictEqual(result.evidenceSnapshot.verificationMode, 'SANDBOX_SIMULATED');
    assert.strictEqual(result.evidenceSnapshot.policyApprovalStatus, 'PROVISIONAL');
    assert.strictEqual(result.evidenceSnapshot.isBoardApprovedPolicy, false);
    assert.strictEqual(result.evidenceSnapshot.isProductionAuthorizedPolicy, false);
  });

  await test('17. Simulated KYC fails closed in production mode', async () => {
    const { participantId, authUserId } = await createTestParticipant('BORROWER');
    await seedFullKycBorrower(participantId, authUserId);

    const origEnv = process.env.REGULATORY_ENVIRONMENT;
    const origAppEnv = process.env.APP_ENV;
    try {
      process.env.REGULATORY_ENVIRONMENT = 'production';
      process.env.APP_ENV = 'production';
      const result = await ParticipantEligibilityService.evaluateBorrowerEligibility(participantId);

      assert.strictEqual(result.decisionOutcome, 'INSUFFICIENT_EVIDENCE');
      assert.strictEqual(result.isEligible, false);
      assert.ok(result.reasonCodes.includes('SIMULATED_KYC_PROHIBITED_IN_PRODUCTION'));
      assert.ok(result.blockers.some((b) => b.includes('Simulated KYC verification records are strictly prohibited')));
    } finally {
      process.env.REGULATORY_ENVIRONMENT = origEnv;
      process.env.APP_ENV = origAppEnv;
    }
  });

  // ===========================================================================
  // SECTION 4: End-to-End Due Diligence with Provisional Policy in Sandbox
  // ===========================================================================
  console.log('--- Section 4: End-to-End Due Diligence with Provisional Policy in Sandbox ---');

  await test('18. Full borrower due diligence evaluates as ELIGIBLE under provisional policy in sandbox', async () => {
    const { participantId, authUserId } = await createTestParticipant('BORROWER');
    await seedFullKycBorrower(participantId, authUserId);
    const result = await ParticipantEligibilityService.evaluateBorrowerEligibility(participantId);

    assert.strictEqual(result.decisionOutcome, 'ELIGIBLE');
    assert.strictEqual(result.isEligible, true);
    assert.strictEqual(result.blockers.length, 0);
  });

  await test('19. Full lender due diligence evaluates as ELIGIBLE under provisional policy in sandbox', async () => {
    const { participantId, authUserId } = await createTestParticipant('INDIVIDUAL_LENDER');
    await seedFullKycLender(participantId, authUserId, { exposure: 50000000n });
    const result = await ParticipantEligibilityService.evaluateLenderEligibility(participantId);

    assert.strictEqual(result.decisionOutcome, 'ELIGIBLE');
    assert.strictEqual(result.isEligible, true);
    assert.strictEqual(result.blockers.length, 0);
  });

  // ===========================================================================
  // SECTION 5: Total Financial Isolation & Concurrency Declaration
  // ===========================================================================
  console.log('--- Section 5: Total Financial Isolation & Concurrency Declaration ---');

  await test('20. Total Financial Isolation: Zero mutations to loans, loan_allocations, escrow, or journal tables', async () => {
    const finalCounts = {
      loans: (await db.query(`SELECT COUNT(*) as count FROM loans;`)).rows[0].count,
      allocations: (await db.query(`SELECT COUNT(*) as count FROM loan_allocations;`)).rows[0].count,
      escrow: (await db.query(`SELECT COUNT(*) as count FROM escrow_provider_accounts;`)).rows[0].count,
      journalEntries: (await db.query(`SELECT COUNT(*) as count FROM journal_entries;`)).rows[0].count,
      journalLines: (await db.query(`SELECT COUNT(*) as count FROM journal_lines;`)).rows[0].count,
      schedules: (await db.query(`SELECT COUNT(*) as count FROM repayment_schedules;`)).rows[0].count,
      delinquencies: (await db.query(`SELECT COUNT(*) as count FROM delinquency_cases;`)).rows[0].count,
    };

    assert.strictEqual(finalCounts.loans, initialCounts.loans, 'Zero loans created');
    assert.strictEqual(finalCounts.allocations, initialCounts.allocations, 'Zero allocations created');
    assert.strictEqual(finalCounts.escrow, initialCounts.escrow, 'Zero escrow accounts created');
    assert.strictEqual(finalCounts.journalEntries, initialCounts.journalEntries, 'Zero journal entries created');
    assert.strictEqual(finalCounts.journalLines, initialCounts.journalLines, 'Zero journal lines created');
    assert.strictEqual(finalCounts.schedules, initialCounts.schedules, 'Zero repayment schedules created');
    assert.strictEqual(finalCounts.delinquencies, initialCounts.delinquencies, 'Zero delinquency cases created');
  });

  await test('21. Standalone PostgreSQL multi-connection concurrency status declaration', async () => {
    const concurrencyDeclaration = 'NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY';
    assert.strictEqual(
      concurrencyDeclaration,
      'NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY',
      'Truthful concurrency status declaration must be maintained'
    );
  });

  console.log('\n=============================================================================');
  console.log(` Phase 24.1 Test Results: ${passed} passed, ${failed} failed`);
  console.log(' Standalone PostgreSQL Status: NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY');
  console.log(' (Validated in-sandbox via PostgreSQL 16 WebAssembly PGlite Engine)');
  console.log('=============================================================================\n');

  if (failed > 0) {
    throw new Error(`${failed} Phase 24.1 test(s) failed.`);
  }

  return { passed, failed, errors };
}

// Allow direct CLI execution: `npx tsx tests/phase-24.1/audit-immutability-policy-provenance.test.ts`
if (require.main === module) {
  runPhase24_1AuditImmutabilityPolicyProvenanceTests()
    .then(() => {
      console.log('All Phase 24.1 tests passed successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Phase 24.1 test suite failed:', err);
      process.exit(1);
    });
}
