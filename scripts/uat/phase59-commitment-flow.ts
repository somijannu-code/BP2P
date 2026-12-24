// =============================================================================
// Phase 59: Model A lender commitment end-to-end UAT (sandbox only)
// Runs IN-PROCESS against whatever database PostgresConnectionManager resolves:
//   - tests (no DATABASE_URL) → embedded PGlite
//   - owner-run script (.env.local) → Neon sandbox
// The LENDER goes through the real API route handlers (Bearer session tokens):
//   onboarding (PAN + Aadhaar e-document + live photo + consent) → officer review if
//   needed (maker → different checker via the compliance routes) → bank verification →
//   eligibility → commitment preview → draft (+ idempotent replay) → confirm with
//   affirmative consents → withdraw → second commitment → loan-formation readiness.
// The BORROWER + ACTIVE listing are seeded the same way as the Phase 23 tests
// (the borrower → listing path was proven live in Phase 56.6).
// Every record is synthetic and tagged; cleanup DISABLES (audit logs are immutable).
// =============================================================================

import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { SessionManager } from '../../src/lib/auth/session';
import { ParticipantEligibilityService } from '../../src/lib/compliance/eligibility/service';
import { LoanFormationReadinessService } from '../../src/lib/loan-formation/readiness-service';
import { POST as onboardLender } from '../../src/app/api/v1/onboarding/lender/route';
import { POST as verifyBank } from '../../src/app/api/v1/onboarding/verification/bank/route';
import { POST as complianceCaseAction } from '../../src/app/api/v1/admin/compliance/cases/route';
import { POST as complianceDecision } from '../../src/app/api/v1/admin/compliance/cases/[id]/decision/route';
import { POST as previewCommitment } from '../../src/app/api/v1/lender/commitments/preview/route';
import { POST as createCommitment, GET as listCommitments } from '../../src/app/api/v1/lender/commitments/route';
import { POST as confirmCommitment } from '../../src/app/api/v1/lender/commitments/[id]/confirm/route';
import { POST as withdrawCommitment } from '../../src/app/api/v1/lender/commitments/[id]/withdraw/route';
import { POST as autoInvest } from '../../src/app/api/v1/marketplace/auto-invest/route';

export interface UatStep {
  name: string;
  status: 'PASS' | 'FAIL' | 'INFO';
  detail: unknown;
}

export interface UatResult {
  tag: string;
  steps: UatStep[];
  outcome: 'PASS' | 'FAIL';
  created: { borrowerId?: string; lenderId?: string; listingId?: string; staff: string[] };
  cleanup?: Record<string, unknown>;
}

const BASE = 'http://localhost:3000';

function individualPan(): string {
  const L = 'ABCDEFGHJKLMNQRTUVWY';
  const b = crypto.randomBytes(8);
  return `${L[b[0] % L.length]}${L[b[1] % L.length]}${L[b[2] % L.length]}P${L[b[3] % L.length]}${String(1000 + (b.readUInt16BE(4) % 9000))}${L[b[6] % L.length]}`;
}

/** Creates a server-side session exactly as StagingAuthService.login does, and returns its signed token. */
async function issueSession(db: any, authUserId: number, principalUserId: string, role: string): Promise<string> {
  const sessionId = crypto.randomBytes(24).toString('hex');
  const { csrfTokenHash } = SessionManager.generateCsrfToken();
  await db.query(
    `INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, mfa_verified, expires_at, user_agent)
     VALUES ($1, $2, $3, $4, $5, TRUE, CURRENT_TIMESTAMP + INTERVAL '1800 seconds', 'bankscart-uat-harness');`,
    [sessionId, authUserId, principalUserId, role, csrfTokenHash]
  );
  return SessionManager.createSessionToken(principalUserId, role as any, 1800, {
    sessionId,
    authUserId,
    csrfTokenHash,
    mfaVerified: true,
    authMethod: 'staging_credentials',
  });
}

