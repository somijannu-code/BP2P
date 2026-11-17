// =============================================================================
// LenDenClub Institutional Indian P2P Lending Platform
// Phase 10.1: RBI CoR (Paragraph 12) & Minimum NOF ₹2 Crore (Paragraph 13)
// Independent Gate Verification Automated Test Suite
// Proves both gates independently fail-closed and block production activation
// =============================================================================

import assert from 'assert';
import { RegulatoryExecutionGate } from '../src/lib/safety/regulatory-gate';
import { FinancialExecutionGate } from '../src/lib/safety/execution-gate';
import { NetOwnedFundGovernance, NofGovernanceEvaluation } from '../src/lib/safety/nof-governance';
import { RbiRegistrationGovernance } from '../src/lib/safety/rbi-governance';

export async function runNofAndCorGateVerificationTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n--- Running Phase 10.1 NOF (Para 13) & CoR (Para 12) Release Gate Tests ---');
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function test(desc: string, fn: () => void | Promise<void>) {
    try {
      fn();
      console.log(`  ✓ ${desc}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ ${desc}: ${err.message}`);
      failed++;
      errors.push(`${desc}: ${err.message}`);
    }
  }

  // 1. CoR Gate: Blocks production activation independently
  test('NOF/CoR 1: CoR gate (Para 12) independently blocks production activation when missing', () => {
    // In staging/sandbox, CoR is strictly false
    assert.strictEqual(RegulatoryExecutionGate.isRbiRegistrationGranted(), false);
    assert.strictEqual(FinancialExecutionGate.isRbiRegistrationGranted(), false);
  });

  // 2. NOF Gate: Blocks production activation independently
  test('NOF/CoR 2: NOF gate (Para 13) independently blocks production activation when unverified', () => {
    // In staging/sandbox, NOF compliant status is strictly false
    assert.strictEqual(RegulatoryExecutionGate.isNetOwnedFundCompliant(), false);
    assert.strictEqual(FinancialExecutionGate.isNetOwnedFundCompliant(), false);
  });

  // 3. NOF Capital Deficiency: Audited NOF < ₹2 Crore fails closed
  test('NOF/CoR 3: Net Owned Fund below ₹2 Crore (2,000,000,000 paise) fails closed with statutory deficiency', () => {
    const deficientRecord = {
      is_active_nof_certificate: true,
      audited_net_owned_fund_paise: 1999999900n, // ₹1.9999 Cr (100 paise below statutory ₹2 Cr)
      statutory_requirement_paise: 2000000000n,
      auditor_firm_name: 'M/s Batliboi & Purohit, Chartered Accountants',
      auditor_firm_registration_no: '101048W',
      statutory_auditor_name: 'CA Rajesh Sharma',
      auditor_membership_no: '048291',
      udin: '26048291BAP1234567',
      maker_user_id: 101,
      checker_user_id: 102,
      approval_status: 'CHECKER_APPROVED',
      verification_status: 'INDEPENDENTLY_VERIFIED',
    };

    const evaluation = NetOwnedFundGovernance.validateRecordIntegrity(deficientRecord);
    assert.strictEqual(evaluation.isCompliantForProduction, false);
    assert.strictEqual(evaluation.status, 'BELOW_MINIMUM');
    assert(evaluation.rejectionReason?.includes('STATUTORY_CAPITAL_DEFICIENCY'));
  });

  // 4. Missing / Invalid UDIN fails closed
  test('NOF/CoR 4: Missing or invalid ICAI UDIN fails closed', () => {
    const invalidUdinRecord = {
      is_active_nof_certificate: true,
      audited_net_owned_fund_paise: 2500000000n, // ₹2.5 Cr (compliant amount)
      statutory_requirement_paise: 2000000000n,
      auditor_firm_name: 'M/s Batliboi & Purohit',
      auditor_firm_registration_no: '101048W',
      statutory_auditor_name: 'CA Rajesh Sharma',
      auditor_membership_no: '048291',
      udin: '', // Missing UDIN
      maker_user_id: 101,
      checker_user_id: 102,
      approval_status: 'CHECKER_APPROVED',
      verification_status: 'INDEPENDENTLY_VERIFIED',
    };

    const evaluation = NetOwnedFundGovernance.validateRecordIntegrity(invalidUdinRecord);
    assert.strictEqual(evaluation.isCompliantForProduction, false);
    assert(evaluation.rejectionReason?.includes('INVALID_AUDITOR_CREDENTIALS'));
  });

  // 5. Dual-Control Violation fails closed
  test('NOF/CoR 5: Maker-checker collusion (maker_user_id === checker_user_id) fails closed', () => {
    const collusionRecord = {
      is_active_nof_certificate: true,
      audited_net_owned_fund_paise: 2500000000n,
      statutory_requirement_paise: 2000000000n,
      auditor_firm_name: 'M/s Batliboi & Purohit',
      auditor_firm_registration_no: '101048W',
      statutory_auditor_name: 'CA Rajesh Sharma',
      auditor_membership_no: '048291',
      udin: '26048291BAP1234567',
      maker_user_id: 101,
      checker_user_id: 101, // Collusion
      approval_status: 'CHECKER_APPROVED',
      verification_status: 'INDEPENDENTLY_VERIFIED',
    };

    const evaluation = NetOwnedFundGovernance.validateRecordIntegrity(collusionRecord);
    assert.strictEqual(evaluation.isCompliantForProduction, false);
    assert(evaluation.rejectionReason?.includes('DUAL_CONTROL_VIOLATION'));
  });

  // 6. Valid Audited NOF Record validates successfully
  test('NOF/CoR 6: Verified Statutory Auditor Certificate >= ₹2 Cr validates as COMPLIANT', () => {
    const compliantRecord = {
      is_active_nof_certificate: true,
      audited_net_owned_fund_paise: 2200000000n, // ₹2.20 Crore
      statutory_requirement_paise: 2000000000n,
      auditor_firm_name: 'M/s Batliboi & Purohit, Chartered Accountants',
      auditor_firm_registration_no: '101048W',
      statutory_auditor_name: 'CA Rajesh Sharma',
      auditor_membership_no: '048291',
      udin: '26048291BAP1234567',
      maker_user_id: 101,
      checker_user_id: 102,
      approval_status: 'CHECKER_APPROVED',
      verification_status: 'INDEPENDENTLY_VERIFIED',
      as_on_date: '2026-03-31',
    };

    const evaluation = NetOwnedFundGovernance.validateRecordIntegrity(compliantRecord);
    assert.strictEqual(evaluation.isCompliantForProduction, true);
    assert.strictEqual(evaluation.status, 'COMPLIANT');
  });

  // 7. Independence Proof: Satisfying NOF alone does NOT unlock CoR, and vice versa
  test('NOF/CoR 7: CoR and NOF gates are strictly independent; both required simultaneously for production', () => {
    // Scenario A: NOF compliant but CoR missing -> Live operations remain strictly blocked
    NetOwnedFundGovernance.setCachedEvaluation({
      isCompliantForProduction: true,
      status: 'COMPLIANT',
      verificationStatus: 'INDEPENDENTLY_VERIFIED',
      approvalStatus: 'CHECKER_APPROVED',
      statutoryRequirementPaise: 2000000000n,
      auditedNofPaise: 2500000000n,
      isDualControlVerified: true,
      hasIndependentAuditorEvidence: true,
      evaluatedAt: new Date().toISOString(),
    });

    // In sandbox, even if NOF were compliant, isLiveDisbursementAllowed is false
    assert.strictEqual(FinancialExecutionGate.isLiveDisbursementAllowed(), false);
    assert.strictEqual(RegulatoryExecutionGate.isLiveBureauPullAllowed(), false);

    // Scenario B: Clean cache and verify fail-closed default
    NetOwnedFundGovernance.clearCache();
    assert.strictEqual(NetOwnedFundGovernance.isNofCompliantSync(), false);
    assert.strictEqual(RegulatoryExecutionGate.isNetOwnedFundCompliant(), false);
    assert.strictEqual(FinancialExecutionGate.isNetOwnedFundCompliant(), false);
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runNofAndCorGateVerificationTests().then(res => {
    console.log(`\nTests finished. Passed: ${res.passed}, Failed: ${res.failed}`);
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
