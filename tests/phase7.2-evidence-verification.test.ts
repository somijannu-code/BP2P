// =============================================================================
// Phase 7.2: Independent Evidence Verification & Regulatory Accuracy Audit
// Validates:
//   1. Audit Domain A: RBI Registration Gate & Hard Operating Boundary
//   2. Audit Domain B: Complete DPDP Commencement Register (G.S.R. 843(E))
//   3. Audit Domain C: Aadhaar Legal Accuracy & Zero Raw Aadhaar
//   4. Audit Domain D: UDIN Format Validation vs Verification & Net-Worth Condition
//   5. Audit Domain E: AML/Sanctions Source Coverage & Fail-Safe Invariants
//   6. Audit Domain F: Production Cryptographic Readiness & KMS Status
//   7. Audit Domain G: Consent Evidence Integrity & Consent Withdrawal (Proactive Control)
//   8. Audit Domain H: PMLA Record Retention Clocks, Leap-Year & Legal Holds
// =============================================================================

import { FinancialExecutionGate } from '../src/lib/safety/execution-gate';
import { RegulatoryExecutionGate } from '../src/lib/safety/regulatory-gate';
import { DpdpCommencementEngine } from '../src/lib/compliance/dpdp-commencement';
import { AadhaarDigilockerAdapter } from '../src/lib/kyc/adapters/aadhaar-adapter';
import { PanVerificationAdapter } from '../src/lib/kyc/adapters/pan-adapter';
import { LenderOnboardingService } from '../src/lib/onboarding/lender';
import { AmlComplianceEngine } from '../src/lib/compliance/screening';
import { BusinessKycService } from '../src/lib/kyc/business';
import { DocumentVaultService } from '../src/lib/security/document-vault';
import { ConsentManagementService } from '../src/lib/consent/manager';
import { StatutoryRetentionEngine } from '../src/lib/security/retention-engine';
import { PostgresConnectionManager } from '../src/db/client';