async function call(handler: any, path: string, token: string | null, body?: unknown, params?: Record<string, string>) {
  const req = new NextRequest(`${BASE}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const res: Response = params ? await handler(req, { params: Promise.resolve(params) }) : await handler(req);
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

export async function runPhase59CommitmentUat(options: { label?: string; forceOfficerReview?: boolean } = {}): Promise<UatResult> {
  const db = await PostgresConnectionManager.getClient();
  const tag = `p59-${crypto.randomBytes(4).toString('hex')}`;
  const steps: UatStep[] = [];
  const created: UatResult['created'] = { staff: [] };
  const step = (name: string, ok: boolean | 'INFO', detail: unknown) => {
    steps.push({ name, status: ok === 'INFO' ? 'INFO' : ok ? 'PASS' : 'FAIL', detail });
    const mark = ok === 'INFO' ? 'INFO' : ok ? 'PASS' : 'FAIL';
    console.log(`[${mark}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 400) : ''}`);
  };
  const email = (role: string) => `${role}.${tag}@uat.bankscart.test`;
  const mobile = () => `6${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`;
  const nextId = "(SELECT COALESCE(MAX(id), 0) + 1 FROM participants)";

  try {
    // ---- 0. Safety: sandbox only ------------------------------------------------------------
    const env = (process.env.FINANCIAL_ENVIRONMENT || 'sandbox').toLowerCase();
    if (env !== 'sandbox') throw new Error('UAT refuses to run outside FINANCIAL_ENVIRONMENT=sandbox');
    step('SANDBOX_GUARD', true, { financialEnvironment: env, label: options.label || 'phase59', forceOfficerReview: Boolean(options.forceOfficerReview) });

    // ---- 1. Seed borrower + ACTIVE listing (Phase 23 pattern) ----------------------------------
    const b = await db.query(
      `INSERT INTO participants (id, participant_type, mobile_number, email, status)
       VALUES (${nextId}, 'BORROWER', $1, $2, 'ACTIVE') RETURNING id;`,
      [mobile(), email('borrower')]
    );
    const borrowerId = String(b.rows[0].id);
    await db.query(`SELECT setval(pg_get_serial_sequence('participants', 'id'), GREATEST((SELECT MAX(id) FROM participants), 1));`);
    created.borrowerId = borrowerId;
    await db.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, declared_monthly_income_paise, residential_status, calculated_foir_bps, bureau_score)
       VALUES ($1, 'SALARIED', 10000000, 'OWNED', 3000, 750);`,
      [borrowerId]
    );
    const bu = await db.query(
      `INSERT INTO auth_users (email, password_hash, password_salt, role, participant_id, status)
       VALUES ($1, 'uat-disabled', 'uat', 'BORROWER', $2, 'ACTIVE') RETURNING id;`,
      [email('borrower'), borrowerId]
    );
    const borrowerAuthId = String(bu.rows[0].id);
    const lr = await db.query(
      `INSERT INTO borrower_loan_requests (reference_number, auth_user_id, borrower_id, requested_amount_paise,
         requested_tenure_months, loan_purpose, status, borrower_consent_accepted)
       VALUES ($1, $2, $3, 2000000, 12, 'UAT synthetic working capital', 'APPROVED_FOR_NEXT_STAGE', TRUE) RETURNING id;`,
      [`BLR-${tag.toUpperCase()}`, borrowerAuthId, borrowerId]
    );
    const loanRequestId = String(lr.rows[0].id);
    const ls = await db.query(
      `INSERT INTO marketplace_listings (listing_uuid, loan_request_id, auth_user_id, borrower_id, anonymized_borrower_code,
         risk_grade, risk_category, credit_score, target_principal_paise, funded_principal_paise, remaining_principal_paise,
         tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise, status,
         published_at, expires_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 'GRADE_A', 'LOW_RISK', 780, 2000000, 0, 2000000, 12, 1400, 1550,
         50000, 5000000, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days') RETURNING id;`,
      [loanRequestId, borrowerAuthId, borrowerId, `BRW_${tag.slice(4, 12).toUpperCase()}`]
    );
    const listingId = String(ls.rows[0].id);
    created.listingId = listingId;
    step('SEED_BORROWER_AND_LISTING', true, { borrowerId, loanRequestId, listingId, targetPaise: '2000000' });

    // ---- 2. Lender + two staff accounts ---------------------------------------------------------
    const lp = await db.query(
      `INSERT INTO participants (id, participant_type, mobile_number, email, status)
       VALUES (${nextId}, 'INDIVIDUAL_LENDER', $1, $2, 'PENDING_VERIFICATION') RETURNING id;`,
      [mobile(), email('lender')]
    );
    const lenderId = String(lp.rows[0].id);
    await db.query(`SELECT setval(pg_get_serial_sequence('participants', 'id'), GREATEST((SELECT MAX(id) FROM participants), 1));`);
    created.lenderId = lenderId;
    const la = await db.query(
      `INSERT INTO auth_users (email, password_hash, password_salt, role, participant_id, status, email_verified)
       VALUES ($1, 'uat-disabled', 'uat', 'LENDER', $2, 'ACTIVE', TRUE) RETURNING id;`,
      [email('lender'), lenderId]
    );
    const lenderAuthId = Number(la.rows[0].id);
    const mkStaff = async (role: 'OPERATIONS_MAKER' | 'OPERATIONS_CHECKER') => {
      const r = await db.query(
        `INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified) VALUES ($1, 'uat-disabled', 'uat', $2, 'ACTIVE', TRUE) RETURNING id;`,
        [email(role.toLowerCase()), role]
      );
      created.staff.push(String(r.rows[0].id));
      return Number(r.rows[0].id);
    };
    const makerId = await mkStaff('OPERATIONS_MAKER');
    const checkerId = await mkStaff('OPERATIONS_CHECKER');
    const lenderToken = await issueSession(db, lenderAuthId, lenderId, 'LENDER');
    const makerToken = await issueSession(db, makerId, String(makerId), 'OPERATIONS_MAKER');
    const checkerToken = await issueSession(db, checkerId, String(checkerId), 'OPERATIONS_CHECKER');
    step('SEED_LENDER_AND_STAFF', true, { lenderId, lenderAuthId, makerId, checkerId });

    // ---- 3. Lender onboarding through the API (verified identity + consent) -------------------------
    const noConsent = await call(onboardLender, '/api/v1/onboarding/lender', lenderToken, { pan: individualPan() });
    step('ONBOARDING_REFUSED_WITHOUT_CONSENT', noConsent.status === 400 && noConsent.json?.code === 'CONSENT_REQUIRED', { status: noConsent.status });

    const onb = await call(onboardLender, '/api/v1/onboarding/lender', lenderToken, {
      firstName: 'Uat',
      lastName: 'Lender',
      dateOfBirth: '1990-01-01',
      occupationType: 'SALARIED',
      sourceOfFunds: 'SALARY',
      pan: individualPan(),
      bankAccountNumber: '50100012345678',
      bankIfsc: 'HDFC0000123',
      plannedP2pExposurePaise: '50000000',
      declaredOutsideP2pExposurePaise: '0',
      hasCaNetWorthCert: false,
      aadhaarConsent: true,
      livePhotoCaptureRef: `LIVE-${tag}`,
      consentsAccepted: true,
      // Review mode: a self-declared PEP always goes to maker-checker review (exercises the officer path).
      isPoliticallyExposed: Boolean(options.forceOfficerReview),
    });
    const kyc = onb.json?.result;
    step('LENDER_ONBOARDING_API', onb.status === 200 && Boolean(kyc?.status), {
      status: onb.status,
      kycStatus: kyc?.status,
      identityDecision: kyc?.identityVerification?.decision,
      reviewReasons: kyc?.identityVerification?.reviewReasons,
      error: onb.json?.error,
    });
    if (onb.status !== 200) throw new Error(`Lender onboarding failed: ${onb.json?.error || onb.status}`);

    // ---- 4. Officer review (maker → different checker) when KYC needs review -------------------------
    if (kyc.status !== 'KYC_VERIFIED') {
      const open = await db.query(
        `SELECT id, case_type FROM compliance_cases WHERE participant_id = $1 AND status = 'OPEN' ORDER BY created_at;`,
        [lenderId]
      );
      step('REVIEW_CASES_OPENED', open.rows.length > 0, { cases: open.rows.map((r: any) => r.case_type) });
      for (const c of open.rows) {
        const caseId = String(c.id);
        const a = await call(complianceCaseAction, '/api/v1/admin/compliance/cases', makerToken, { action: 'ASSIGN', caseId });
        const m = await call(complianceCaseAction, '/api/v1/admin/compliance/cases', makerToken, {
          action: 'RECOMMEND', caseId, recommendation: 'APPROVE', notes: `UAT ${tag}: synthetic sandbox case reviewed.`,
        });
        const self = await call(complianceDecision, `/api/v1/admin/compliance/cases/${caseId}/decision`, makerToken, { decision: 'APPROVED', notes: 'self' }, { id: caseId });
        const spoof = await call(complianceDecision, `/api/v1/admin/compliance/cases/${caseId}/decision`, checkerToken, { decision: 'APPROVED', checkerUserId: makerId, notes: 'spoof' }, { id: caseId });
        const d = await call(complianceDecision, `/api/v1/admin/compliance/cases/${caseId}/decision`, checkerToken, {
          decision: 'APPROVED', notes: `UAT ${tag}: independent checker concurs (synthetic sandbox data).`,
        }, { id: caseId });
        step(`CASE_${c.case_type}_MAKER_CHECKER`, a.status === 200 && m.status === 200 && self.status === 403 && spoof.status === 403 && d.status === 200, {
          assign: a.status, recommend: m.status, makerSelfDecision: self.status, spoofedChecker: spoof.status, checkerDecision: d.status,
        });
      }
      const after = await db.query('SELECT status FROM customer_onboarding_applications WHERE participant_id = $1;', [lenderId]);
      step('KYC_VERIFIED_AFTER_REVIEW', after.rows[0]?.status === 'KYC_VERIFIED', { status: after.rows[0]?.status });
    } else {
      step('KYC_STRAIGHT_THROUGH', true, { status: kyc.status });
    }

    // ---- 5. Bank account verification (penny drop) through the API ----------------------------------
    const bank = await call(verifyBank, '/api/v1/onboarding/verification/bank', lenderToken, {
      accountNumber: '50100012345678',
      ifscCode: 'HDFC0000123',
      declaredName: kyc?.identityVerification?.identity?.fullLegalName || 'Uat Lender',
    });
    step('BANK_VERIFICATION_API', bank.status === 200 || bank.status === 201, { status: bank.status, caseStatus: bank.json?.verificationCase?.status || bank.json?.case?.status, error: bank.json?.error });

    // ---- 6. Eligibility -------------------------------------------------------------------------------
    const elig = await ParticipantEligibilityService.evaluateLenderEligibility(BigInt(lenderId), 'GENERAL_ELIGIBILITY', 0n, db as any);
    step('LENDER_ELIGIBILITY', elig.isEligible, { isEligible: elig.isEligible, blockers: elig.blockers });

    // ---- 7. Model A guard -------------------------------------------------------------------------------
    const ai = await call(autoInvest, '/api/v1/marketplace/auto-invest', lenderToken, {});
    step('MODEL_A_AUTO_INVEST_BLOCKED', ai.status === 403, { status: ai.status });

    // ---- 8. Commitment: preview → draft (+ idempotent replay) → confirm → withdraw ---------------------
    const amount = '1000000'; // ₹10,000 (within the ₹50,000 single-borrower cap)
    const prev = await call(previewCommitment, '/api/v1/lender/commitments/preview', lenderToken, { listingId, amountPaise: amount });
    step('COMMITMENT_PREVIEW', prev.status === 200, { status: prev.status, error: prev.json?.error });

    const idem = `uat-${tag}-draft-1`;
    const draft = await call(createCommitment, '/api/v1/lender/commitments', lenderToken, { listingId, amountPaise: amount, idempotencyKey: idem });
    const draftId = String(draft.json?.commitment?.id ?? '');
    step('COMMITMENT_DRAFT', draft.status === 201 && draftId !== '', { status: draft.status, commitmentStatus: draft.json?.commitment?.status, error: draft.json?.error });
    if (!draftId) throw new Error(`Commitment draft failed: ${draft.json?.error || draft.status}`);

    const replay = await call(createCommitment, '/api/v1/lender/commitments', lenderToken, { listingId, amountPaise: amount, idempotencyKey: idem });
    const dupCount = (await db.query('SELECT COUNT(*)::int AS n FROM lender_commitments WHERE lender_id = $1;', [lenderId])).rows[0].n;
    step('COMMITMENT_IDEMPOTENT_REPLAY', String(replay.json?.commitment?.id ?? '') === draftId && dupCount === 1, { status: replay.status, commitmentsForLender: dupCount });

    const noConsents = await call(confirmCommitment, `/api/v1/lender/commitments/${draftId}/confirm`, lenderToken, { idempotencyKey: `uat-${tag}-confirm-0` }, { id: draftId });
    step('CONFIRM_REFUSED_WITHOUT_AFFIRMATIVE_CONSENT', noConsents.status >= 400, { status: noConsents.status });

    const consents = {
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    };
    const conf = await call(confirmCommitment, `/api/v1/lender/commitments/${draftId}/confirm`, lenderToken, { ...consents, idempotencyKey: `uat-${tag}-confirm-1` }, { id: draftId });
    const confStatus = (await db.query('SELECT status FROM lender_commitments WHERE id = $1;', [draftId])).rows[0]?.status;
    step('COMMITMENT_CONFIRM', conf.status === 200 && confStatus === 'COMMITTED', { status: conf.status, commitmentStatus: confStatus, error: conf.json?.error });

    const wd = await call(withdrawCommitment, `/api/v1/lender/commitments/${draftId}/withdraw`, lenderToken, { reason: `UAT ${tag}: lender withdraws before funding closes.` }, { id: draftId });
    const wdStatus = (await db.query('SELECT status FROM lender_commitments WHERE id = $1;', [draftId])).rows[0]?.status;
    step('COMMITMENT_WITHDRAW', wd.status === 200 && /WITHDRAWN/.test(String(wdStatus)), { status: wd.status, commitmentStatus: wdStatus, error: wd.json?.error });

    const d2 = await call(createCommitment, '/api/v1/lender/commitments', lenderToken, { listingId, amountPaise: amount, idempotencyKey: `uat-${tag}-draft-2` });
    const d2Id = String(d2.json?.commitment?.id ?? '');
    const c2 = d2Id
      ? await call(confirmCommitment, `/api/v1/lender/commitments/${d2Id}/confirm`, lenderToken, { ...consents, idempotencyKey: `uat-${tag}-confirm-2` }, { id: d2Id })
      : { status: 0, json: null };
    step('SECOND_COMMITMENT_CONFIRMED', d2.status === 201 && c2.status === 200, { draft: d2.status, confirm: c2.status, error: d2.json?.error || c2.json?.error });

    const portfolio = await call(listCommitments, '/api/v1/lender/commitments', lenderToken);
    step('LENDER_PORTFOLIO_API', portfolio.status === 200, { status: portfolio.status });

    // ---- 9. Funding threshold: listing is only partially funded, so loan formation must NOT be ready --------
    const ready = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId } as any);
    const isReady = Boolean((ready as any)?.isReady ?? (ready as any)?.ready ?? ((ready as any)?.status === 'READY'));
    step('FUNDING_THRESHOLD_NOT_MET_NOT_READY', !isReady, {
      readinessStatus: (ready as any)?.status ?? (ready as any)?.readinessStatus,
      blockers: ((ready as any)?.blockers || []).slice(0, 5),
    });
  } catch (err: any) {
    step('UNEXPECTED_ERROR', false, String(err?.message || err).replace(/postgres(ql)?:\/\/\S+/gi, '<redacted>'));
  }

  const outcome: 'PASS' | 'FAIL' = steps.some((s) => s.status === 'FAIL') ? 'FAIL' : 'PASS';
  return { tag, steps, outcome, created };
}

