// =============================================================================
// PHASE 7.2.1 — FINAL INDEPENDENT VERIFICATION & SECURITY EVIDENCE TEST SUITE
// Covers:
//   Domain A: RBI Certificate of Registration Execution-Gate Integrity & Adversarial Bypasses
//   Domain B: PMLA Identity-Record Retention Dual Clock & Boundary Calculations
//   Domain C: Complete DPDP Commencement Schedule vs Gazette G.S.R. 843(E) Fixture
//   Domain D: AML and Sanctions Source Freshness, Fail-Safe Invariants & Refresh Mechanics
//   Domain E: Zero Raw Aadhaar Runtime and Storage Boundary Tests
//   Domain F: Consent Withdrawal, Idempotency & Downstream Outbox Propagation
//   Cryptographic Dependency Status: Document Vault AES-256-GCM & KMS Truth in Status
// =============================================================================

import { loadSyntheticSanctionsLists } from '../scripts/uat/synthetic-sanctions';
import { PGlite } from '@electric-sql/pglite';
import path from 'path';
import { MigrationRunner } from '../src/db/migrate';
import { FinancialExecutionGate } from '../src/lib/safety/execution-gate';
import { RegulatoryExecutionGate } from '../src/lib/safety/regulatory-gate';
import { RbiRegistrationGovernance } from '../src/lib/safety/rbi-governance';
import { StatutoryRetentionEngine } from '../src/lib/security/retention-engine';
import { DpdpCommencementEngine } from '../src/lib/compliance/dpdp-commencement';
import { GAZETTE_GSR_843E_STATUTORY_REFERENCE } from './fixtures/dpdp-gazette-gsr-843e-reference';
import { AmlComplianceEngine } from '../src/lib/compliance/screening';
import { AadhaarDigilockerAdapter } from '../src/lib/kyc/adapters/aadhaar-adapter';
import { ConsentManagementService } from '../src/lib/consent/manager';
import { DocumentVaultService } from '../src/lib/security/document-vault';

