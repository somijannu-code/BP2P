// =============================================================================
// PHASE 7.1 AUTOMATED TEST SUITE: REGULATORY ACCURACY, KYC VERIFICATION,
// DUAL-CLOCK RETENTION, VAULT CRYPTOGRAPHY & COMPLIANCE REMEDIATION
// Governing Statutes:
//   - RBI NBFC-P2P Master Directions 2025 Paragraphs 26, 51-53
//   - RBI KYC Master Directions 2025 §33, §41-42, §58
//   - Prevention of Money Laundering Act, 2002 §12 & PML Rules 2005 Rule 3 & 9(3)
//   - Digital Personal Data Protection Act, 2023 & Gazette Notification G.S.R. 843(E)
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '../src/db/client';
import { LenderOnboardingService } from '../src/lib/onboarding/lender';
import { GrievanceRedressalService } from '../src/lib/compliance/grievance';
import { DpdpCommencementEngine } from '../src/lib/compliance/dpdp-commencement';
import { StatutoryRetentionEngine } from '../src/lib/security/retention-engine';
import { PanVerificationAdapter } from '../src/lib/kyc/adapters/pan-adapter';
import { AadhaarDigilockerAdapter } from '../src/lib/kyc/adapters/aadhaar-adapter';
import { AmlComplianceEngine } from '../src/lib/compliance/screening';
import { BusinessKycService } from '../src/lib/kyc/business';
import { DocumentVaultService } from '../src/lib/security/document-vault';
import { ConsentManagementService } from '../src/lib/consent/manager';

