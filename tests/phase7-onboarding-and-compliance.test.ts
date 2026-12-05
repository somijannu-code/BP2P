// =============================================================================
// PHASE 7 AUTOMATED TEST SUITE: CUSTOMER ONBOARDING, KYC/AML, IDENTITY,
// CONSENT MANAGEMENT, PRIVACY & MAKER-CHECKER REGULATORY COMPLIANCE
// =============================================================================

import { PostgresConnectionManager } from '../src/db/client';
import { OnboardingLifecycleManager } from '../src/lib/onboarding/lifecycle';
import { PanVerificationAdapter } from '../src/lib/kyc/adapters/pan-adapter';
import { BankAccountVerificationAdapter } from '../src/lib/kyc/adapters/bank-adapter';
import { AadhaarDigilockerAdapter } from '../src/lib/kyc/adapters/aadhaar-adapter';
import { CkycrAdapter } from '../src/lib/kyc/adapters/ckycr-adapter';
import { BusinessKycService } from '../src/lib/kyc/business';
import { AmlComplianceEngine } from '../src/lib/compliance/screening';
import { ConsentManagementService } from '../src/lib/consent/manager';
import { MakerCheckerEngine } from '../src/lib/compliance/maker-checker';
import { GrievanceRedressalService } from '../src/lib/compliance/grievance';
import { DocumentVaultService } from '../src/lib/security/document-vault';
import { PrivacyGovernanceService } from '../src/lib/security/privacy-governance';
import { RegulatoryExecutionGate } from '../src/lib/safety/regulatory-gate';
import { BorrowerOnboardingService } from '../src/lib/onboarding/borrower';
import { LenderOnboardingService } from '../src/lib/onboarding/lender';