export async function runPhase721VerificationTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function assert(condition: boolean, description: string) {
    if (condition) {
      console.log(`  ✓ ${description}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${description}`);
      failed++;
      errors.push(description);
    }
  }

  async function assertRejects(fn: () => Promise<any>, pattern: RegExp, description: string) {
    try {
      await fn();
      console.error(`  ✗ FAIL (Expected rejection): ${description}`);
      failed++;
      errors.push(`Expected rejection: ${description}`);
    } catch (err: any) {
      if (pattern.test(err.message)) {
        console.log(`  ✓ ${description}`);
        passed++;
      } else {
        console.error(`  ✗ FAIL (Pattern mismatch '${err.message}' !~ ${pattern}): ${description}`);
        failed++;
        errors.push(`Pattern mismatch: ${err.message}`);
      }
    }
  }

  console.log('\n=============================================================================');
  console.log('RUNNING PHASE 7.2.1 FINAL INDEPENDENT VERIFICATION & EVIDENCE TEST SUITE');
  console.log('=============================================================================');

  // Initialize in-memory PGlite database with all migrations
  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Seed baseline participant 1 for foreign-key constraints
  await db.query(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status)
    VALUES (1, 'BORROWER', '9876543210', 'borrower1@test.com', 'ACTIVE')
    ON CONFLICT (id) DO NOTHING;
  `);

  // ---------------------------------------------------------------------------
  // 1. DOMAIN A: RBI CoR Execution Gate & Adversarial Bypass Testing
  // ---------------------------------------------------------------------------
  console.log('\n--- 1. Domain A: RBI CoR Execution Gate Adversarial Tests ---');
  {
    // A.1: Setting FINANCIAL_ENVIRONMENT=production without DB record fails closed
    const origFinEnv = process.env.FINANCIAL_ENVIRONMENT;
    const origEscrow = process.env.LIVE_ESCROW_ENABLED;
    const origRbiStatus = process.env.RBI_REGISTRATION_STATUS;
    const origCorNum = process.env.RBI_COR_NUMBER;
    const origCommence = process.env.RBI_COMMENCEMENT_APPROVAL;

    try {
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      process.env.LIVE_ESCROW_ENABLED = 'true';
      delete process.env.RBI_REGISTRATION_STATUS;
      delete process.env.RBI_COR_NUMBER;
      RbiRegistrationGovernance.clearCache();

      let blocked = false;
      try {
        FinancialExecutionGate.assertOperationAllowed('ESCROW_TRANSFER');
      } catch (err: any) {
        blocked = err.message.includes('UNAPPROVED_PRODUCTION_EXECUTION') ||
                  err.message.includes('Unapproved Production Execution Blocked');
      }
      assert(blocked, 'Bypass 1: Setting FINANCIAL_ENVIRONMENT=production fails closed');

      // A.2: Fabricating environment variables alone fails closed without database record
      process.env.RBI_REGISTRATION_STATUS = 'GRANTED';
      process.env.RBI_COR_NUMBER = 'N-99.99999'; // synthetic
      process.env.RBI_COMMENCEMENT_APPROVAL = 'GRANTED';
      RbiRegistrationGovernance.clearCache();

      // Note: isGrantedSync returns false because DB record is PENDING_VERIFICATION and is_active_operating_license is FALSE
      assert(FinancialExecutionGate.isRbiRegistrationGranted() === false, 'Bypass 2: Environment variables alone CANNOT grant live operation');

      let envOnlyBlocked = false;
      try {
        FinancialExecutionGate.assertOperationAllowed('DISBURSEMENT');
      } catch (err: any) {
        envOnlyBlocked = err.message.includes('UNAPPROVED_PRODUCTION_EXECUTION') ||
                         err.message.includes('Unapproved Production Execution Blocked');
      }
      assert(envOnlyBlocked, 'Bypass 2b: FinancialExecutionGate.assertOperationAllowed rejects env-variable fabrication');

      // A.3: Fabricating expired CoR in database fails closed
      const expiredEval = RbiRegistrationGovernance.validateRecordIntegrity({
        is_active_operating_license: true,
        verification_status: 'INDEPENDENTLY_VERIFIED',
        approval_status: 'CHECKER_APPROVED',
        maker_user_id: 1,
        checker_user_id: 2,
        effective_date: '2020-01-01',
        expiry_date: '2023-01-01', // Expired
        board_resolution_reference: 'BR-01',
        board_resolution_date: '2020-01-01',
        rbi_commencement_letter_ref: 'RBI-01',
        rbi_commencement_letter_date: '2020-01-01',
        independent_verification_evidence: { audit_verified: true },
      });
      assert(expiredEval.isApprovedForProduction === false, 'Bypass 3: Expired CoR record fails closed');
      assert(expiredEval.verificationStatus === 'EXPIRED', 'Bypass 3b: Status correctly resolves to EXPIRED');

      // A.4: Maker-checker violation (maker === checker) fails closed
      const dualControlBreachEval = RbiRegistrationGovernance.validateRecordIntegrity({
        is_active_operating_license: true,
        verification_status: 'INDEPENDENTLY_VERIFIED',
        approval_status: 'CHECKER_APPROVED',
        maker_user_id: 1,
        checker_user_id: 1, // Same user!
        effective_date: '2026-01-01',
        board_resolution_reference: 'BR-01',
        board_resolution_date: '2026-01-01',
        rbi_commencement_letter_ref: 'RBI-01',
        rbi_commencement_letter_date: '2026-01-01',
        independent_verification_evidence: { audit_verified: true },
      });
      assert(dualControlBreachEval.isApprovedForProduction === false, 'Bypass 4: Dual-control breach (maker === checker) strictly rejected');

      // A.5: Unverified status (PENDING_VERIFICATION) fails closed
      const pendingVerifEval = RbiRegistrationGovernance.validateRecordIntegrity({
        is_active_operating_license: true,
        verification_status: 'PENDING_VERIFICATION',
        approval_status: 'CHECKER_APPROVED',
        maker_user_id: 1,
        checker_user_id: 2,
        effective_date: '2026-01-01',
        board_resolution_reference: 'BR-01',
        board_resolution_date: '2026-01-01',
        rbi_commencement_letter_ref: 'RBI-01',
        rbi_commencement_letter_date: '2026-01-01',
        independent_verification_evidence: { audit_verified: false },
      });
      assert(pendingVerifEval.isApprovedForProduction === false, 'Bypass 5: PENDING_VERIFICATION status strictly fails closed');

      // A.6: Maker submitted without checker approval fails closed
      const unapprovedEval = RbiRegistrationGovernance.validateRecordIntegrity({
        is_active_operating_license: true,
        verification_status: 'INDEPENDENTLY_VERIFIED',
        approval_status: 'MAKER_SUBMITTED',
        maker_user_id: 1,
        checker_user_id: null,
        effective_date: '2026-01-01',
        board_resolution_reference: 'BR-01',
        board_resolution_date: '2026-01-01',
        rbi_commencement_letter_ref: 'RBI-01',
        rbi_commencement_letter_date: '2026-01-01',
        independent_verification_evidence: { audit_verified: true },
      });
      assert(unapprovedEval.isApprovedForProduction === false, 'Bypass 6: Unapproved MAKER_SUBMITTED status fails closed');

      // A.7: Direct call to RegulatoryExecutionGate fails closed
      let regGateBlocked = false;
      try {
        RegulatoryExecutionGate.assertOperationAllowed('PAN_VERIFICATION');
      } catch (err: any) {
        regGateBlocked = err.message.includes('regulatory execution gate is locked') ||
                         err.message.includes('UNAPPROVED_PRODUCTION_REGULATORY_EXECUTION') ||
                         err.message.includes('REGULATORY_SECURITY_GATE_BREACH');
      }
      assert(regGateBlocked, 'Bypass 7: Direct call to RegulatoryExecutionGate fails closed');

      // A.8: Missing Board Resolution documentation fails closed
      const missingDocEval = RbiRegistrationGovernance.validateRecordIntegrity({
        is_active_operating_license: true,
        verification_status: 'INDEPENDENTLY_VERIFIED',
        approval_status: 'CHECKER_APPROVED',
        maker_user_id: 1,
        checker_user_id: 2,
        effective_date: '2026-01-01',
        board_resolution_reference: null, // Missing!
        board_resolution_date: null,
        rbi_commencement_letter_ref: 'RBI-01',
        rbi_commencement_letter_date: '2026-01-01',
        independent_verification_evidence: { audit_verified: true },
      });
      assert(missingDocEval.isApprovedForProduction === false, 'Bypass 8: Missing statutory Board resolution documentation fails closed');

      // A.9: Fully compliant dual-control record with audit verification passes
      const validEval = RbiRegistrationGovernance.validateRecordIntegrity({
        is_active_operating_license: true,
        verification_status: 'INDEPENDENTLY_VERIFIED',
        approval_status: 'CHECKER_APPROVED',
        maker_user_id: 1,
        checker_user_id: 2,
        effective_date: '2026-01-01',
        // Synthetic fixture values only (no real company, CIN or RBI certificate).
        cor_number: 'N-99.99999',
        cin: 'U99999MH2026PTC999999',
        legal_entity_name: 'Synthetic Test Entity Private Limited',
        board_resolution_reference: 'BR-TEST-0001',
        board_resolution_date: '2026-01-10',
        rbi_commencement_letter_ref: 'TEST/LETTER/0001',
        rbi_commencement_letter_date: '2026-01-15',
        independent_verification_evidence: { audit_verified: true },
      });
      assert(validEval.isApprovedForProduction === true, 'A.9: Valid dual-control independently verified record passes evaluation');
      assert(validEval.status === 'GRANTED', 'A.9b: Valid record resolves to GRANTED status');
    } finally {
      process.env.FINANCIAL_ENVIRONMENT = origFinEnv || 'sandbox';
      if (origEscrow) process.env.LIVE_ESCROW_ENABLED = origEscrow; else delete process.env.LIVE_ESCROW_ENABLED;
      if (origRbiStatus) process.env.RBI_REGISTRATION_STATUS = origRbiStatus; else delete process.env.RBI_REGISTRATION_STATUS;
      if (origCorNum) process.env.RBI_COR_NUMBER = origCorNum; else delete process.env.RBI_COR_NUMBER;
      if (origCommence) process.env.RBI_COMMENCEMENT_APPROVAL = origCommence; else delete process.env.RBI_COMMENCEMENT_APPROVAL;
      RbiRegistrationGovernance.clearCache();
    }
  }

  // ---------------------------------------------------------------------------
  // 2. DOMAIN B: PMLA Identity Retention Clock Verification
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Domain B: PMLA Identity Retention Clock Verification ---');
  {
    // B.1: Account closes before relationship termination -> clock triggers on relationship termination
    const accountClosedDate = new Date('2025-01-01T00:00:00Z');
    const relationshipTermDate = new Date('2025-06-01T00:00:00Z');
    const clock1 = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
      hasActiveLoansOrInvestments: false,
      accountClosedAt: accountClosedDate,
      relationshipTerminatedAt: relationshipTermDate,
      asOfDate: new Date('2025-07-01T00:00:00Z'),
    });
    assert(clock1.triggerEvent === 'RELATIONSHIP_TERMINATION', 'B.1: Clock triggers on later event (RELATIONSHIP_TERMINATION)');
    assert(clock1.triggerDate === relationshipTermDate.toISOString(), 'B.1b: Trigger date is exactly the relationship termination date');

    // B.2: Relationship terminates before account closure -> clock triggers on account closure
    const clock2 = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
      hasActiveLoansOrInvestments: false,
      relationshipTerminatedAt: new Date('2025-01-01T00:00:00Z'),
      accountClosedAt: new Date('2025-09-01T00:00:00Z'),
      asOfDate: new Date('2025-10-01T00:00:00Z'),
    });
    assert(clock2.triggerEvent === 'ACCOUNT_CLOSURE', 'B.2: Clock triggers on later event (ACCOUNT_CLOSURE)');
    assert(clock2.triggerDate === new Date('2025-09-01T00:00:00Z').toISOString(), 'B.2b: Trigger date is account closure date');

    // B.3: Both events occur on same date -> SIMULTANEOUS
    const sameDate = new Date('2025-03-15T00:00:00Z');
    const clock3 = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
      hasActiveLoansOrInvestments: false,
      relationshipTerminatedAt: sameDate,
      accountClosedAt: sameDate,
      asOfDate: new Date('2025-04-01T00:00:00Z'),
    });
    assert(clock3.triggerEvent === 'SIMULTANEOUS', 'B.3: Simultaneous cessation correctly resolved');

    // B.4: One event missing (relationship active, account closed) -> clock does NOT commence
    const clock4 = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
      hasActiveLoansOrInvestments: false,
      accountClosedAt: null,
      relationshipTerminatedAt: null,
      asOfDate: new Date('2026-11-16T00:00:00Z'),
    });
    assert(clock4.status === 'RETENTION_ACTIVE', 'B.4: Missing cessation events keep retention indefinitely active');
    assert(clock4.isEligibleForErasure === false, 'B.4b: Active relationship strictly cannot be erased');

    // B.5: Account reopened -> clock resets to ACTIVE_RELATIONSHIP
    const clock5 = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
      hasActiveLoansOrInvestments: false,
      accountClosedAt: new Date('2020-01-01T00:00:00Z'),
      relationshipTerminatedAt: new Date('2020-01-01T00:00:00Z'),
      isAccountReopened: true,
      asOfDate: new Date('2026-11-16T00:00:00Z'),
    });
    assert(clock5.triggerEvent === 'ACCOUNT_REOPENED', 'B.5: Account reopened resets retention event');
    assert(clock5.retentionEndDate === 'INDEFINITE_DURING_ACTIVE_RELATIONSHIP', 'B.5b: Reopened account has indefinite retention duration');

    // B.6: Legal hold applied -> status is LEGAL_HOLD
    const clock6 = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
      hasActiveLoansOrInvestments: false,
      accountClosedAt: new Date('2018-01-01T00:00:00Z'),
      relationshipTerminatedAt: new Date('2018-01-01T00:00:00Z'),
      asOfDate: new Date('2026-11-16T00:00:00Z'),
      isLegalHold: true,
      legalHoldReason: 'CBI investigation ref RC001/2026',
    });
    assert(clock6.status === 'LEGAL_HOLD', 'B.6: Active legal hold sets status to LEGAL_HOLD');
    assert(clock6.isEligibleForErasure === false, 'B.6b: Legal hold strictly prevents erasure despite 8 years elapsed');

    // B.7: DSAR deletion requested during retention period -> rejected with statutory override
    const activeClock = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
      hasActiveLoansOrInvestments: false,
      accountClosedAt: new Date('2024-01-01T00:00:00Z'),
      relationshipTerminatedAt: new Date('2024-01-01T00:00:00Z'),
      asOfDate: new Date('2026-11-16T00:00:00Z'), // Year 2 of 5
    });
    const dsarEval = StatutoryRetentionEngine.evaluateDsarDeletionRequest({ clockEvaluation: activeClock });
    assert(dsarEval.isAllowed === false, 'B.7: DSAR erasure request during retention period strictly rejected');
    assert(dsarEval.rejectionReason?.includes('STATUTORY_RETENTION_ACTIVE') === true, 'B.7b: Rejection cites statutory retention override');

    // B.8: Leap-year boundary test (Feb 29, 2024 + 5 years)
    const leapStartDate = new Date('2024-02-29T12:00:00Z');
    const leapEndDate = StatutoryRetentionEngine.calculateRetentionEndDate(leapStartDate, 60);
    assert(leapEndDate.getUTCFullYear() === 2029, 'B.8: Leap day + 5 years lands in year 2029');
    assert(leapEndDate.getUTCMonth() === 1, 'B.8b: Month clamped to February (month 1)');
    assert(leapEndDate.getUTCDate() === 28, 'B.8c: Date clamped to February 28 (not March 1)');

    // B.9: Timezone handling (IST offset 23:30 lands on exact statutory day)
    const istMidnight = new Date('2025-12-31T23:30:00+05:30'); // 18:00 UTC
    const istEnd = StatutoryRetentionEngine.calculateRetentionEndDate(istMidnight, 60);
    assert(istEnd.getUTCFullYear() === 2030, 'B.9: IST timestamp retention end year correctly calculated');
  }

  // ---------------------------------------------------------------------------
  // 3. DOMAIN C: DPDP Gazette Provision-by-Provision Verification
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Domain C: DPDP Complete Commencement vs Gazette G.S.R. 843(E) ---');
  {
    // C.1: Verify total count of provisions matches reference fixture exactly (25 provisions)
    const refCatalog = GAZETTE_GSR_843E_STATUTORY_REFERENCE;
    assert(refCatalog.length === 25, 'C.1: Independent statutory reference fixture contains exactly 25 provision groups');

    // C.2: Provision-by-provision comparison against Gazette reference
    const evalDate = new Date('2026-11-16T00:00:00.000Z');
    let matchedProvisions = 0;

    for (const ref of refCatalog) {
      const actual = DpdpCommencementEngine.evaluateProvision(ref.sectionKey, evalDate);
      if (
        actual.scheduledCommencementDate === ref.statutoryEffectiveDate &&
        actual.gazetteNotificationRef.includes(ref.gazetteClause)
      ) {
        matchedProvisions++;
      }
    }
    assert(matchedProvisions === 25, 'C.2: All 25 provisions in engine match Gazette G.S.R. 843(E) dates and clauses');

    // C.3: Provisions that commenced on publication (Clause a)
    const sec1 = DpdpCommencementEngine.evaluateProvision('Sec_1_2', evalDate);
    assert(sec1.currentStatus === 'IN_FORCE', 'C.3: Sec 1 & 2 in force since publication date (13 Nov 2025)');
    assert(sec1.isLegallyEnforceableNow === true, 'C.3b: Sec 1 & 2 are legally enforceable today');

    // C.4: 1-Year commencement group (Clause b: Sec 6(9) & Sec 27(1)(d))
    const sec69 = DpdpCommencementEngine.evaluateProvision('Sec_6_9', evalDate);
    assert(sec69.currentStatus === 'IN_FORCE', 'C.4: Sec 6(9) (Consent Manager registration) in force as of 13 Nov 2026');
    assert(sec69.isLegallyEnforceableNow === true, 'C.4b: Sec 6(9) legally enforceable against Data Fiduciaries');

    const sec646 = DpdpCommencementEngine.evaluateProvision('Sec_6_4_6', evalDate);
    assert(sec646.currentStatus === 'FUTURE_COMMENCEMENT', 'C.4d: Sec 6(4)-(6) (Consent Withdrawal) scheduled for 13 May 2027');

    const sec271d = DpdpCommencementEngine.evaluateProvision('Sec_27_1_d', evalDate);
    assert(sec271d.currentStatus === 'IN_FORCE', 'C.4c: Sec 27(1)(d) (DPBI voluntary undertakings) in force');

    // C.5: 18-Month future commencement group (Clause c: 13 May 2027)
    const sec5 = DpdpCommencementEngine.evaluateProvision('Sec_5', evalDate);
    assert(sec5.currentStatus === 'FUTURE_COMMENCEMENT', 'C.5: Sec 5 (Notice) is FUTURE_COMMENCEMENT');
    assert(sec5.isLegallyEnforceableNow === false, 'C.5b: Sec 5 is NOT legally enforceable today');

    const sec8 = DpdpCommencementEngine.evaluateProvision('Sec_8', evalDate);
    assert(sec8.currentStatus === 'FUTURE_COMMENCEMENT', 'C.5c: Sec 8 (General Obligations) is FUTURE_COMMENCEMENT');

    const sec11 = DpdpCommencementEngine.evaluateProvision('Sec_11', evalDate);
    assert(sec11.currentStatus === 'FUTURE_COMMENCEMENT', 'C.5d: Sec 11 (DSAR Access) is FUTURE_COMMENCEMENT');

    const sec44 = DpdpCommencementEngine.evaluateProvision('Sec_44_Schedule', evalDate);
    assert(sec44.currentStatus === 'FUTURE_COMMENCEMENT', 'C.5e: Sec 44 & Schedule are FUTURE_COMMENCEMENT');
  }

  // ---------------------------------------------------------------------------
  // 4. DOMAIN D: AML and Sanctions Source Freshness & Fail-Safe Invariants
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Domain D: AML and Sanctions Source Freshness & Fail-Safe Evidence ---');
  {
    // D.1: Source refresh succeeds -> updates checksum and status is ACTIVE
    const refreshRes = await AmlComplianceEngine.refreshSource({
      sourceCode: 'UNSC_1267',
      rawContent: '<SanctionsList version="2026.11.16"><Target>Dawood</Target></SanctionsList>',
      versionTag: 'UNSC-2026.11.16-V1',
      dbClient: db,
    });
    assert(refreshRes.success === true, 'D.1: Sanctions source refresh succeeds');
    assert(refreshRes.status === 'ACTIVE', 'D.1b: Source status is ACTIVE after refresh');
    assert(refreshRes.isContentChanged === true, 'D.1c: Content change detected from baseline empty hash');

    // D.2: Source refresh with unchanged content -> isContentChanged is false
    const refreshRes2 = await AmlComplianceEngine.refreshSource({
      sourceCode: 'UNSC_1267',
      rawContent: '<SanctionsList version="2026.11.16"><Target>Dawood</Target></SanctionsList>',
      versionTag: 'UNSC-2026.11.16-V1',
      dbClient: db,
    });
    assert(refreshRes2.isContentChanged === false, 'D.2: Unchanged source content does not trigger content-change flag');

    // D.3: Empty source content rejected -> REFRESH_FAILED
    const emptyRefresh = await AmlComplianceEngine.refreshSource({
      sourceCode: 'MHA_UAPA',
      rawContent: '   ',
      versionTag: 'MHA-EMPTY',
      dbClient: db,
    });
    assert(emptyRefresh.success === false, 'D.3: Empty source content strictly rejected');
    assert(emptyRefresh.status === 'REFRESH_FAILED', 'D.3b: Refresh status marked REFRESH_FAILED on empty body');

    // D.4: Malformed source content rejected -> REFRESH_FAILED
    const malformedRefresh = await AmlComplianceEngine.refreshSource({
      sourceCode: 'UNSC_1988',
      rawContent: 'MALFORMED_DATA_CORRUPT_XML_HEADER',
      versionTag: 'UNSC-MALFORMED',
      dbClient: db,
    });
    assert(malformedRefresh.success === false, 'D.4: Malformed source content rejected');
    assert(malformedRefresh.status === 'REFRESH_FAILED', 'D.4b: Status marked REFRESH_FAILED on malformed body');

    // Nobody is cleared against an empty list (Phase 93), so each list gets one made-up entry before the outcomes below.
    await loadSyntheticSanctionsLists(db);

    // D.5: Stale source blocks CLEAR outcome in screenSanctions
    await db.query(`UPDATE aml_screening_sources SET refresh_status = 'ACTIVE', last_refreshed_at = CURRENT_TIMESTAMP;`);
    await AmlComplianceEngine.markSourceStale('UNSC_1718', db);
    const staleScreening = await AmlComplianceEngine.screenSanctions(1, 'Rahul Sharma', db);
    assert(staleScreening.outcomeStatus === 'SOURCE_STALE', 'D.5: Stale source yields SOURCE_STALE outcome');
    assert(staleScreening.matchStatus !== 'NO_MATCH', 'D.5b: Stale source strictly prevents NO_MATCH / CLEAR outcome');

    // D.6: Failed source blocks CLEAR outcome in screenSanctions
    await db.query(`UPDATE aml_screening_sources SET refresh_status = 'ACTIVE', last_refreshed_at = CURRENT_TIMESTAMP;`);
    await AmlComplianceEngine.markSourceFailed('UNSC_1267', db);
    const failedScreening = await AmlComplianceEngine.screenSanctions(1, 'Rahul Sharma', db);
    assert(failedScreening.outcomeStatus === 'SOURCE_UNAVAILABLE', 'D.6: Failed source yields SOURCE_UNAVAILABLE');
    assert(failedScreening.matchStatus !== 'NO_MATCH', 'D.6b: Failed source strictly prevents CLEAR outcome');

    // Restore sources to active for subsequent tests
    await db.query(`UPDATE aml_screening_sources SET refresh_status = 'ACTIVE', last_refreshed_at = CURRENT_TIMESTAMP;`);

    // D.7: Exact match customer returns CONFIRMED_MATCH
    const matchRes = await AmlComplianceEngine.screenSanctions(1, 'DAWOOD IBRAHIM', db);
    assert(matchRes.outcomeStatus === 'CONFIRMED_MATCH', 'D.7: Exact watchlisted target returns CONFIRMED_MATCH');
    assert(matchRes.confidenceScore >= 95, 'D.7b: Match confidence score is >= 95');

    // D.8: Similar name returns POTENTIAL_MATCH
    const similarRes = await AmlComplianceEngine.screenSanctions(1, 'MOHAMMED KHAN TEST', db);
    assert(similarRes.outcomeStatus === 'POTENTIAL_MATCH', 'D.8: Similar name returns POTENTIAL_MATCH');

    // D.9: PEP screening mandates EDD without automatic rejection
    const pepRes = await AmlComplianceEngine.screenPep(1, 'MINISTER RAJESH SHARMA', true, db);
    assert(pepRes.outcomeStatus === 'REVIEW_REQUIRED', 'D.9: PEP match sets outcome REVIEW_REQUIRED (dual-control EDD mandated)');
    assert(pepRes.disclaimer.includes('PEP matches are NOT grounds for automatic rejection'), 'D.9b: Non-automatic rejection principle documented');
  }

  // ---------------------------------------------------------------------------
  // 5. DOMAIN E: Zero Raw Aadhaar Runtime and Storage Boundary Tests
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Domain E: Zero Raw Aadhaar Runtime and Storage Boundary Tests ---');
  {
    // E.1: Passing 12-digit number to verifyDigilockerXml strictly throws protection policy breach
    await assertRejects(
      async () => {
        await AadhaarDigilockerAdapter.verifyDigilockerXml('987654321098', 'Amit Kumar', '1990-01-01');
      },
      /Aadhaar Protection Policy Breach/,
      'E.1: Raw 12-digit Aadhaar strictly rejected with protection policy exception'
    );

    // E.2: Passing 12-digit number with dashes or spaces strictly throws
    await assertRejects(
      async () => {
        await AadhaarDigilockerAdapter.verifyDigilockerXml('9876-5432-1098', 'Amit Kumar', '1990-01-01');
      },
      /Aadhaar Protection Policy Breach/,
      'E.2: Formatted 12-digit Aadhaar strictly rejected'
    );

    // E.3: Only 4-digit input accepted, returning masked format XXXX-XXXX-1234
    const validAadhaar = await AadhaarDigilockerAdapter.verifyDigilockerXml('1234', 'Amit Kumar', '1990-01-01');
    assert(validAadhaar.aadhaarMasked === 'XXXX-XXXX-1234', 'E.3: Verified output is strictly masked XXXX-XXXX-1234');
    assert(validAadhaar.verificationStatus === 'SANDBOX_SIMULATED', 'E.3b: Verification status truthfully declared SANDBOX_SIMULATED');

    // E.4: Database schema verification: No raw aadhaar columns in database
    const colsRes = await db.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name ILIKE '%aadhaar%' ORDER BY column_name;`
    );
    const colNames = colsRes.rows.map((r: any) => r.column_name);
    assert(!colNames.includes('aadhaar_number'), 'E.4: Database does NOT contain raw aadhaar_number column');
    assert(colNames.includes('aadhaar_masked'), 'E.4b: Database contains only aadhaar_masked column');
    assert(colNames.includes('aadhaar_xml_hash'), 'E.4c: Database contains only aadhaar_xml_hash column');
  }

  // ---------------------------------------------------------------------------
  // 6. DOMAIN F: Consent Withdrawal, Idempotency & Downstream Outbox Propagation
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Domain F: Consent Withdrawal and Downstream Propagation ---');
  {
    // Seed participant and optional consent
    await db.query(`
      INSERT INTO participants (id, participant_type, mobile_number, email, status)
      VALUES (888, 'INDIVIDUAL_LENDER', '9988776655', 'lender888@test.com', 'ACTIVE')
      ON CONFLICT (id) DO NOTHING;
    `);

    // Record optional consent for MARKETING_OPT_IN
    await db.query(`
      INSERT INTO customer_consent_records
        (participant_id, purpose_code, consent_version, consent_text_sha256,
         ip_address, user_agent, channel, status)
      VALUES
        (888, 'MARKETING_OPT_IN', 'v1.0', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
         '127.0.0.1', 'AuditTestRunner', 'WEB_PORTAL', 'GRANTED');
    `);

    // F.1: Active consent confirmed before withdrawal
    const beforeActive = await ConsentManagementService.isConsentActive(888, 'MARKETING_OPT_IN', db);
    assert(beforeActive === true, 'F.1: Consent is active prior to withdrawal');

    // F.2: Withdraw consent under platform internal privacy controls (anticipating DPDP Act Section 6(4))
    const withdrawRes = await ConsentManagementService.withdrawConsent(888, 'MARKETING_OPT_IN', db);
    assert(withdrawRes.success === true, 'F.2: Consent withdrawal succeeds');
    assert(withdrawRes.idempotent === false, 'F.2b: First withdrawal is not idempotent (actual state change)');

    // F.3: Repeated withdrawal request is idempotent
    const repeatWithdraw = await ConsentManagementService.withdrawConsent(888, 'MARKETING_OPT_IN', db);
    assert(repeatWithdraw.success === true, 'F.3: Repeated withdrawal succeeds');
    assert(repeatWithdraw.idempotent === true, 'F.3b: Repeated withdrawal request is idempotent');

    // F.4: isConsentActive returns false post-withdrawal
    const afterActive = await ConsentManagementService.isConsentActive(888, 'MARKETING_OPT_IN', db);
    assert(afterActive === false, 'F.4: isConsentActive returns false post-withdrawal');

    // F.5: Transactional outbox received CONSENT_WITHDRAWN event
    const outboxRes = await db.query(
      `SELECT * FROM transactional_outbox
       WHERE aggregate_type = 'CONSENT' AND aggregate_id = '888' AND event_type = 'CONSENT_WITHDRAWN'
       ORDER BY created_at DESC LIMIT 1;`
    );
    assert(outboxRes.rows.length === 1, 'F.5: Transactional outbox contains exactly 1 CONSENT_WITHDRAWN event');
    const outboxRow = outboxRes.rows[0] as any;
    const outboxPayload = typeof outboxRow.payload === 'string'
      ? JSON.parse(outboxRow.payload)
      : outboxRow.payload;
    assert(outboxPayload.purposeCode === 'MARKETING_OPT_IN', 'F.5b: Outbox payload records withdrawn purposeCode');

    // F.6: Mandatory regulatory consent (e.g. KYC_PROCESSING) cannot be unilaterally withdrawn
    await assertRejects(
      async () => {
        await ConsentManagementService.withdrawConsent(888, 'KYC_PROCESSING', db);
      },
      /Processing Required by Law|Statutory Retention Block/,
      'F.6: Mandatory regulatory consent (KYC_PROCESSING) cannot be unilaterally withdrawn'
    );
  }

  // ---------------------------------------------------------------------------
  // 7. CRYPTOGRAPHIC DEPENDENCY STATUS REVIEW
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Cryptographic Dependency Status Review ---');
  {
    // C.1: Truthful status: Reports NOT_INTEGRATED
    const kmsStatus = DocumentVaultService.getKeyManagementStatus();
    assert(kmsStatus.status === 'NOT_INTEGRATED', 'C.1: Key management status truthfully reports NOT_INTEGRATED');
    assert(kmsStatus.isProductionReady === false, 'C.1b: isProductionReady is strictly false');
    assert(kmsStatus.disclosureNotes.includes('PRODUCTION_KEY_MANAGEMENT_STATUS: NOT_INTEGRATED'), 'C.1c: Explicit disclosure note present');

    // C.2: AES-256-GCM cipher envelope integrity
    const testSecret = 'TEST_VAULT_PAYLOAD_32_BYTES_KEY';
    const key = DocumentVaultService.deriveEncryptionKey(testSecret);
    const plaintext = Buffer.from('Confidential KYC Document Bytes');
    const aad = Buffer.from('Participant:888;Doc:PAN');

    const envelope = DocumentVaultService.encryptPayload(plaintext, key, aad);
    assert(envelope.iv.length === 12, 'C.2: AES-256-GCM IV is exactly 12 bytes (96 bits)');
    assert(envelope.authTag.length === 16, 'C.2b: AES-256-GCM Auth Tag is exactly 16 bytes (128 bits)');

    // C.3: Decrypt payload matches byte-for-byte
    const decrypted = DocumentVaultService.decryptPayload(envelope, key, aad);
    assert(decrypted.toString('utf8') === plaintext.toString('utf8'), 'C.3: Decrypted payload matches plaintext byte-for-byte');

    // C.4: Tampering with ciphertext throws authentication failure
    const tamperedCiphertext = Buffer.from(envelope.ciphertext);
    tamperedCiphertext[0] ^= 0xff; // Flip bits
    assertRejects(
      async () => {
        DocumentVaultService.decryptPayload({ ...envelope, ciphertext: tamperedCiphertext }, key, aad);
      },
      /Unsupported state or unable to authenticate data/,
      'C.4: Tampering with 1 byte of ciphertext throws authentication failure'
    );
  }

  console.log('\n=============================================================================');
  console.log(`PHASE 7.2.1 INDEPENDENT VERIFICATION SUITE: ${passed} Passed, ${failed} Failed`);
  console.log('=============================================================================');

  return { passed, failed, errors };
}

// Direct execution support
if (require.main === module) {
  runPhase721VerificationTests()
    .then(({ passed, failed, errors }) => {
      if (failed > 0) {
        console.error(`\nFAILED: ${failed} assertions failed.`);
        errors.forEach(e => console.error(`  - ${e}`));
        process.exit(1);
      } else {
        console.log(`\nSUCCESS: All ${passed} Phase 7.2.1 assertions passed cleanly.`);
        process.exit(0);
      }
    })
    .catch(err => {
      console.error('Fatal execution error:', err);
      process.exit(1);
    });
}