export async function runPhase71RemediationTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function assert(condition: boolean, desc: string) {
    if (condition) {
      console.log(`  ✓ ${desc}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${desc}`);
      failed++;
      errors.push(desc);
    }
  }

  const db = await PostgresConnectionManager.getClient(true);

  console.log('\n=============================================================================');
  console.log('RUNNING PHASE 7.1 REGULATORY ACCURACY & COMPLIANCE REMEDIATION TEST SUITE');
  console.log('=============================================================================');

  // ---------------------------------------------------------------------------
  // 1. Workstream A: Lender Exposure & CA Net-Worth Logic (RBI Paragraph 26)
  // ---------------------------------------------------------------------------
  console.log('\n--- 1. Lender Exposure & CA Net-Worth Logic ---');
  try {
    // 1.1 Exposure exactly ₹10 Lakhs (No CA certificate required)
    const exp10L = LenderOnboardingService.validateLenderExposure({
      plannedP2pExposurePaise: 60000000n, // ₹6L
      declaredOutsideP2pExposurePaise: 40000000n, // ₹4L (Total ₹10L)
    });
    assert(exp10L.isWithinStatutoryCap === true, 'Exposure exactly ₹10L is within cap');
    assert(exp10L.caCertificateRequired === false, 'Exposure exactly ₹10L does not trigger CA certificate requirement');

    // 1.2 Exposure > ₹10 Lakhs without CA certificate (Must be rejected)
    let missingCaCertBlocked = false;
    try {
      LenderOnboardingService.validateLenderExposure({
        plannedP2pExposurePaise: 70000000n, // ₹7L
        declaredOutsideP2pExposurePaise: 40000000n, // ₹4L (Total ₹11L > ₹10L)
        hasCaNetWorthCert: false,
      });
    } catch (err: any) {
      missingCaCertBlocked = err.message.includes('CA_CERTIFICATE_MANDATORY');
    }
    assert(missingCaCertBlocked, 'Exposure > ₹10L without CA certificate strictly blocked');

    // 1.3 Exposure > ₹10 Lakhs with CA cert certifying LESS than ₹50 Lakhs (Must be rejected!)
    let insufficientNetWorthBlocked = false;
    try {
      LenderOnboardingService.validateLenderExposure({
        plannedP2pExposurePaise: 120000000n, // ₹12L
        declaredOutsideP2pExposurePaise: 0n,
        caCertificate: {
          caMembershipNumber: '098765',
          caUdin: '24098765AAAAAA1234',
          certifiedNetWorthPaise: 300000000n, // ₹30 Lakhs (< ₹50L Statutory Mandate)
          issueDate: '2026-06-01',
        },
      });
    } catch (err: any) {
      insufficientNetWorthBlocked = err.message.includes('INSUFFICIENT_CERTIFIED_NET_WORTH');
    }
    assert(insufficientNetWorthBlocked, 'CA certificate certifying net worth below ₹50L strictly rejected per Paragraph 26');

    // 1.4 Exposure > ₹10 Lakhs with CA cert certifying EXACTLY ₹50 Lakhs (Must succeed!)
    const validCert50L = LenderOnboardingService.validateLenderExposure({
      plannedP2pExposurePaise: 150000000n, // ₹15L
      declaredOutsideP2pExposurePaise: 50000000n, // ₹5L (Total ₹20L)
      caCertificate: {
        caMembershipNumber: '098765',
        caUdin: '24098765AAAAAA1234',
        certifiedNetWorthPaise: 500000000n, // Exactly ₹50 Lakhs
        issueDate: '2026-06-01',
      },
    });
    assert(validCert50L.hasValidCaCertificate === true, 'CA cert with exactly ₹50L net worth accepted');
    assert(validCert50L.caCertificateDetails?.caUdin === '24098765AAAAAA1234', 'UDIN correctly recorded in evidence');

    // 1.5 Expired CA Certificate (> 365 Days) (Must be rejected)
    let expiredCertBlocked = false;
    try {
      LenderOnboardingService.validateLenderExposure({
        plannedP2pExposurePaise: 150000000n,
        declaredOutsideP2pExposurePaise: 0n,
        caCertificate: {
          caMembershipNumber: '098765',
          caUdin: '24098765AAAAAA1234',
          certifiedNetWorthPaise: 600000000n,
          issueDate: '2025-01-01', // > 365 days ago
        },
      });
    } catch (err: any) {
      expiredCertBlocked = err.message.includes('EXPIRED_CA_CERTIFICATE');
    }
    assert(expiredCertBlocked, 'CA certificate older than 12 months rejected as expired');

    // 1.6 Aggregate Exposure > ₹50 Lakhs (Must be rejected)
    let aggregateLimitBlocked = false;
    try {
      LenderOnboardingService.validateLenderExposure({
        plannedP2pExposurePaise: 350000000n,
        declaredOutsideP2pExposurePaise: 200000000n, // Total ₹55L > ₹50L Cap
      });
    } catch (err: any) {
      aggregateLimitBlocked = err.message.includes('EXPOSURE_LIMIT_BREACH');
    }
    assert(aggregateLimitBlocked, 'Aggregate exposure exceeding ₹50L cap strictly rejected');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 1 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // 2. Workstream B: Grievance Redressal & Ombudsman Timelines (RBI Paragraphs 51-53)
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Grievance Redressal & Ombudsman Governance ---');
  try {
    // 2.1 Governance Config Retrieval (Pending Board appointment disclaimer)
    const config = await GrievanceRedressalService.getGovernanceConfig(db);
    assert(config.configStatus === 'PENDING_BOARD_APPOINTMENT', 'GRO config defaults to PENDING_BOARD_APPOINTMENT');
    assert(config.ombudsmanEligible === false, 'Ombudsman eligibility is not falsely claimed without CoR');

    // 2.2 Submit Grievance and verify Separate Statutory vs Internal Deadlines
    const ticket = await GrievanceRedressalService.submitTicket({
      participantId: 101,
      category: 'COLLECTIONS_CONDUCT',
      subject: 'Disputed contact outside permitted hours',
      description: 'Collection agency called at 20:30 IST violating fair practices.',
      priority: 'HIGH',
    }, db);

    const now = new Date();
    const ackDiffHours = (ticket.internalAckTargetDueAt.getTime() - now.getTime()) / (3600 * 1000);
    const resDiffDays = (ticket.statutoryResolutionDueAt.getTime() - now.getTime()) / (24 * 3600 * 1000);

    assert(Math.round(ackDiffHours) === 48, 'Internal acknowledgment target set to exactly 48 hours');
    assert(Math.round(resDiffDays) === 30, 'Statutory resolution deadline set to exactly 1 month (30 days) per Paragraph 51');

    // 2.3 Unauthorized closure blocked (Empty resolution summary)
    let emptyResolutionBlocked = false;
    try {
      await GrievanceRedressalService.resolveTicket(ticket.id, '  ', 201, db);
    } catch (err: any) {
      emptyResolutionBlocked = err.message.includes('UNAUTHORIZED_CLOSURE');
    }
    assert(emptyResolutionBlocked, 'Closure without documented resolution summary strictly rejected');

    // 2.4 Resolve ticket properly
    await GrievanceRedressalService.resolveTicket(ticket.id, 'Investigated and confirmed calling outside hours. Agent disciplined and caller logs adjusted.', 201, db);

    // 2.5 Customer Reopening within 14 days
    await GrievanceRedressalService.reopenTicket(ticket.id, 'Complainant still received automated SMS', 101, db);
    const reopenedRes = await db.query('SELECT status FROM grievance_tickets WHERE id = $1', [ticket.id]);
    assert(reopenedRes.rows[0].status === 'REOPENED', 'Grievance ticket successfully transitioned to REOPENED');

    // 2.6 Ombudsman Escalation blocked when ineligible
    const ombResult = await GrievanceRedressalService.escalateToOmbudsman(ticket.id, db);
    assert(ombResult.escalated === false, 'Ombudsman escalation fails safe when entity is not ombudsman eligible');
    assert(ombResult.reason.includes('INAPPLICABLE_OMBUDSMAN_ROUTE'), 'Truthful disclaimer returned for Ombudsman route');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 2 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // 3. Workstream C: DPDP Phased Commencement Matrix (Notification G.S.R. 843(E))
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. DPDP Phased Commencement Matrix ---');
  try {
    const asOfNov2026 = new Date('2026-11-16T00:00:00.000Z');

    // 3.1 Clause (b) Section 6(9) is IN_FORCE as of 13 Nov 2026 (Consent Manager Registration)
    const sec69 = DpdpCommencementEngine.evaluateProvision('Sec_6_9', asOfNov2026);
    assert(sec69.currentStatus === 'IN_FORCE', 'Section 6(9) Consent Manager Registration is IN_FORCE as of 16 Nov 2026');
    assert(sec69.isLegallyEnforceableNow === true, 'Section 6(9) is legally enforceable');

    // 3.1b Clause (c) Section 6(4)-(6) is FUTURE_COMMENCEMENT (Consent Withdrawal)
    const sec646 = DpdpCommencementEngine.evaluateProvision('Sec_6_4_6', asOfNov2026);
    assert(sec646.currentStatus === 'FUTURE_COMMENCEMENT', 'Section 6(4)-(6) Consent Withdrawal is FUTURE_COMMENCEMENT (13 May 2027)');
    assert(sec646.platformImplementationStatus === 'PROACTIVE_ADOPTION', 'Platform implements consent withdrawal as PROACTIVE_ADOPTION');

    // 3.2 Clause (c) Sections 3-5 and 6(1)-(8) are FUTURE_COMMENCEMENT (13 May 2027)
    const sec618 = DpdpCommencementEngine.evaluateProvision('Sec_6_1_8', asOfNov2026);
    assert(sec618.currentStatus === 'FUTURE_COMMENCEMENT', 'Section 6(1)-(8) is FUTURE_COMMENCEMENT (13 May 2027)');
    assert(sec618.platformImplementationStatus === 'PROACTIVE_ADOPTION', 'Platform implements as PROACTIVE_ADOPTION');

    // 3.3 Rights Section 11 is FUTURE_COMMENCEMENT
    const sec11 = DpdpCommencementEngine.evaluateProvision('Sec_11', asOfNov2026);
    assert(sec11.currentStatus === 'FUTURE_COMMENCEMENT', 'Section 11 Data Principal Rights scheduled for 13 May 2027');

    // 3.4 Context resolution for consent withdrawal vs Consent Manager registration vs DSAR
    const withCtx = DpdpCommencementEngine.getLegalContextForFeature('CONSENT_WITHDRAWAL');
    const cmCtx = DpdpCommencementEngine.getLegalContextForFeature('CONSENT_MANAGER_REGISTRATION');
    const dsarCtx = DpdpCommencementEngine.getLegalContextForFeature('DSAR_EXPORT');
    assert(withCtx.dpdpStatus === 'FUTURE_COMMENCEMENT', 'Consent withdrawal has future commencement status under DPDP');
    assert(withCtx.isProactiveAdoption === true, 'Consent withdrawal is internal privacy control / proactive adoption');
    assert(cmCtx.dpdpStatus === 'IN_FORCE', 'Consent Manager registration is IN_FORCE under Section 6(9)');
    assert(dsarCtx.isProactiveAdoption === true, 'DSAR export labeled as proactive transparency ahead of May 2027');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 3 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // 4. Workstream D: PMLA Record Retention & Dual Clocks (PMLA §12 & RBI KYC §58)
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. PMLA Dual-Clock Record Retention ---');
  try {
    // 4.1 Clock 1: Transaction Records (5 Years from Transaction Date)
    const txnDate = new Date('2021-05-10T10:00:00Z');
    const asOf2024 = new Date('2024-05-10T10:00:00Z'); // 3 years in
    const asOf2027 = new Date('2027-05-11T10:00:00Z'); // 6 years in

    const evalActiveTxn = StatutoryRetentionEngine.evaluateTransactionRecordClock(txnDate, asOf2024);
    assert(evalActiveTxn.status === 'RETENTION_ACTIVE', 'Transaction record is RETENTION_ACTIVE at Year 3');
    assert(evalActiveTxn.isEligibleForErasure === false, 'Cannot erase transaction record during active retention');

    const evalExpiredTxn = StatutoryRetentionEngine.evaluateTransactionRecordClock(txnDate, asOf2027);
    assert(evalExpiredTxn.status === 'RETENTION_EXPIRED', 'Transaction record is RETENTION_EXPIRED at Year 6');
    assert(evalExpiredTxn.isEligibleForErasure === true, 'Transaction record is eligible for deletion after 5 years');

    // 4.2 Clock 2: Customer Identity & Relationship Records (5 Years from LATER of Closure or Termination)
    const closedDate = new Date('2022-01-15T00:00:00Z');
    const termDate = new Date('2022-06-20T00:00:00Z'); // Later date!

    const evalRelClock = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
      hasActiveLoansOrInvestments: false,
      accountClosedAt: closedDate,
      relationshipTerminatedAt: termDate,
      asOfDate: new Date('2025-01-01T00:00:00Z'), // ~2.5 yrs in
    });
    assert(evalRelClock.triggerDate === termDate.toISOString(), 'Retention clock correctly triggered from the LATER date');
    assert(evalRelClock.status === 'RETENTION_ACTIVE', 'Identity records active 2.5 years post-termination');

    // 4.3 Invariant: Active Loan Customer Clock has NOT started
    const evalActiveCustomer = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
      hasActiveLoansOrInvestments: true,
    });
    assert(evalActiveCustomer.triggerDate === 'ACTIVE_RELATIONSHIP', 'Retention clock has not started for active customer');
    assert(evalActiveCustomer.isEligibleForErasure === false, 'Erasure strictly blocked while customer has active contracts');

    // 4.4 Legal Hold Override
    const evalHold = StatutoryRetentionEngine.evaluateTransactionRecordClock(txnDate, asOf2027, true, 'FIU-IND Suspicious Query 992');
    assert(evalHold.status === 'LEGAL_HOLD', 'Legal hold status overrides expired retention timer');
    assert(evalHold.isEligibleForErasure === false, 'Record under legal hold cannot be erased');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 4 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // 5. Workstream E & F: Aadhaar & PAN Verification States & Evidence
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Aadhaar & PAN Truthful Verification States ---');
  try {
    // 5.1 Aadhaar Status Taxonomy
    const aadhRes = await AadhaarDigilockerAdapter.verifyDigilockerXml('9012', 'Priya Patel', '1988-11-23');
    assert(aadhRes.verificationStatus === 'SANDBOX_SIMULATED', 'Aadhaar status truthfully reports SANDBOX_SIMULATED');
    assert(aadhRes.issuerValidationStatus === 'SANDBOX_SIMULATED_ISSUER', 'Issuer validation distinguishes sandbox simulation from live UIDAI cert');
    assert(aadhRes.aadhaarMasked === 'XXXX-XXXX-9012', 'Only masked identifier persisted');

    // 5.2 Raw 12-digit Aadhaar Rejection Invariant
    let rawAadhaarBlocked = false;
    try {
      await AadhaarDigilockerAdapter.verifyDigilockerXml('123456789012', 'Priya Patel', '1988-11-23');
    } catch (err: any) {
      rawAadhaarBlocked = err.message.includes('Aadhaar Protection Policy Breach');
    }
    assert(rawAadhaarBlocked, 'Raw 12-digit Aadhaar strictly rejected by code');

    // 5.3 PAN Status Taxonomy & Name Normalization
    const panRes = await PanVerificationAdapter.verifyPan('ABCPE1234F', 'Shri Rahul Kumar Sharma');
    assert(panRes.lifecycleStatus === 'SANDBOX_SIMULATED', 'PAN lifecycle status reports SANDBOX_SIMULATED');
    assert(panRes.entityType === 'INDIVIDUAL', '4th character P correctly decoded as INDIVIDUAL');

    // Transposed name matching
    const simTransposed = PanVerificationAdapter.calculateLevenshteinSimilarity('Patel Priya', 'Priya Patel');
    assert(simTransposed === 100, 'Token sort algorithm scores transposed name (Patel Priya vs Priya Patel) as 100%');

    // Honorific removal
    const norm = PanVerificationAdapter.normalizeIndianName('Dr. Smt. Sunita Rao');
    assert(norm === 'RAO SUNITA', 'Honorifics and titles stripped during normalization');

    // Simulated Provider Timeout
    const panTimeout = await PanVerificationAdapter.verifyPan('ABCPE9999X', 'Timeout Test');
    assert(panTimeout.status === 'PROVIDER_UNAVAILABLE', 'PAN timeout simulated cleanly with PROVIDER_UNAVAILABLE');
    assert(panTimeout.lifecycleStatus === 'PROVIDER_UNAVAILABLE', 'Lifecycle status reports PROVIDER_UNAVAILABLE');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 5 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // 6. Workstream G & H: AML Fail-Safe & Entity-Specific Beneficial Ownership
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. AML Fail-Safe & Beneficial Ownership Rules ---');
  try {
    // 6.1 AML Fail-Safe Invariant: Stale source cannot pass
    const staleResult = await AmlComplianceEngine.screenSanctions(101, 'Rahul Sharma', db, { simulateStaleSource: true });
    assert(staleResult.outcomeStatus === 'SOURCE_STALE', 'Stale sanctions source correctly flags SOURCE_STALE');
    assert(staleResult.outcomeStatus !== 'CLEAR', 'Stale source never falsely outputs CLEAR');

    // 6.2 AML Fail-Safe Invariant: Query failure cannot pass
    const failResult = await AmlComplianceEngine.screenSanctions(101, 'Rahul Sharma', db, { simulateQueryFailure: true });
    assert(failResult.outcomeStatus === 'SCREENING_FAILED', 'Query failure correctly flags SCREENING_FAILED');
    assert(failResult.outcomeStatus !== 'CLEAR', 'Query failure never falsely outputs CLEAR');

    // 6.3 PEP Non-Automatic Rejection
    const pepResult = await AmlComplianceEngine.screenPep(101, 'Honorable Minister Sharma', true, db);
    assert(pepResult.matchStatus === 'POTENTIAL_MATCH', 'PEP match identified');
    assert(pepResult.outcomeStatus === 'REVIEW_REQUIRED', 'PEP match transitions to REVIEW_REQUIRED for EDD (Not rejected)');

    // 6.4 Entity-Specific Beneficial Ownership Rules
    const pvtRule = BusinessKycService.getStatutoryRule('PRIVATE_LIMITED');
    const partRule = BusinessKycService.getStatutoryRule('PARTNERSHIP_FIRM');
    const trustRule = BusinessKycService.getStatutoryRule('TRUST_SOCIETY');

    assert(pvtRule.thresholdBps === 1000, 'Pvt Ltd statutory threshold is > 10% (1000 bps)');
    assert(pvtRule.citation.includes('Rule 9(3)(a)'), 'Pvt Ltd cites Rule 9(3)(a)');
    assert(partRule.thresholdBps === 1000, 'Partnership Firm statutory threshold is > 10% (1000 bps)');
    assert(partRule.citation.includes('Rule 9(3)(b)'), 'Partnership cites Rule 9(3)(b)');
    assert(trustRule.thresholdBps === 1000, 'Trust statutory threshold is >= 10% (1000 bps)');
    assert(trustRule.citation.includes('Rule 9(3)(e)'), 'Trust cites Rule 9(3)(e)');

    // 6.5 Untraceable Ownership Chain Invariant
    // Register test entity
    const ent = await BusinessKycService.registerBusinessEntity({
      borrowerParticipantId: 101,
      legalBusinessName: 'Apex Offshore Holdings Pvt Ltd',
      constitutionType: 'PRIVATE_LIMITED',
      businessPanMasked: 'AABCA1234B',
      dateOfIncorporation: '2019-03-15',
      natureOfBusiness: 'HOLDING_COMPANY',
    }, db);

    const boEval = await BusinessKycService.evaluateBeneficialOwnershipCompleteness(ent.id, db, {
      hasUntraceableOwnershipChain: true,
    });
    assert(boEval.isCompliant === false, 'Entity with untraceable natural persons is marked non-compliant');
    assert(boEval.hasUntraceableOwnershipChain === true, 'Untraceable ownership chain flagged');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 6 Error: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // 7. Workstream I & J: Encryption, Vault Security & Consent Integrity
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Vault Cryptography & Consent Security ---');
  try {
    const masterKey = DocumentVaultService.deriveEncryptionKey('TEST_SECRET_PASSPHRASE_32_BYTES');
    const testPayload = Buffer.from('Confidential KYC Salary Slip Data - November 2026', 'utf8');
    const aad = Buffer.from('PARTICIPANT:101:DOC:SALARY_SLIP');

    // 7.1 Encrypt Payload (AES-256-GCM)
    const envelope = DocumentVaultService.encryptPayload(testPayload, masterKey, aad);
    assert(envelope.ciphertext.length > 0, 'Ciphertext generated');
    assert(envelope.iv.length === 12, 'IV is exactly 12 bytes (96 bits)');
    assert(envelope.authTag.length === 16, 'Auth tag is exactly 16 bytes (128 bits)');

    // 7.2 Decrypt Payload successfully
    const decrypted = DocumentVaultService.decryptPayload(envelope, masterKey, aad);
    assert(decrypted.toString('utf8') === testPayload.toString('utf8'), 'Decrypted plaintext matches original byte-for-byte');

    // 7.3 Tamper Detection: Mutate 1 bit in ciphertext (Must fail!)
    let cipherTamperDetected = false;
    try {
      const tamperedCipher = Buffer.from(envelope.ciphertext);
      tamperedCipher[0] ^= 1; // Flip 1 bit!
      DocumentVaultService.decryptPayload({ ...envelope, ciphertext: tamperedCipher }, masterKey, aad);
    } catch (err: any) {
      cipherTamperDetected = true;
    }
    assert(cipherTamperDetected, 'Tampering with 1 byte of ciphertext causes immediate authentication failure');

    // 7.4 Tamper Detection: Mutate Auth Tag (Must fail!)
    let authTagTamperDetected = false;
    try {
      const tamperedTag = Buffer.from(envelope.authTag);
      tamperedTag[0] ^= 1; // Flip 1 bit in auth tag
      DocumentVaultService.decryptPayload({ ...envelope, authTag: tamperedTag }, masterKey, aad);
    } catch (err: any) {
      authTagTamperDetected = true;
    }
    assert(authTagTamperDetected, 'Tampering with auth tag causes immediate authentication failure');

    // 7.5 Wrong Key Decryption (Must fail!)
    let wrongKeyBlocked = false;
    try {
      const wrongKey = crypto.randomBytes(32);
      DocumentVaultService.decryptPayload(envelope, wrongKey, aad);
    } catch (err: any) {
      wrongKeyBlocked = true;
    }
    assert(wrongKeyBlocked, 'Decryption with incorrect 32-byte key fails cleanly');

    // 7.6 Tokenized URL Expiry & Cross-User Security
    const tokenData = DocumentVaultService.generateSecureAccessToken('doc-uuid-99', 101, 15);
    const validToken = DocumentVaultService.verifySecureAccessToken('doc-uuid-99', 101, tokenData.token);
    assert(validToken.isValid === true, 'Fresh signed token for user 101 is valid');

    // Cross-user token forgery check (User 202 tries to use User 101's token)
    const crossUserToken = DocumentVaultService.verifySecureAccessToken('doc-uuid-99', 202, tokenData.token);
    assert(crossUserToken.isValid === false, 'Token signed for user 101 strictly rejected when presented by user 202');
    assert(Boolean(crossUserToken.reason?.includes('UNAUTHORIZED_TOKEN')), 'Cross-user forgery reason returned');

    // Expired token check
    const expiredTokenCheck = DocumentVaultService.verifySecureAccessToken('doc-uuid-99', 101, tokenData.token, Date.now() + 16 * 60 * 1000);
    assert(expiredTokenCheck.isValid === false, 'Token presented after 15 minutes rejected as expired');

    // 7.7 Consent Integrity: Reject Preselected Consents
    let preselectedConsentBlocked = false;
    try {
      await ConsentManagementService.grantConsent({
        participantId: 101,
        purposeCode: 'TERMS_OF_SERVICE',
        consentText: 'Test preselection',
        isAffirmativeOptIn: false, // Preselected!
      }, db);
    } catch (err: any) {
      preselectedConsentBlocked = err.message.includes('AFFIRMATIVE_ACTION_REQUIRED');
    }
    assert(preselectedConsentBlocked, 'Pre-selected consent without affirmative action strictly rejected');

    // User authentication mismatch check
    let consentUserMismatchBlocked = false;
    try {
      await ConsentManagementService.grantConsent({
        participantId: 101,
        authenticatedUserId: 999, // Mismatched user!
        purposeCode: 'TERMS_OF_SERVICE',
        consentText: 'Test spoofing',
        isAffirmativeOptIn: true,
      }, db);
    } catch (err: any) {
      consentUserMismatchBlocked = err.message.includes('AUTHENTICATION_MISMATCH');
    }
    assert(consentUserMismatchBlocked, 'Unauthenticated / spoofed user consent strictly blocked');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 7 Error: ${err.message}`);
  }

  console.log('\n=============================================================================');
  console.log(`PHASE 7.1 REMEDIATION SUITE RESULTS: ${passed} Passed, ${failed} Failed`);
  console.log('=============================================================================');

  return { passed, failed, errors };
}
