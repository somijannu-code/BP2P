// =============================================================================
// Automated Digital Loan Agreement & eSign Test Suite
// Verifies: Loan agreement generation, SHA-256 document hashing, template versioning,
//           signing requests, HMAC webhook signatures, replay prevention & safety gates.
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { LoanAgreementService } from '../../src/lib/esign/agreement';
import { SandboxESignProvider } from '../../src/lib/esign/sandbox-provider';
import { FinancialExecutionGate, FinancialSecurityException } from '../../src/lib/safety/execution-gate';
import crypto from 'crypto';

export async function runESignTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Digital Agreement & eSign Tests ---');

  const client = await PostgresConnectionManager.getClient();
  const provider = new SandboxESignProvider();

  try {
    // 1. Fetch an existing loan from the database or seed one for testing
    let loanRes = await client.query(`SELECT id FROM loans LIMIT 1;`);
    let loanId: bigint;
    if (loanRes.rows.length === 0) {
      // Seed a loan application and loan for testing
      const pRes = await client.query(
        `INSERT INTO participants (id, email, mobile_number, participant_type, status, pan_hash, kyc_status)
         VALUES (99901, 'borrower_esign@test.in', '9811009901', 'BORROWER', 'ACTIVE', 'pan_hash_esign', 'VERIFIED')
         ON CONFLICT (id) DO NOTHING RETURNING id;`
      );
      await client.query(
        `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, credit_score, risk_tier)
         VALUES (99901, 'SALARIED', 7500000, 750, 'A')
         ON CONFLICT (participant_id) DO NOTHING;`
      );
      const appRes = await client.query(
        `INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, application_status)
         VALUES (99901, 99901, 'PERSONAL_LOAN', 5000000, 12, 'Home Improvement', 'APPROVED')
         ON CONFLICT (id) DO NOTHING RETURNING id;`
      );
      const lRes = await client.query(
        `INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, interest_rate_bps, apr_bps, tenure_months, monthly_emi_paise, status)
         VALUES (99901, 99901, 99901, 5000000, 1400, 1650, 12, 449000, 'SANCTIONED')
         ON CONFLICT (id) DO UPDATE SET status = 'SANCTIONED' RETURNING id;`
      );
      loanId = BigInt(lRes.rows[0].id);
    } else {
      loanId = BigInt(loanRes.rows[0].id);
    }

    // 2. Generate Digital Loan Agreement
    const agreement = await LoanAgreementService.generateLoanAgreement(loanId, client);
    assert(!!agreement.agreementUuid, 'Agreement generated with unique agreementUuid');
    assert(agreement.status === 'GENERATED', 'Initial agreement status is GENERATED');
    assert(agreement.templateId === LoanAgreementService.DEFAULT_TEMPLATE_ID, 'Standard template ID applied');
    assert(agreement.documentVersion === 1, 'Initial document version is 1');
    assert(agreement.documentHash.length === 64, 'SHA-256 document hash computed (64-char hex)');
    assert(agreement.contractData.contractText.includes('PEER-TO-PEER MASTER LOAN AGREEMENT'), 'Legally structured contract text compiled');

    // 3. Create Signing Session Request
    const signingRequest = {
      agreementUuid: agreement.agreementUuid,
      signerType: 'BORROWER' as const,
      signerName: 'Test Borrower',
      signerEmail: 'borrower_esign@test.in',
      signerMobile: '9811009901',
      signerAadhaarLast4: '9012',
    };

    const signingResult = await provider.createSigningRequest(signingRequest, client);
    assert(signingResult.signingStatus === 'SENT_FOR_SIGNATURE', 'Agreement status updated to SENT_FOR_SIGNATURE');
    assert(!!signingResult.signingUrl, 'Signing URL generated for sandbox signer');
    assert(!!signingResult.providerReference, 'Provider transaction reference generated');

    // 4. Execution Gate Fail-Closed Safety Check
    const origEnv = process.env.FINANCIAL_ENVIRONMENT;
    const origGate = process.env.LIVE_ESIGN_ENABLED;
    try {
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      process.env.LIVE_ESIGN_ENABLED = 'false';

      let blocked = false;
      try {
        FinancialExecutionGate.assertOperationAllowed('ESIGN');
      } catch (err: any) {
        if (err instanceof FinancialSecurityException) {
          blocked = true;
        }
      }
      assert(blocked, 'Execution gate blocks ESIGN when LIVE_ESIGN_ENABLED=false in production');
    } finally {
      if (origEnv === undefined) delete process.env.FINANCIAL_ENVIRONMENT;
      else process.env.FINANCIAL_ENVIRONMENT = origEnv;
      if (origGate === undefined) delete process.env.LIVE_ESIGN_ENABLED;
      else process.env.LIVE_ESIGN_ENABLED = origGate;
    }

    // 5. Webhook HMAC Signature & Replay Verification
    const webhookData = provider.generateSignedWebhookPayload(
      signingResult.providerReference,
      agreement.agreementUuid,
      'SIGNED'
    );

    // 5a. Valid signature verification
    const isValid = await provider.verifyWebhookEvent(
      webhookData.payload,
      webhookData.signature,
      webhookData.timestamp
    );
    assert(isValid === true, 'Valid HMAC SHA-256 webhook signature verified successfully');

    // 5b. Tampered payload rejected
    const tamperedPayload = webhookData.payload + 'tamper';
    const isTamperedValid = await provider.verifyWebhookEvent(
      tamperedPayload,
      webhookData.signature,
      webhookData.timestamp
    );
    assert(isTamperedValid === false, 'Tampered webhook payload rejected by HMAC verification');

    // 5c. Stale/Expired timestamp rejected (Replay protection)
    const oldTimestamp = (Date.now() - 10 * 60 * 1000).toString(); // 10 minutes ago
    const isStaleValid = await provider.verifyWebhookEvent(
      webhookData.payload,
      webhookData.signature,
      oldTimestamp
    );
    assert(isStaleValid === false, 'Stale webhook timestamp (> 5 min drift) rejected');

    // 6. Webhook Processing & Agreement State Transition
    const parsedPayload = JSON.parse(webhookData.payload);
    const callbackResult = await provider.processWebhookCallback(parsedPayload, client);
    assert(callbackResult.status === 'FULLY_SIGNED', 'Agreement successfully updated to FULLY_SIGNED');
    assert(!!callbackResult.signedHash && callbackResult.signedHash.length === 64, 'Immutable signed document hash recorded');

    // Verify DB state
    const dbCheck = await client.query(
      `SELECT status, signed_document_hash, signed_at FROM loan_agreements WHERE agreement_uuid = $1;`,
      [agreement.agreementUuid]
    );
    assert(dbCheck.rows[0].status === 'FULLY_SIGNED', 'Database record confirmed status FULLY_SIGNED');
    assert(!!dbCheck.rows[0].signed_at, 'Database record has signed_at timestamp');

    // 7. Duplicate Webhook Replay Prevention (Idempotent Callback)
    const duplicateCallback = await provider.processWebhookCallback(parsedPayload, client);
    assert(duplicateCallback.status === 'FULLY_SIGNED', 'Duplicate webhook callback returned idempotent status without error');

    // 8. Get Signing Status
    const statusResult = await provider.getSigningStatus(signingResult.providerReference, client);
    assert(statusResult.signingStatus === 'FULLY_SIGNED', 'getSigningStatus returns updated FULLY_SIGNED status');

  } catch (err: any) {
    failed++;
    errors.push(`eSign test failed: ${err.message}`);
    console.error('eSign test suite error:', err);
  }

  return { passed, failed, errors };
}