export async function runPhase7Tests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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
  console.log('RUNNING PHASE 7 CUSTOMER ONBOARDING, KYC/AML & COMPLIANCE TEST SUITE');
  console.log('=============================================================================');

  // ---------------------------------------------------------------------------
  // Suite 1: Customer Onboarding Lifecycle & State Machine
  // ---------------------------------------------------------------------------
  console.log('\n--- 1. Onboarding Lifecycle & State Machine ---');
  try {
    // Seed participant
    const pRes = await db.query(`
      INSERT INTO participants (participant_type, mobile_number, email, status)
      VALUES ('BORROWER', '9876500001', 'borrower.lifecycle@test.com', 'PENDING_VERIFICATION')
      RETURNING id;
    `);
    const participantId = Number(pRes.rows[0].id);

    // 1.1 Initiate Application
    const app = await OnboardingLifecycleManager.initiateApplication(
      participantId,
      'BORROWER_INDIVIDUAL',
      { step: 1, preliminaryIncome: 500000 },
      db
    );
    assert(app.status === 'REGISTRATION_STARTED', 'Initial status is REGISTRATION_STARTED');
    assert(app.isResumable === true, 'Application is marked resumable');

    // 1.2 Save Draft
    const saved = await OnboardingLifecycleManager.saveDraft(
      app.id,
      'PERSONAL_PROFILE',
      { city: 'Bengaluru', occupation: 'ENGINEER' },
      db
    );
    assert(saved.currentStage === 'PERSONAL_PROFILE', 'Current stage updated to PERSONAL_PROFILE');
    assert(saved.draftPayload.city === 'Bengaluru', 'Draft payload preserved in JSONB');

    // 1.3 State Transition Validation
    const transitioned = await OnboardingLifecycleManager.transitionStatus(
      app.id,
      'CONTACT_VERIFICATION_PENDING',
      undefined,
      undefined,
      db
    );
    assert(transitioned.status === 'CONTACT_VERIFICATION_PENDING', 'Transitioned to CONTACT_VERIFICATION_PENDING');

    // 1.4 Invalid State Transition Barrier
    let invalidTransitionBlocked = false;
    try {
      // Cannot jump from CONTACT_VERIFICATION_PENDING directly to KYC_VERIFIED
      await OnboardingLifecycleManager.transitionStatus(app.id, 'KYC_VERIFIED', undefined, undefined, db);
    } catch (err: any) {
      invalidTransitionBlocked = err.message.includes('Invalid Onboarding Transition');
    }
    assert(invalidTransitionBlocked, 'Invalid state jump directly to KYC_VERIFIED strictly blocked');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 1 failed: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Suite 2: Identity & KYC Verification Adapters (PAN, Bank, Aadhaar, CKYCR)
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. KYC Verification Adapters & Aadhaar Protection ---');
  try {
    // 2.1 Valid PAN Verification
    const panOk = await PanVerificationAdapter.verifyPan('ABCPE1234F', 'RAHUL SHARMA');
    assert(panOk.status === 'SUCCESS', 'Valid PAN verified successfully');
    assert(panOk.entityType === 'INDIVIDUAL', '4th character P correctly decoded as INDIVIDUAL');
    assert(panOk.panMasked === 'ABCPE****F', 'PAN masked correctly');

    // 2.2 Invalid PAN Format
    const panInvalid = await PanVerificationAdapter.verifyPan('INVALID123', 'RAHUL SHARMA');
    assert(panInvalid.status === 'INVALID_IDENTIFIER', 'Malformed PAN rejected with INVALID_IDENTIFIER');

    // 2.3 Bank Account Penny-Drop Verification
    const bankOk = await BankAccountVerificationAdapter.verifyAccount('10987654321', 'ICIC0000011', 'RAHUL SHARMA');
    assert(bankOk.status === 'SUCCESS', 'Valid bank account and IFSC verified via simulated penny-drop');
    assert(bankOk.pennyDropUtr.startsWith('CMS'), 'Penny-drop UTR issued');
    assert(bankOk.accountNumberMasked.endsWith('4321'), 'Account number securely masked');

    // 2.4 Bank Account Invalid IFSC
    const bankBadIfsc = await BankAccountVerificationAdapter.verifyAccount('10987654321', 'INVALIDIFSC', 'RAHUL SHARMA');
    assert(bankBadIfsc.status === 'INVALID_IFSC', 'Malformed IFSC rejected with INVALID_IFSC');

    // 2.5 Strict Aadhaar Protection Invariant (UIDAI Sec 29)
    let rawAadhaarBlocked = false;
    try {
      // Attempting to pass a raw 12-digit Aadhaar number throws immediately
      await AadhaarDigilockerAdapter.verifyDigilockerXml('123456789012', 'RAHUL SHARMA', '1992-04-18');
    } catch (err: any) {
      rawAadhaarBlocked = err.message.includes('Aadhaar Protection Policy Breach');
    }
    assert(rawAadhaarBlocked, 'Raw 12-digit Aadhaar input strictly rejected by code');

    // 2.6 Masked Aadhaar Offline XML Verification
    const aadhaarOk = await AadhaarDigilockerAdapter.verifyDigilockerXml('9012', 'RAHUL SHARMA', '1992-04-18');
    assert(aadhaarOk.aadhaarMasked === 'XXXX-XXXX-9012', 'Aadhaar stored strictly in masked format');
    assert(aadhaarOk.xmlHashSha256.length === 64, 'Digilocker XML SHA-256 hash generated');

    // 2.7 CKYCR Registry Search
    const ckycRes = await CkycrAdapter.searchCkyc('ABCDE****F', 'RAHUL SHARMA');
    assert(ckycRes.status === 'FOUND', 'CKYC record search emulated successfully');
    assert(Boolean(ckycRes.ckycRecord?.ckycNumber.startsWith('90')), '14-digit CKYC number retrieved');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 2 failed: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Suite 3: Business KYC & Beneficial Ownership (PMLA Rule 9)
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Business KYC & Beneficial Ownership ---');
  try {
    const bizPart = await db.query(`
      INSERT INTO participants (participant_type, mobile_number, email, status)
      VALUES ('BORROWER', '9876500002', 'biz.borrower@test.com', 'PENDING_VERIFICATION')
      RETURNING id;
    `);
    const bizPartId = Number(bizPart.rows[0].id);

    // 3.1 Register Business Entity
    const entity = await BusinessKycService.registerBusinessEntity({
      borrowerParticipantId: bizPartId,
      legalBusinessName: 'Apex Technologies Pvt Ltd',
      constitutionType: 'PRIVATE_LIMITED',
      cinOrLlpin: 'U72200MH2020PTC123456',
      gstin: '27ABCDE1234F1Z5',
      businessPanMasked: 'ABCDE****C',
      dateOfIncorporation: '2020-03-15',
      natureOfBusiness: 'IT & Software Development Services',
    }, db);
    assert(entity.legalBusinessName === 'Apex Technologies Pvt Ltd', 'Business entity registered');

    // 3.2 Statutory Threshold Check
    const threshold = BusinessKycService.getStatutoryThresholdBps('PRIVATE_LIMITED');
    assert(threshold === 1000, 'PMLA Rule 9(3) threshold for Pvt Ltd is exactly 10.00% (1000 bps)');

    // 3.3 Add Beneficial Owner (60% Owner)
    await BusinessKycService.addBeneficialOwner({
      businessEntityId: entity.id,
      fullLegalName: 'Vikramaditya Singhania',
      panMasked: 'ABCDE****P',
      aadhaarMasked: 'XXXX-XXXX-4567',
      ownershipPercentageBps: 6000, // 60.00%
      votingRightsPercentageBps: 6000,
      isControllingPerson: true,
      isPep: false,
      kycVerificationStatus: 'VERIFIED',
    }, db);

    // 3.4 Add Second Beneficial Owner (40% Owner)
    await BusinessKycService.addBeneficialOwner({
      businessEntityId: entity.id,
      fullLegalName: 'Devika Singhania',
      panMasked: 'ABCDE****D',
      aadhaarMasked: 'XXXX-XXXX-8910',
      ownershipPercentageBps: 4000, // 40.00%
      votingRightsPercentageBps: 4000,
      isControllingPerson: false,
      isPep: false,
      kycVerificationStatus: 'VERIFIED',
    }, db);

    // 3.5 Evaluate Completeness
    const evalRes = await BusinessKycService.evaluateBeneficialOwnershipCompleteness(entity.id, db);
    assert(evalRes.isCompliant === true, 'Beneficial ownership is 100% compliant');
    assert(evalRes.totalOwnershipBps === 10000, 'Total ownership sums to exactly 100.00%');
    assert(evalRes.unverifiedCount === 0, 'Zero unverified beneficial owners');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 3 failed: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Suite 4: AML Screening & Customer Risk Assessment
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. AML Screening (Sanctions & PEP) & Risk Assessment ---');
  try {
    const partRes = await db.query(`
      INSERT INTO participants (participant_type, mobile_number, email, status)
      VALUES ('BORROWER', '9876500003', 'aml.test@test.com', 'PENDING_VERIFICATION')
      RETURNING id;
    `);
    const partId = Number(partRes.rows[0].id);

    // 4.1 Clean Sanctions Screening
    const cleanScreen = await AmlComplianceEngine.screenSanctions(partId, 'SANJAY VERMA', db);
    assert(cleanScreen.matchStatus === 'NO_MATCH', 'Clean customer returns NO_MATCH against sanctions');

    // 4.2 Simulated Sanctions Watchlist Alert
    const flaggedScreen = await AmlComplianceEngine.screenSanctions(partId, 'SANCTION_TEST ALIAS', db);
    assert(flaggedScreen.matchStatus === 'CONFIRMED_MATCH', 'Sanctions test alias flags CONFIRMED_MATCH');
    assert(flaggedScreen.confidenceScore >= 90, 'Confidence score >= 90%');

    // 4.3 PEP Screening & Non-Automatic Rejection Principle
    const pepScreen = await AmlComplianceEngine.screenPep(partId, 'MINISTER TEST PERSON', true, db);
    assert(pepScreen.matchStatus === 'POTENTIAL_MATCH', 'PEP match identified and flagged');

    // 4.4 Customer Risk Assessment (Low Risk Customer)
    const lowRisk = AmlComplianceEngine.assessCustomerRisk({
      participantId: partId,
      customerType: 'INDIVIDUAL_BORROWER',
      occupationType: 'SALARIED',
      annualIncomePaise: 80000000n,
      sourceOfFunds: 'SALARY',
      isPoliticallyExposed: false,
      sanctionsMatchStatus: 'NO_MATCH',
    });
    assert(lowRisk.riskCategory === 'LOW', 'Salaried non-PEP borrower assessed as LOW risk');
    assert(lowRisk.eddRequired === false, 'EDD not required for low risk customer');

    // 4.5 Customer Risk Assessment (High Risk Customer)
    const highRisk = AmlComplianceEngine.assessCustomerRisk({
      participantId: partId,
      customerType: 'INDIVIDUAL_BORROWER',
      occupationType: 'POLITICIAN',
      annualIncomePaise: 500000000n,
      sourceOfFunds: 'BUSINESS_PROFITS',
      isPoliticallyExposed: true,
      sanctionsMatchStatus: 'NO_MATCH',
    });
    assert(highRisk.riskCategory === 'HIGH', 'Politician PEP borrower assessed as HIGH risk');
    assert(highRisk.eddRequired === true, 'Enhanced Due Diligence (EDD) mandated for high risk profile');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 4 failed: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Suite 5: Purpose-Specific Consent Management (DPDP Act 2023)
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Purpose-Specific Consent Management ---');
  try {
    const partRes = await db.query(`
      INSERT INTO participants (participant_type, mobile_number, email, status)
      VALUES ('BORROWER', '9876500004', 'consent.test@test.com', 'PENDING_VERIFICATION')
      RETURNING id;
    `);
    const partId = Number(partRes.rows[0].id);

    // 5.1 Grant Purpose-Specific Consent
    const consent = await ConsentManagementService.grantConsent({
      participantId: partId,
      purposeCode: 'TERMS_OF_SERVICE',
      consentText: 'I accept platform terms of service.',
    }, db);
    assert(consent.status === 'GRANTED', 'Affirmative consent captured');
    assert(consent.consentTextSha256.length === 64, 'SHA-256 consent text digest recorded');

    // 5.2 Mandatory Consent Missing Blocker
    let missingConsentBlocked = false;
    try {
      await ConsentManagementService.assertMandatoryConsentsPresent(partId, 'BORROWER', db);
    } catch (err: any) {
      missingConsentBlocked = err.message.includes('Mandatory Consent Incomplete');
    }
    assert(missingConsentBlocked, 'Incomplete mandatory consent strictly blocks onboarding progression');

    // 5.3 Grant Optional Marketing Consent
    await ConsentManagementService.grantConsent({
      participantId: partId,
      purposeCode: 'MARKETING_OPT_IN',
      consentText: 'I opt into promotional emails.',
    }, db);

    // 5.4 Withdrawal of Optional Consent Permitted
    const withdrawOk = await ConsentManagementService.withdrawConsent(partId, 'MARKETING_OPT_IN', db);
    assert(withdrawOk.success === true, 'Withdrawal of optional marketing consent succeeded');

    // 5.5 Withdrawal of Mandatory Consent Blocked
    let mandatoryWithdrawBlocked = false;
    try {
      await ConsentManagementService.withdrawConsent(partId, 'TERMS_OF_SERVICE', db);
    } catch (err: any) {
      mandatoryWithdrawBlocked =
        err.message.includes('Contractual Necessity') ||
        err.message.includes('Statutory Retention Block') ||
        err.message.includes('Mandatory Purpose Block');
    }
    assert(mandatoryWithdrawBlocked, 'Unilateral withdrawal of mandatory terms during active relationship blocked');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 5 failed: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Suite 6: Maker-Checker Dual-Control Enforcement
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Maker-Checker & Segregation of Duties ---');
  try {
    const partRes = await db.query(`
      INSERT INTO participants (participant_type, mobile_number, email, status)
      VALUES ('BORROWER', '9876500005', 'maker.checker@test.com', 'PENDING_VERIFICATION')
      RETURNING id;
    `);
    const partId = Number(partRes.rows[0].id);

    // Create compliance case
    const caseRes = await db.query(`
      INSERT INTO compliance_cases (participant_id, case_type, priority, status)
      VALUES ($1, 'KYC_REVIEW', 'HIGH', 'OPEN')
      RETURNING id;
    `, [partId]);
    const caseId = caseRes.rows[0].id;

    // 6.1 Assign to Maker 101
    await MakerCheckerEngine.assignCase(caseId, 101, db);

    // 6.2 Maker 101 submits recommendation
    await MakerCheckerEngine.submitMakerRecommendation(caseId, 101, 'APPROVE', 'KYC documents fully corroborated', db);

    // 6.3 Self-Approval Invariant: Maker 101 attempts to approve their own decision -> MUST FAIL!
    let selfApprovalBlocked = false;
    try {
      await MakerCheckerEngine.executeCheckerDecision(caseId, 101, 'APPROVED', 'Self approving decision', db);
    } catch (err: any) {
      selfApprovalBlocked = err.message.includes('Segregation of Duties Violation');
    }
    assert(selfApprovalBlocked, 'Maker-Checker Self-Approval strictly blocked (Maker != Checker enforced)');

    // 6.4 Independent Checker 202 executes final approval
    const checkerOk = await MakerCheckerEngine.executeCheckerDecision(caseId, 202, 'APPROVED', 'Independent review confirmed', db);
    assert(checkerOk.success === true, 'Independent Checker 202 approved decision');
    assert(checkerOk.newStatus === 'CHECKER_APPROVED', 'Case status transitioned to CHECKER_APPROVED');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 6 failed: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Suite 7: Customer Grievance Redressal (RBI §13)
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Grievance Redressal & Ombudsman Timelines ---');
  try {
    const partRes = await db.query(`
      INSERT INTO participants (participant_type, mobile_number, email, status)
      VALUES ('BORROWER', '9876500006', 'grievance.test@test.com', 'ACTIVE')
      RETURNING id;
    `);
    const partId = Number(partRes.rows[0].id);

    // 7.1 Submit Grievance Ticket
    const ticket = await GrievanceRedressalService.submitTicket({
      participantId: partId,
      category: 'KYC_VERIFICATION',
      subject: 'Delay in address verification document processing',
      description: 'Submitted electricity bill 3 days ago, awaiting confirmation.',
    }, db);
    assert(ticket.ticketNumber.startsWith('GRV-'), 'Ticket generated with unique GRV prefix');
    assert(ticket.status === 'SUBMITTED', 'Ticket status is SUBMITTED');

    // 7.2 Acknowledge and Assign to GRO
    await GrievanceRedressalService.acknowledgeAndAssign(ticket.id, 501, db);

    // 7.3 Resolve Ticket
    await GrievanceRedressalService.resolveTicket(ticket.id, 'OVD verified and updated on file.', 501, db);
    const updatedTicket = await db.query('SELECT status, resolution_summary FROM grievance_tickets WHERE id = $1', [ticket.id]);
    assert(updatedTicket.rows[0].status === 'RESOLVED', 'Ticket transitioned to RESOLVED');
    assert(updatedTicket.rows[0].resolution_summary.includes('OVD verified'), 'Resolution audit trail recorded');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 7 failed: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Suite 8: Privacy & Document Security (DPDP Act 2023 & PMLA Sec 12)
  // ---------------------------------------------------------------------------
  console.log('\n--- 8. Privacy, Data Retention & Document Vault ---');
  try {
    const partRes = await db.query(`
      INSERT INTO participants (participant_type, mobile_number, email, status)
      VALUES ('BORROWER', '9876500007', 'privacy.test@test.com', 'ACTIVE')
      RETURNING id;
    `);
    const partId = Number(partRes.rows[0].id);

    // 8.1 Document Upload with Validation
    const testPdf = Buffer.from('%PDF-1.4 simulated document buffer content for KYC verification');
    const doc = await DocumentVaultService.uploadDocument({
      participantId: partId,
      documentType: 'PAN_CARD',
      fileName: 'pan_card_copy.pdf',
      mimeType: 'application/pdf',
      fileBuffer: testPdf,
    }, db);
    assert(doc.verificationStatus === 'PENDING', 'Document uploaded into secure vault');
    assert(doc.fileHashSha256.length === 64, 'SHA-256 document digest computed');

    // 8.2 Unsupported MIME Type Rejection
    let badMimeBlocked = false;
    try {
      await DocumentVaultService.uploadDocument({
        participantId: partId,
        documentType: 'PAN_CARD',
        fileName: 'malicious.exe',
        mimeType: 'application/x-msdownload',
        fileBuffer: Buffer.from('executable binary bytes'),
      }, db);
    } catch (err: any) {
      badMimeBlocked = err.message.includes('Unsupported MIME type');
    }
    assert(badMimeBlocked, 'Unsupported executable MIME type rejected');

    // 8.3 Data Subject Access Request (DSAR) Export
    const exportData = await PrivacyGovernanceService.exportCustomerData(partId, db);
    assert(exportData.participantId === partId, 'DSAR export generated for participant');
    assert(Array.isArray(exportData.documentsMetadata), 'Documents metadata included in export');

    // 8.4 Right to Erasure Evaluation (Permitted when no active contracts)
    const erasureClean = await PrivacyGovernanceService.evaluateErasureRequest(partId, db);
    assert(erasureClean.isPermitted === true, 'Data erasure permitted for customer with zero loans');

    // 8.5 Right to Erasure Blocker (Active Loan Contract)
    // Seed dummy loan application and loan for participant
    const prodRes = await db.query("SELECT id FROM loan_products LIMIT 1;");
    const prodId = prodRes.rows[0]?.id || 'PRIME_PERSONAL_V1';

    // Seed borrower profile
    await db.query(`
      INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status)
      VALUES ($1, 'SALARIED', 5000000, 'OWNED')
      ON CONFLICT (participant_id) DO NOTHING;
    `, [partId]);

    const appRes = await db.query(`
      INSERT INTO loan_applications (borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
      VALUES ($1, $2, 5000000, 12, 'DEBT_CONSOLIDATION', 'APPROVED')
      RETURNING id;
    `, [partId, prodId]);

    await db.query(`
      INSERT INTO loans (application_id, borrower_id, principal_amount_paise, tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status)
      VALUES ($1, $2, 5000000, 12, 1400, 1550, 449000, 'ACTIVE');
    `, [appRes.rows[0].id, partId]);

    const erasureBlocked = await PrivacyGovernanceService.evaluateErasureRequest(partId, db);
    assert(erasureBlocked.isPermitted === false, 'Erasure strictly blocked when customer has active loan contract');
    assert(erasureBlocked.statutoryRetentionObligation === true, 'Statutory retention obligation flagged');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 8 failed: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Suite 9: End-to-End Complete Borrower & Lender Onboarding Workflows
  // ---------------------------------------------------------------------------
  console.log('\n--- 9. Complete End-to-End Onboarding Workflows ---');
  try {
    // 9.1 End-to-End Borrower Onboarding
    const bPart = await db.query(`
      INSERT INTO participants (participant_type, mobile_number, email, status)
      VALUES ('BORROWER', '9876500008', 'e2e.borrower@test.com', 'PENDING_VERIFICATION')
      RETURNING id;
    `);
    const bPartId = Number(bPart.rows[0].id);

    const bResult = await BorrowerOnboardingService.completeBorrowerOnboarding({
      participantId: bPartId,
      firstName: 'Ananya',
      lastName: 'Deshmukh',
      dateOfBirth: '1995-08-12',
      gender: 'FEMALE',
      occupationType: 'SALARIED',
      sourceOfFunds: 'SALARY',
      annualIncomePaise: 90000000n, // ₹9L
      pan: 'ABCPE9876F', // Phase 58: individual PAN (4th char 'P'); identity fetched from verified sources
      aadhaarConsent: true,
      livePhotoCaptureRef: 'SBX-SELFIE-E2E-BORROWER',
      bankAccountNumber: '98765432101',
      bankIfsc: 'HDFC0000060',
      addressLine1: 'Flat 302, Palm Beach Towers',
      city: 'Navi Mumbai',
      state: 'Maharashtra',
      pincode: '400705',
      isPoliticallyExposed: false,
    }, db);
    assert(bResult.status === 'KYC_VERIFIED', 'End-to-End Borrower Onboarding reached KYC_VERIFIED');
    assert(bResult.panVerification.status === 'SUCCESS', 'Borrower PAN verified');
    assert(bResult.bankVerification.status === 'SUCCESS', 'Borrower Bank penny-drop matched');

    // 9.2 End-to-End Lender Onboarding
    const lPart = await db.query(`
      INSERT INTO participants (participant_type, mobile_number, email, status)
      VALUES ('INDIVIDUAL_LENDER', '9876500009', 'e2e.lender@test.com', 'PENDING_VERIFICATION')
      RETURNING id;
    `);
    const lPartId = Number(lPart.rows[0].id);

    const lResult = await LenderOnboardingService.completeLenderOnboarding({
      participantId: lPartId,
      firstName: 'Rohan',
      lastName: 'Mehta',
      dateOfBirth: '1984-06-25',
      occupationType: 'BUSINESS',
      sourceOfFunds: 'BUSINESS_PROFITS',
      pan: 'ABCPE4321F', // Phase 58: individual PAN (4th char 'P'); identity fetched from verified sources
      aadhaarConsent: true,
      livePhotoCaptureRef: 'SBX-SELFIE-E2E-LENDER',
      bankAccountNumber: '12345678909',
      bankIfsc: 'ICIC0000011',
      plannedP2pExposurePaise: 80000000n, // ₹8 Lakhs (< ₹10L, no CA cert required)
      declaredOutsideP2pExposurePaise: 0n,
      hasCaNetWorthCert: false,
      nomineeName: 'Sneha Mehta',
      nomineeRelationship: 'Spouse',
      nomineeContact: '9876543210',
    }, db);
    assert(lResult.status === 'KYC_VERIFIED', 'End-to-End Lender Onboarding reached KYC_VERIFIED');
    assert(lResult.statutoryCompliance.isWithinStatutoryCap === true, 'Lender investment within ₹50L statutory cap');

    // 9.3 Lender Aggregate Exposure Cap Breach Rejection (> ₹50L)
    let lenderCapBreachBlocked = false;
    try {
      await LenderOnboardingService.completeLenderOnboarding({
        participantId: lPartId,
        firstName: 'Rohan',
        lastName: 'Mehta',
        dateOfBirth: '1984-06-25',
        occupationType: 'BUSINESS',
        sourceOfFunds: 'BUSINESS_PROFITS',
        pan: 'ABCDE4321F',
        bankAccountNumber: '12345678909',
        bankIfsc: 'ICIC0000011',
        plannedP2pExposurePaise: 400000000n, // ₹40 Lakhs
        declaredOutsideP2pExposurePaise: 200000000n, // ₹20 Lakhs (Total ₹60L > ₹50L Cap)
      }, db);
    } catch (err: any) {
      lenderCapBreachBlocked = err.message.includes('Statutory Exposure Limit Breach');
    }
    assert(lenderCapBreachBlocked, 'Lender aggregate exposure breach > ₹50L strictly rejected');

    // 9.4 Lender Missing CA Certificate Rejection (> ₹10L)
    let missingCaCertBlocked = false;
    try {
      await LenderOnboardingService.completeLenderOnboarding({
        participantId: lPartId,
        firstName: 'Rohan',
        lastName: 'Mehta',
        dateOfBirth: '1984-06-25',
        occupationType: 'BUSINESS',
        sourceOfFunds: 'BUSINESS_PROFITS',
        pan: 'ABCDE4321F',
        bankAccountNumber: '12345678909',
        bankIfsc: 'ICIC0000011',
        plannedP2pExposurePaise: 150000000n, // ₹15 Lakhs (> ₹10L Threshold)
        declaredOutsideP2pExposurePaise: 0n,
        hasCaNetWorthCert: false, // Missing!
      }, db);
    } catch (err: any) {
      missingCaCertBlocked = err.message.includes('CA Net-Worth Certificate Mandatory');
    }
    assert(missingCaCertBlocked, 'Lender exposure > ₹10L without CA Net-Worth Certificate strictly rejected');

    // 9.5 Regulatory Safety Gate Verification (Fail-Closed)
    let livePanBlocked = false;
    try {
      RegulatoryExecutionGate.assertOperationAllowed('PAN_VERIFICATION');
    } catch (err: any) {
      livePanBlocked = err.message.includes('regulatory execution gate is locked');
    }
    assert(livePanBlocked, 'Live regulatory PAN verification fails closed in sandbox mode');
  } catch (err: any) {
    failed++;
    errors.push(`Suite 9 failed: ${err.message}`);
  }

  return { passed, failed, errors };
}