/** Disables every synthetic record created by a UAT run. Audit tables are immutable by design, so nothing is deleted. */
export async function disablePhase59UatData(result: UatResult): Promise<Record<string, unknown>> {
  const db = await PostgresConnectionManager.getClient();
  const ids = [result.created.borrowerId, result.created.lenderId].filter(Boolean) as string[];
  const out: Record<string, unknown> = {};
  try {
    const w = await db.query(
      `UPDATE lender_commitments SET status = 'WITHDRAWN', updated_at = CURRENT_TIMESTAMP
       WHERE lender_id = ANY($1::bigint[]) AND status IN ('PENDING_CONFIRMATION', 'COMMITTED') RETURNING id;`,
      [ids]
    );
    out.commitmentsWithdrawn = w.rows.length;
  } catch (e: any) {
    out.commitmentsWithdrawn = `skipped: ${String(e.message).slice(0, 120)}`;
  }
  if (result.created.listingId) {
    const l = await db.query(`UPDATE marketplace_listings SET status = 'WITHDRAWN', updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING id;`, [result.created.listingId]);
    out.listingWithdrawn = l.rows.length;
  }
  const p = await db.query(`UPDATE participants SET status = 'DEACTIVATED', updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::bigint[]) RETURNING id;`, [ids]);
  out.participantsDeactivated = p.rows.length;
  const a = await db.query(
    `UPDATE auth_users SET status = 'DISABLED', updated_at = CURRENT_TIMESTAMP
     WHERE (participant_id = ANY($1::bigint[]) OR id = ANY($2::bigint[])) AND email LIKE $3 RETURNING id;`,
    [ids, result.created.staff, `%.${result.tag}@uat.bankscart.test`]
  );
  out.authUsersDisabled = a.rows.length;
  const sess = await db.query(
    `UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP
     WHERE auth_user_id = ANY($1::bigint[]) AND revoked_at IS NULL AND user_agent = 'bankscart-uat-harness' RETURNING session_id;`,
    [a.rows.map((r: any) => r.id)]
  );
  out.sessionsRevoked = sess.rows.length;
  return out;
}