export async function runPhase72EvidenceAuditTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function assert(condition: boolean, description: string): void {
    if (condition) {
      console.log(`  ✓ ${description}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${description}`);
      failed++;
      errors.push(description);
    }
  }

  console.log('\n=============================================================================');
  console.log('RUNNING PHASE 7.2 INDEPENDENT EVIDENCE VERIFICATION & AUDIT TEST SUITE');
  console.log('=============================================================================');

  // ---------------------------------------------------------------------------
  // 1. Audit Domain A: RBI Registration Gate & Operating Boundary
  // ---------------------------------------------------------------------------
  console.log('\n--- 1. Audit Domain A: RBI Registration Gate & Operating Boundary ---');
  {
    // 1.1 In sandbox, RBI registration status is PRE_REGISTRATION_SANDBOX and isRbiApproved is false
    const gateStatus = FinancialExecutionGate.getGateStatus();
    assert(gateStatus.rbiRegistrationStatus === 'PRE_REGISTRATION_SANDBOX', 'Default RBI status reports PRE_REGISTRATION_SANDBOX');
    assert(gateStatus.isRbiApproved === false, 'isRbiApproved is false in sandbox mode');

    // 1.2 Unapproved production execution is rejected when RBI CoR is not granted
    const originalEnv = process.env.FINANCIAL_ENVIRONMENT;
    const originalEscrow = process.env.LIVE_ESCROW_ENABLED;
    const originalRbiStatus = process.env.RBI_REGISTRATION_STATUS;
    const originalRbiCor = process.env.RBI_COR_NUMBER;

    try {
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      process.env.LIVE_ESCROW_ENABLED = 'true';
      delete process.env.RBI_REGISTRATION_STATUS;
      delete process.env.RBI_COR_NUMBER;

      let unapprovedProdBlocked = false;
      try {
        FinancialExecutionGate.assertOperationAllowed('ESCROW_TRANSFER');
      } catch (err: any) {
        unapprovedProdBlocked = err.message.includes('UNAPPROVED_PRODUCTION_EXECUTION') ||
                                err.message.includes('Unapproved Production Execution Blocked');
      }
      assert(unapprovedProdBlocked, 'Unapproved production escrow transfer strictly rejected without RBI CoR');
      assert(FinancialExecutionGate.isLiveEscrowAllowed() === false, 'isLiveEscrowAllowed returns false when RBI CoR is missing');

      // 1.3 Regulatory Gate in production also rejects live operations without RBI CoR
      process.env.REGULATORY_ENVIRONMENT = 'production';
      process.env.LIVE_PAN_VERIFICATION_ENABLED = 'true';
      let unapprovedRegBlocked = false;
      try {
        RegulatoryExecutionGate.assertOperationAllowed('PAN_VERIFICATION');
      } catch (err: any) {
        unapprovedRegBlocked = err.message.includes('UNAPPROVED_PRODUCTION_REGULATORY_EXECUTION') ||
                               err.message.includes('Unapproved Production Execution Blocked');
      }
      assert(unapprovedRegBlocked, 'Unapproved production PAN verification strictly rejected without RBI CoR');
      assert(RegulatoryExecutionGate.isLivePanVerificationAllowed() === false, 'isLivePanVerificationAllowed returns false without RBI CoR');
    } finally {
      // Restore environment
      process.env.FINANCIAL_ENVIRONMENT = originalEnv;
      process.env.LIVE_ESCROW_ENABLED = originalEscrow;
      if (originalRbiStatus) process.env.RBI_REGISTRATION_STATUS = originalRbiStatus;
      else delete process.env.RBI_REGISTRATION_STATUS;
      if (originalRbiCor) process.env.RBI_COR_NUMBER = originalRbiCor;
      else delete process.env.RBI_COR_NUMBER;
      delete process.env.REGULATORY_ENVIRONMENT;
      delete process.env.LIVE_PAN_VERIFICATION_ENABLED;
    }

    // 1.4 In sandbox, operations fail closed
    let sandboxLocked = false;
    try {
      FinancialExecutionGate.assertOperationAllowed('DISBURSEMENT');
    } catch (err: any) {
      sandboxLocked = err.message.includes('Financial execution gate is locked') || err.message.includes('Phase 5');
    }
    assert(sandboxLocked, 'Financial disbursement fails closed in sandbox mode');
  }

  // ---------------------------------------------------------------------------
  // 2. Audit Domain B: Complete DPDP Commencement Register (G.S.R. 843(E))
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Audit Domain B: Complete DPDP Commencement Register ---');
  {
    const refDate = new Date('2026-11-16T00:00:00.000Z');
    const allProvisions = DpdpCommencementEngine.getAllEvaluatedProvisions(refDate);

    // 2.1 Complete provision schedule count (all 20+ distinct statutory groups)
    assert(allProvisions.length >= 20, `Complete DPDP provision catalog contains ${allProvisions.length} entries (>= 20)`);

    // 2.2 Phase 1 (13 Nov 2025): Definitions and Board establishment are IN_FORCE
    const sec1_2 = DpdpCommencementEngine.evaluateProvision('Sec_1_2', refDate);
    assert(sec1_2.currentStatus === 'IN_FORCE', 'Sections 1 & 2 are IN_FORCE as of 16 Nov 2026');
    assert(sec1_2.isLegallyEnforceableNow === true, 'Sections 1 & 2 are legally enforceable');

    const sec18_26 = DpdpCommencementEngine.evaluateProvision('Sec_18_26', refDate);
    assert(sec18_26.currentStatus === 'IN_FORCE', 'Sections 18–26 (DPBI Constitution) are IN_FORCE');

    const sec40 = DpdpCommencementEngine.evaluateProvision('Sec_40_42_43', refDate);
    assert(sec40.currentStatus === 'IN_FORCE', 'Section 40 (Rule-Making Powers) is IN_FORCE');

    // 2.3 Phase 2 (13 Nov 2026): Section 6(9) Consent Manager Registration is IN_FORCE
    const sec6_9 = DpdpCommencementEngine.evaluateProvision('Sec_6_9', refDate);
    assert(sec6_9.currentStatus === 'IN_FORCE', 'Section 6(9) Consent Manager Registration is IN_FORCE as of 16 Nov 2026');
    assert(sec6_9.isLegallyEnforceableNow === true, 'Section 6(9) is legally enforceable');

    const sec6_4_6 = DpdpCommencementEngine.evaluateProvision('Sec_6_4_6', refDate);
    assert(sec6_4_6.currentStatus === 'FUTURE_COMMENCEMENT', 'Section 6(4)-(6) Consent Withdrawal is FUTURE_COMMENCEMENT (13 May 2027)');

    const sec27_1_d = DpdpCommencementEngine.evaluateProvision('Sec_27_1_d', refDate);
    assert(sec27_1_d.currentStatus === 'IN_FORCE', 'Section 27(1)(d) (DPBI Withdrawal Undertakings) is IN_FORCE');

    // 2.4 Phase 3 (13 May 2027): Future Commencement provisions
    const sec5 = DpdpCommencementEngine.evaluateProvision('Sec_5', refDate);
    assert(sec5.currentStatus === 'FUTURE_COMMENCEMENT', 'Section 5 Notice is FUTURE_COMMENCEMENT');
    assert(sec5.isLegallyEnforceableNow === false, 'Section 5 is NOT legally enforceable today');
    assert(sec5.platformImplementationStatus === 'PROACTIVE_ADOPTION', 'Section 5 adopted proactively by platform');

    const sec8 = DpdpCommencementEngine.evaluateProvision('Sec_8', refDate);
    assert(sec8.currentStatus === 'FUTURE_COMMENCEMENT', 'Section 8 General Obligations is FUTURE_COMMENCEMENT');

    const sec11 = DpdpCommencementEngine.evaluateProvision('Sec_11', refDate);
    assert(sec11.currentStatus === 'FUTURE_COMMENCEMENT', 'Section 11 DSAR Access is FUTURE_COMMENCEMENT');

    const sec17 = DpdpCommencementEngine.evaluateProvision('Sec_17', refDate);
    assert(sec17.currentStatus === 'FUTURE_COMMENCEMENT', 'Section 17 Statutory Exemptions is FUTURE_COMMENCEMENT');

    const sec44 = DpdpCommencementEngine.evaluateProvision('Sec_44_Schedule', refDate);
    assert(sec44.currentStatus === 'FUTURE_COMMENCEMENT', 'Section 44 & Schedule are FUTURE_COMMENCEMENT');
  }

  // ---------------------------------------------------------------------------
  // 3. Audit Domain C: Aadhaar Legal Accuracy & Zero Raw Aadhaar
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Audit Domain C: Aadhaar Legal Accuracy & Zero Raw Aadhaar ---');
  {
    // 3.1 Raw 12-digit Aadhaar input strictly rejected
    let rawBlocked = false;
    try {
      await AadhaarDigilockerAdapter.verifyDigilockerXml('987654321098', 'Amit Verma', '1990-01-01');
    } catch (err: any) {
      rawBlocked = err.message.includes('Aadhaar Protection Policy Breach') && err.message.includes('last 4 digits');
    }
    assert(rawBlocked, 'Raw 12-digit Aadhaar input strictly rejected with explicit protection policy exception');

    // 3.2 4-digit masked offline verification succeeds in sandbox
    const result = await AadhaarDigilockerAdapter.verifyDigilockerXml('4321', 'Amit Verma', '1990-01-01');
    assert(result.aadhaarMasked === 'XXXX-XXXX-4321', 'Only masked identifier persisted (XXXX-XXXX-4321)');
    assert(result.verificationStatus === 'SANDBOX_SIMULATED', 'Verification status truthfully reports SANDBOX_SIMULATED');
    assert(result.issuerValidationStatus === 'SANDBOX_SIMULATED_ISSUER', 'Issuer validation reports SANDBOX_SIMULATED_ISSUER');
    assert(result.evidenceDisclaimer.includes('does not represent live UIDAI digital certificate validation'),
      'Truthful disclaimer confirms SHA-256 is document byte integrity, not UIDAI root certificate validation');

    // 3.3 Mask helper
    assert(AadhaarDigilockerAdapter.maskAadhaar('1234') === 'XXXX-XXXX-1234', 'Mask helper masks 4-digit input correctly');
  }

  // ---------------------------------------------------------------------------
  // 4. Audit Domain D: UDIN and CA Certificate Requirements
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Audit Domain D: UDIN and CA Certificate Requirements ---');
  {
    // 4.1 Bare boolean claim without caCertificate details is strictly rejected for exposure > 10L
    let bareBooleanBlocked = false;
    try {
      LenderOnboardingService.validateLenderExposure({
        plannedP2pExposurePaise: 150000000n, // ₹15 Lakhs
        declaredOutsideP2pExposurePaise: 0n,
        hasCaNetWorthCert: true, // Bare boolean without cert details!
      });
    } catch (err: any) {
      bareBooleanBlocked = err.message.includes('CA_CERTIFICATE_MANDATORY');
    }
    assert(bareBooleanBlocked, 'Exposure > ₹10L with bare boolean claim (missing cert details) strictly rejected');

    // 4.2 Minimum net worth of ₹50L enforced
    let insufficientNetWorthBlocked = false;
    try {
      LenderOnboardingService.validateLenderExposure({
        plannedP2pExposurePaise: 150000000n, // ₹15 Lakhs
        declaredOutsideP2pExposurePaise: 0n,
        caCertificate: {
          caMembershipNumber: '123456',
          caUdin: '25123456ABCDEF1234',
          certifiedNetWorthPaise: 400000000n, // ₹40 Lakhs (Below ₹50L minimum!)
          issueDate: '2026-06-01',
        },
      });
    } catch (err: any) {
      insufficientNetWorthBlocked = err.message.includes('INSUFFICIENT_CERTIFIED_NET_WORTH');
    }
    assert(insufficientNetWorthBlocked, 'CA certificate certifying ₹40L (< ₹50L) strictly rejected per Paragraph 26');

    // 4.3 Malformed UDIN rejected (must match 2-digit year + 6-digit membership + 10 alphanumeric)
    let badUdinBlocked = false;
    try {
      LenderOnboardingService.validateLenderExposure({
        plannedP2pExposurePaise: 150000000n,
        declaredOutsideP2pExposurePaise: 0n,
        caCertificate: {
          caMembershipNumber: '123456',
          caUdin: 'INVALID_SHORT_UDIN',
          certifiedNetWorthPaise: 600000000n,
          issueDate: '2026-06-01',
        },
      });
    } catch (err: any) {
      badUdinBlocked = err.message.includes('INVALID_UDIN');
    }
    assert(badUdinBlocked, 'Malformed UDIN format strictly rejected');

    // 4.4 Valid UDIN, membership, and net worth >= ₹50L accepted
    const validExposure = LenderOnboardingService.validateLenderExposure({
      plannedP2pExposurePaise: 150000000n,
      declaredOutsideP2pExposurePaise: 0n,
      caCertificate: {
        caMembershipNumber: '123456',
        caUdin: '25123456ABCDEF1234',
        certifiedNetWorthPaise: 500000000n, // Exactly ₹50 Lakhs
        issueDate: '2026-06-01',
      },
    });
    assert(validExposure.hasValidCaCertificate === true, 'Valid CA certificate with >= ₹50L net worth accepted');
    assert(validExposure.caCertificateDetails?.caUdin === '25123456ABCDEF1234', 'UDIN recorded in validation summary');

    // 4.5 Expired CA certificate (> 12 months under internal policy) rejected
    let expiredCertBlocked = false;
    try {
      LenderOnboardingService.validateLenderExposure({
        plannedP2pExposurePaise: 150000000n,
        declaredOutsideP2pExposurePaise: 0n,
        caCertificate: {
          caMembershipNumber: '123456',
          caUdin: '24123456ABCDEF1234',
          certifiedNetWorthPaise: 500000000n,
          issueDate: '2024-01-01', // > 12 months ago
        },
      });
    } catch (err: any) {
      expiredCertBlocked = err.message.includes('EXPIRED_CA_CERTIFICATE');
    }
    assert(expiredCertBlocked, 'CA certificate issued > 12 months ago rejected under internal governance policy');
  }

  // ---------------------------------------------------------------------------
  // 5. Audit Domain E: AML/Sanctions Source Coverage & Fail-Safe Invariants
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Audit Domain E: AML/Sanctions Source Coverage & Fail-Safe Invariants ---');
  {
    // 5.1 Stale source never outputs CLEAR
    const staleResult = await AmlComplianceEngine.screenSanctions(101, 'Rahul Sharma', undefined, { simulateStaleSource: true });
    assert(staleResult.outcomeStatus === 'SOURCE_STALE', 'Stale source returns SOURCE_STALE');
    assert(staleResult.outcomeStatus !== 'CLEAR', 'Stale source strictly prevents CLEAR outcome');

    // 5.2 Query failure never outputs CLEAR
    const failResult = await AmlComplianceEngine.screenSanctions(101, 'Rahul Sharma', undefined, { simulateQueryFailure: true });
    assert(failResult.outcomeStatus === 'SCREENING_FAILED', 'Query failure returns SCREENING_FAILED');
    assert(failResult.outcomeStatus !== 'CLEAR', 'Query failure strictly prevents CLEAR outcome');

    // 5.3 Exact sanctions match produces CONFIRMED_MATCH
    const matchResult = await AmlComplianceEngine.screenSanctions(101, 'SANCTION_TEST TERROR_WATCH');
    assert(matchResult.outcomeStatus === 'CONFIRMED_MATCH', 'Known watch test alias returns CONFIRMED_MATCH');

    // 5.4 PEP match transitions to REVIEW_REQUIRED for EDD (Non-automatic rejection)
    const pepRisk = AmlComplianceEngine.assessCustomerRisk({
      participantId: 202,
      customerType: 'INDIVIDUAL_BORROWER',
      occupationType: 'PUBLIC_SERVICE',
      annualIncomePaise: 200000000n,
      sourceOfFunds: 'SALARY',
      isPoliticallyExposed: true,
      pepCategory: 'DOMESTIC_PEP',
      sanctionsMatchStatus: 'NO_MATCH',
    });
    assert(pepRisk.riskCategory === 'HIGH', 'PEP customer classified as HIGH risk');
    assert(pepRisk.eddRequired === true, 'Enhanced Due Diligence (EDD) mandated for PEP customer');

    // 5.5 Beneficial Ownership threshold for Pvt Ltd is strictly > 10%
    const pvtLtdRule = BusinessKycService.getStatutoryRule('PRIVATE_LIMITED');
    assert(pvtLtdRule.thresholdBps === 1000, 'Pvt Ltd statutory threshold is exactly 10% (1000 bps) under Rule 9(3)(a)');
  }

  // ---------------------------------------------------------------------------
  // 6. Audit Domain F: Production Cryptographic Readiness & KMS Status
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Audit Domain F: Production Cryptographic Readiness & KMS Status ---');
  {
    // 6.1 Key Management Status truthfully discloses NOT_INTEGRATED in sandbox
    const kmsStatus = DocumentVaultService.getKeyManagementStatus();
    assert(kmsStatus.status === 'NOT_INTEGRATED', 'KMS status truthfully reports NOT_INTEGRATED');
    assert(kmsStatus.isProductionReady === false, 'isProductionReady is false without KMS/HSM');
    assert(kmsStatus.disclosureNotes.includes('PRODUCTION_KEY_MANAGEMENT_STATUS: NOT_INTEGRATED'),
      'Disclosure notes explicitly state PRODUCTION_KEY_MANAGEMENT_STATUS: NOT_INTEGRATED');

    // 6.2 AES-256-GCM authenticated encryption and decryption
    const key = DocumentVaultService.deriveEncryptionKey();
    const testPlaintext = Buffer.from('Confidential KYC PII Payload Data: PAN ABCDE1234F');
    const aad = Buffer.from('PARTICIPANT:101:DOC:PAN_CARD');

    const encrypted = DocumentVaultService.encryptPayload(testPlaintext, key, aad);
    assert(encrypted.iv.length === 12, 'AES-256-GCM IV is exactly 12 bytes');
    assert(encrypted.authTag.length === 16, 'AES-256-GCM Auth Tag is exactly 16 bytes');

    const decrypted = DocumentVaultService.decryptPayload(encrypted, key, aad);
    assert(decrypted.toString('utf-8') === testPlaintext.toString('utf-8'), 'Decrypted payload matches plaintext byte-for-byte');

    // 6.3 Tampered ciphertext is rejected
    const tamperedCiphertext = Buffer.from(encrypted.ciphertext);
    tamperedCiphertext[0] ^= 0xff; // Flip bits
    let tamperDetected = false;
    try {
      DocumentVaultService.decryptPayload({ ...encrypted, ciphertext: tamperedCiphertext }, key, aad);
    } catch {
      tamperDetected = true;
    }
    assert(tamperDetected, 'Tampering with 1 byte of ciphertext throws authentication failure');

    // 6.4 Tampered AAD is rejected
    let aadTamperDetected = false;
    try {
      DocumentVaultService.decryptPayload(encrypted, key, Buffer.from('PARTICIPANT:999:DOC:PAN_CARD'));
    } catch {
      aadTamperDetected = true;
    }
    assert(aadTamperDetected, 'Tampering with Additional Authenticated Data (AAD) throws authentication failure');

    // 6.5 Secure download token cross-user forgery rejected
    const tokenObj = DocumentVaultService.generateSecureAccessToken('DOC-101', 101, 15);
    const crossUserVerify = DocumentVaultService.verifySecureAccessToken('DOC-101', 202, tokenObj.token);
    assert(crossUserVerify.isValid === false, 'Cross-user token presentation by unauthorized user rejected');
    assert(Boolean(crossUserVerify.reason?.includes('UNAUTHORIZED_TOKEN')), 'Reason indicates signature mismatch or forgery');
  }

  // ---------------------------------------------------------------------------
  // 7. Audit Domain G: Consent Evidence Integrity & Consent Withdrawal (Proactive Control)
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Audit Domain G: Consent Evidence Integrity & Consent Withdrawal (Proactive Control) ---');
  {
    // 7.1 Pre-selected consent without affirmative action strictly rejected
    let preSelectedBlocked = false;
    try {
      await ConsentManagementService.grantConsent({
        participantId: 101,
        purposeCode: 'MARKETING_PROMOTIONS',
        consentText: 'I agree to marketing communications',
        isAffirmativeOptIn: false, // Pre-selected / dark pattern!
      });
    } catch (err: any) {
      preSelectedBlocked = err.message.includes('AFFIRMATIVE_ACTION_REQUIRED');
    }
    assert(preSelectedBlocked, 'Pre-selected consent without affirmative action strictly rejected under DPDP Section 6');

    // 7.2 Session spoofing / unauthenticated consent rejected
    let spoofBlocked = false;
    try {
      await ConsentManagementService.grantConsent({
        participantId: 101,
        authenticatedUserId: 999, // Mismatched user!
        purposeCode: 'MARKETING_PROMOTIONS',
        consentText: 'I agree to marketing communications',
        isAffirmativeOptIn: true,
      });
    } catch (err: any) {
      spoofBlocked = err.message.includes('AUTHENTICATION_MISMATCH');
    }
    assert(spoofBlocked, 'Unauthenticated / spoofed user consent strictly blocked');

    // 7.3 Section 6(4)-(6) Consent Withdrawal is FUTURE_COMMENCEMENT and operational proactively
    const withdrawalContext = DpdpCommencementEngine.getLegalContextForFeature('CONSENT_WITHDRAWAL');
    assert(withdrawalContext.dpdpStatus === 'FUTURE_COMMENCEMENT', 'Consent withdrawal has future commencement status under DPDP');
    assert(withdrawalContext.isProactiveAdoption === true, 'Consent withdrawal is internal privacy control (proactive adoption)');

    const cmContext = DpdpCommencementEngine.getLegalContextForFeature('CONSENT_MANAGER_REGISTRATION');
    assert(cmContext.dpdpStatus === 'IN_FORCE', 'Consent Manager Registration is IN_FORCE under Section 6(9)');
  }

  // ---------------------------------------------------------------------------
  // 8. Audit Domain H: PMLA Record Retention Clocks, Leap-Year & Legal Holds
  // ---------------------------------------------------------------------------
  console.log('\n--- 8. Audit Domain H: PMLA Record Retention Clocks, Leap-Year & Legal Holds ---');
  {
    // 8.1 Clock 1: Transaction Records (5 years from transaction date)
    const txDate = new Date('2021-06-15T10:00:00.000Z');
    const evalAtYear3 = StatutoryRetentionEngine.evaluateTransactionRecordClock(txDate, new Date('2024-06-15T10:00:00.000Z'));
    assert(evalAtYear3.status === 'RETENTION_ACTIVE', 'Transaction at Year 3 is RETENTION_ACTIVE');
    assert(evalAtYear3.isEligibleForErasure === false, 'Cannot erase transaction during active retention');

    const evalAtYear6 = StatutoryRetentionEngine.evaluateTransactionRecordClock(txDate, new Date('2027-06-15T10:00:00.000Z'));
    assert(evalAtYear6.status === 'RETENTION_EXPIRED', 'Transaction at Year 6 is RETENTION_EXPIRED');
    assert(evalAtYear6.isEligibleForErasure === true, 'Transaction eligible for purge after 5 years');

    // 8.2 Clock 2: Customer Identity Records (5 years from LATER of closure or termination)
    const activeCustomer = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
      hasActiveLoansOrInvestments: true,
    });
    assert(activeCustomer.status === 'RETENTION_ACTIVE', 'Active customer is indefinitely RETENTION_ACTIVE');
    assert(activeCustomer.isEligibleForErasure === false, 'Active customer records cannot be deleted');

    // 8.3 Leap-Year Boundary Calculation: Feb 29, 2024 + 5 Years
    const leapDay = new Date('2024-02-29T12:00:00.000Z');
    const leapEnd = StatutoryRetentionEngine.calculateRetentionEndDate(leapDay, 60);
    assert(leapEnd.getUTCFullYear() === 2029, 'Leap day + 5 years resolves to year 2029');
    assert(leapEnd instanceof Date && !isNaN(leapEnd.getTime()), 'Leap day retention end date is a valid date object');

    // 8.4 Legal Hold Override
    const legalHoldRecord = StatutoryRetentionEngine.evaluateTransactionRecordClock(
      txDate,
      new Date('2028-01-01T00:00:00.000Z'), // Past 5 years
      true, // Active legal hold
      'FIU-IND STR Investigation Ref: 2026/STR/402'
    );
    assert(legalHoldRecord.status === 'LEGAL_HOLD', 'Legal Hold status overrides expired retention timer');
    assert(legalHoldRecord.isEligibleForErasure === false, 'Record under Legal Hold strictly blocked from erasure');
  }

  console.log('\n=============================================================================');
  console.log(`PHASE 7.2 EVIDENCE AUDIT SUITE: ${passed} Passed, ${failed} Failed`);
  console.log('=============================================================================');

  return { passed, failed, errors };
}

// Auto-run if executed directly
if (process.argv[1]?.endsWith('phase7.2-evidence-verification.test.ts')) {
  runPhase72EvidenceAuditTests().then(res => {
    if (res.failed > 0) process.exit(1);
  });
}
