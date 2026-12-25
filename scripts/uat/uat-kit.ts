// =============================================================================
// Shared sandbox UAT kit (Phases 59+): real DB-backed sessions, in-process route calls,
// synthetic identities, officer-review driver and disable-only cleanup.
// =============================================================================

import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { SessionManager } from '../../src/lib/auth/session';
import { POST as onboardLender } from '../../src/app/api/v1/onboarding/lender/route';
import { POST as onboardBorrower } from '../../src/app/api/v1/onboarding/borrower/route';
import { POST as verifyBank } from '../../src/app/api/v1/onboarding/verification/bank/route';
import { POST as uploadBorrowerDocument } from '../../src/app/api/v1/borrower/documents/route';
import { GET as documentLink } from '../../src/app/api/v1/documents/kyc/[id]/link/route';
import { GET as documentDownload } from '../../src/app/api/v1/documents/kyc/[id]/download/route';
import { POST as recordIncome } from '../../src/app/api/v1/admin/income-checks/route';
import { POST as decideIncome } from '../../src/app/api/v1/admin/income-checks/[id]/decision/route';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { POST as complianceCaseAction } from '../../src/app/api/v1/admin/compliance/cases/route';
import { GET as rescreeningGet, POST as rescreeningPost } from '../../src/app/api/v1/admin/rescreening/route';
import { POST as complianceDecision } from '../../src/app/api/v1/admin/compliance/cases/[id]/decision/route';

export const BASE = 'http://localhost:3000';
export const UAT_EMAIL_DOMAIN = 'uat.bankscart.test';
export const HARNESS_USER_AGENT = 'bankscart-uat-harness';

export interface UatStep {
  name: string;
  status: 'PASS' | 'FAIL' | 'INFO';
  detail: unknown;
}

export class UatRecorder {
  public readonly steps: UatStep[] = [];
  public readonly participants: string[] = [];
  public readonly staff: string[] = [];
  public readonly listings: string[] = [];
  /** Two compliance officers, made when a sanctions case needs them: operations staff can't act on those. */
  public compliance?: [Actor, Actor];
  constructor(public readonly tag: string) {}
  step(name: string, ok: boolean | 'INFO', detail?: unknown) {
    const status = ok === 'INFO' ? 'INFO' : ok ? 'PASS' : 'FAIL';
    this.steps.push({ name, status, detail });
    console.log(`[${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 400) : ''}`);
  }
  get outcome(): 'PASS' | 'FAIL' {
    return this.steps.some((s) => s.status === 'FAIL') ? 'FAIL' : 'PASS';
  }
  email(role: string) {
    return `${role}.${this.tag}@${UAT_EMAIL_DOMAIN}`;
  }
}

export function newTag(prefix: string) {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

export function individualPan(): string {
  const L = 'ABCDEFGHJKLMNQRTUVWY';
  const b = crypto.randomBytes(8);
  return `${L[b[0] % L.length]}${L[b[1] % L.length]}${L[b[2] % L.length]}P${L[b[3] % L.length]}${String(1000 + (b.readUInt16BE(4) % 9000))}${L[b[6] % L.length]}`;
}

export const mobile = () => `6${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`;
export const NEXT_PARTICIPANT_ID = '(SELECT COALESCE(MAX(id), 0) + 1 FROM participants)';

/** Creates a server-side session exactly as StagingAuthService.login does, and returns its signed token. */
export async function issueSession(db: any, authUserId: number, principalUserId: string, role: string): Promise<string> {
  const sessionId = crypto.randomBytes(24).toString('hex');
  const { csrfTokenHash } = SessionManager.generateCsrfToken();
  await db.query(
    `INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, mfa_verified, expires_at, user_agent)
     VALUES ($1, $2, $3, $4, $5, TRUE, CURRENT_TIMESTAMP + INTERVAL '1800 seconds', $6);`,
    [sessionId, authUserId, principalUserId, role, csrfTokenHash, HARNESS_USER_AGENT]
  );
  return SessionManager.createSessionToken(principalUserId, role as any, 1800, {
    sessionId,
    authUserId,
    csrfTokenHash,
    mfaVerified: true,
    authMethod: 'staging_credentials',
  });
}

export async function call(handler: any, path: string, token: string | null, body?: unknown, params?: Record<string, string>) {
  const req = new NextRequest(`${BASE}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    // (GET when body is undefined; pass {} for a body-less POST)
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

export interface Actor {
  participantId: string;
  authUserId: number;
  token: string;
}

export async function createStaff(db: any, rec: UatRecorder, role: 'OPERATIONS_MAKER' | 'OPERATIONS_CHECKER' | 'UNDERWRITER' | 'COMPLIANCE' | 'AUDITOR' | 'OPERATIONS' | 'FINANCE_OPERATOR'): Promise<Actor> {
  const r = await db.query(
    `INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified)
     VALUES ($1, 'uat-disabled', 'uat', $2, 'ACTIVE', TRUE) RETURNING id;`,
    [rec.email(`${role.toLowerCase()}-${rec.staff.length}`), role]
  );
  const id = Number(r.rows[0].id);
  rec.staff.push(String(id));
  return { participantId: String(id), authUserId: id, token: await issueSession(db, id, String(id), role) };
}

export async function createParticipantUser(db: any, rec: UatRecorder, kind: 'LENDER' | 'BORROWER', label: string): Promise<Actor> {
  const p = await db.query(
    `INSERT INTO participants (id, participant_type, mobile_number, email, status)
     VALUES (${NEXT_PARTICIPANT_ID}, $1, $2, $3, 'PENDING_VERIFICATION') RETURNING id;`,
    [kind === 'LENDER' ? 'INDIVIDUAL_LENDER' : 'BORROWER', mobile(), rec.email(label)]
  );
  const participantId = String(p.rows[0].id);
  // Explicit ids must not leave the id sequence behind (that breaks real sign-ups on shared databases).
  await db.query(`SELECT setval(pg_get_serial_sequence('participants', 'id'), GREATEST((SELECT MAX(id) FROM participants), 1));`);
  rec.participants.push(participantId);
  const a = await db.query(
    `INSERT INTO auth_users (email, password_hash, password_salt, role, participant_id, status, email_verified)
     VALUES ($1, 'uat-disabled', 'uat', $2, $3, 'ACTIVE', TRUE) RETURNING id;`,
    [rec.email(label), kind, participantId]
  );
  const authUserId = Number(a.rows[0].id);
  return { participantId, authUserId, token: await issueSession(db, authUserId, participantId, kind) };
}

/** Drives every open compliance case for a participant through maker → independent checker via the API. */
export async function resolveReviewCases(db: any, rec: UatRecorder, participantId: string, maker: Actor, checker: Actor, label: string) {
  const open = await db.query(`SELECT id, case_type FROM compliance_cases WHERE participant_id = $1 AND status = 'OPEN' ORDER BY created_at;`, [participantId]);
  for (const c of open.rows) {
    const caseId = String(c.id);
    const sanctions = c.case_type === 'SANCTIONS_POTENTIAL_MATCH';
    if (sanctions && !rec.compliance) rec.compliance = [await createStaff(db, rec, 'COMPLIANCE'), await createStaff(db, rec, 'COMPLIANCE')];
    const [first, second] = sanctions ? rec.compliance! : [maker, checker];
    if (sanctions) {
      // Possible matches are decided on the re-checks screen, against what that screen shows.
      const step = async (who: Actor, b: object) => {
        const m = (await call(rescreeningGet, '/api/v1/admin/rescreening', who.token)).json?.matches?.find((x: any) => x.id === caseId);
        return call(rescreeningPost, '/api/v1/admin/rescreening', who.token, { caseId, seenKey: m?.seenKey, seen: m?.recommendation && { outcome: m.recommendation.outcome, at: m.recommendation.at }, notes: `UAT ${rec.tag}: synthetic sandbox case reviewed.`, ...b });
      };
      const [r, d] = [await step(first, { step: 'RECOMMEND', samePerson: false }), await step(second, { step: 'DECIDE', agree: true })];
      rec.step(`${label}_CASE_${c.case_type}_RESOLVED`, r.status === 200 && d.status === 200, { recommend: r.status, decide: d.status });
      continue;
    }
    const a = await call(complianceCaseAction, '/api/v1/admin/compliance/cases', first.token, { action: 'ASSIGN', caseId });
    const m = await call(complianceCaseAction, '/api/v1/admin/compliance/cases', first.token, {
      action: 'RECOMMEND', caseId, recommendation: 'APPROVE', notes: `UAT ${rec.tag}: synthetic sandbox case reviewed.`,
    });
    const d = await call(complianceDecision, `/api/v1/admin/compliance/cases/${caseId}/decision`, second.token, {
      decision: 'APPROVED', notes: `UAT ${rec.tag}: independent checker concurs (synthetic sandbox data).`,
    }, { id: caseId });
    rec.step(`${label}_CASE_${c.case_type}_RESOLVED`, a.status === 200 && m.status === 200 && d.status === 200, { assign: a.status, recommend: m.status, decide: d.status });
  }
  const after = await db.query('SELECT status FROM customer_onboarding_applications WHERE participant_id = $1;', [participantId]);
  return after.rows[0]?.status as string | undefined;
}

/** Lender: onboarding API (verified identity + consent) → officer review if needed → bank verification API. */
export async function onboardLenderViaApi(db: any, rec: UatRecorder, label: string, maker: Actor, checker: Actor, extra: Record<string, unknown> = {}): Promise<Actor & { kycStatus?: string; fullLegalName?: string }> {
  const actor = await createParticipantUser(db, rec, 'LENDER', label);
  const onb = await call(onboardLender, '/api/v1/onboarding/lender', actor.token, {
    firstName: 'Uat', lastName: 'Lender', dateOfBirth: '1990-01-01', occupationType: 'SALARIED', sourceOfFunds: 'SALARY',
    pan: individualPan(), bankAccountNumber: '50100012345678', bankIfsc: 'HDFC0000123',
    plannedP2pExposurePaise: '50000000', declaredOutsideP2pExposurePaise: '0', hasCaNetWorthCert: false, isPoliticallyExposed: false,
    aadhaarConsent: true, livePhotoCaptureRef: `LIVE-${rec.tag}-${label}`, consentsAccepted: true, ...extra,
  });
  let kycStatus: string | undefined = onb.json?.result?.status;
  rec.step(`${label}_ONBOARDING_API`, onb.status === 200, { status: onb.status, kycStatus, reviewReasons: onb.json?.result?.identityVerification?.reviewReasons, error: onb.json?.error });
  if (onb.status === 200 && kycStatus !== 'KYC_VERIFIED') kycStatus = await resolveReviewCases(db, rec, actor.participantId, maker, checker, label);
  const fullLegalName = onb.json?.result?.identityVerification?.identity?.fullLegalName;
  const bank = await call(verifyBank, '/api/v1/onboarding/verification/bank', actor.token, { accountNumber: '50100012345678', ifscCode: 'HDFC0000123', declaredName: fullLegalName || 'Uat Lender' });
  rec.step(`${label}_BANK_VERIFIED`, bank.status === 200 || bank.status === 201, { status: bank.status, error: bank.json?.error });
  rec.step(`${label}_KYC_VERIFIED`, kycStatus === 'KYC_VERIFIED', { kycStatus });
  return { ...actor, kycStatus, fullLegalName };
}

/** Borrower: onboarding API (verified identity + consent) → officer review if needed → bank verification API → underwriting outcome seeded. */
export async function onboardBorrowerViaApi(db: any, rec: UatRecorder, label: string, maker: Actor, checker: Actor, opts: { skipIncomeCheck?: boolean } = {}): Promise<Actor & { kycStatus?: string }> {
  const actor = await createParticipantUser(db, rec, 'BORROWER', label);
  const onb = await call(onboardBorrower, '/api/v1/onboarding/borrower', actor.token, {
    firstName: 'Uat', lastName: 'Borrower', dateOfBirth: '1992-01-01', gender: 'FEMALE', occupationType: 'SALARIED', sourceOfFunds: 'SALARY',
    annualIncomePaise: '120000000', pan: individualPan(), bankAccountNumber: '50100087654321', bankIfsc: 'ICIC0000011',
    addressLine1: 'Sandbox Test Address 1', city: 'Pune', state: 'Maharashtra', pincode: '411001', isPoliticallyExposed: false,
    aadhaarConsent: true, livePhotoCaptureRef: `LIVE-${rec.tag}-${label}`, consentsAccepted: true,
  });
  let kycStatus: string | undefined = onb.json?.result?.status;
  rec.step(`${label}_ONBOARDING_API`, onb.status === 200, { status: onb.status, kycStatus, reviewReasons: onb.json?.result?.identityVerification?.reviewReasons, error: onb.json?.error });
  if (onb.status === 200 && kycStatus !== 'KYC_VERIFIED') kycStatus = await resolveReviewCases(db, rec, actor.participantId, maker, checker, label);
  const bank = await call(verifyBank, '/api/v1/onboarding/verification/bank', actor.token, {
    accountNumber: '50100087654321', ifscCode: 'ICIC0000011', declaredName: onb.json?.result?.identityVerification?.identity?.fullLegalName || 'Uat Borrower',
  });
  rec.step(`${label}_BANK_VERIFIED`, bank.status === 200 || bank.status === 201, { status: bank.status, error: bank.json?.error });
  // What the borrower declared, and synthetic credit figures (the underwriting path itself was proven live in Phase 56.6).
  await db.query(
    `INSERT INTO borrower_profiles (participant_id, employment_type, declared_monthly_income_paise, residential_status, calculated_foir_bps, bureau_score)
     VALUES ($1, 'SALARIED', 10000000, 'OWNED', 3000, 750)
     ON CONFLICT (participant_id) DO UPDATE SET calculated_foir_bps = 3000, bureau_score = 750, declared_monthly_income_paise = 10000000;`,
    [actor.participantId]
  );
  // Phase 90: the income is checked the way staff do it: uploaded payslip, a maker and a different checker.
  if (!opts.skipIncomeCheck) {
    const income = await checkIncomeViaApi(actor, await createStaff(db, rec, 'UNDERWRITER'), checker, '10000000');
    rec.step(`${label}_INCOME_CHECKED`, income.ok, income);
  }
  rec.step(`${label}_KYC_VERIFIED`, kycStatus === 'KYC_VERIFIED', { kycStatus });
  return { ...actor, kycStatus };
}

/** A small, clearly synthetic one-page PDF for sandbox uploads. */
export function syntheticPdf(title: string): Buffer {
  const text = `BT /F1 14 Tf 60 760 Td (SANDBOX TEST DOCUMENT - NOT REAL - ${title.replace(/[()\\]/g, ' ')}) Tj ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let body = '%PDF-1.4\n';
  const at: number[] = [];
  objects.forEach((o, i) => { at.push(body.length); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

/** The borrower uploads a synthetic document through the real upload route. */
export async function uploadIncomeDocument(borrower: Actor, documentType: 'SALARY_SLIP' | 'BANK_STATEMENT' | 'ITR_V' = 'SALARY_SLIP') {
  const form = new FormData();
  form.set('documentType', documentType);
  form.set('file', new File([new Uint8Array(syntheticPdf(`${documentType} ${crypto.randomBytes(4).toString('hex')}`))], `sandbox-${documentType.toLowerCase()}.pdf`, { type: 'application/pdf' }));
  const res: Response = await uploadBorrowerDocument(new NextRequest(`${BASE}/api/v1/borrower/documents`, { method: 'POST', headers: { authorization: `Bearer ${borrower.token}` }, body: form }));
  const json: any = await res.json().catch(() => null);
  return { status: res.status, documentId: json?.document?.id ? String(json.document.id) : null, error: json?.error };
}

/** A staff member opens a file the way the screen does: ask for a link, then download through it. */
export async function openDocumentAs(staff: Actor, documentId: string): Promise<number> {
  const link = await call(documentLink, `/api/v1/documents/kyc/${documentId}/link`, staff.token, undefined, { id: documentId });
  if (link.status !== 200) return link.status;
  const res: Response = await documentDownload(new NextRequest(`${BASE}${link.json.url}`, { headers: { authorization: `Bearer ${staff.token}` } }), { params: Promise.resolve({ id: documentId }) } as any);
  return res.status;
}

/** Phase 90 income check through the real routes: upload, both people open the file, maker records, checker confirms. */
export async function checkIncomeViaApi(borrower: Actor, maker: Actor, checker: Actor, amountPaise: string): Promise<{ ok: boolean; checkId?: string; error?: string }> {
  const up = await uploadIncomeDocument(borrower);
  if (!up.documentId) return { ok: false, error: `upload ${up.status}: ${up.error}` };
  const opened = [await openDocumentAs(maker, up.documentId), await openDocumentAs(checker, up.documentId)];
  if (opened.some((s) => s !== 200)) return { ok: false, error: `open ${opened.join('/')}` };
  const today = istBusinessDate();
  const r = await call(recordIncome, '/api/v1/admin/income-checks', maker.token, {
    participantId: borrower.participantId, basis: 'PAYSLIPS', monthlyIncomePaise: amountPaise, periodFrom: new Date(Date.parse(`${today}T00:00:00Z`) - 40 * 86_400_000).toISOString().slice(0, 10), periodTo: today, documentIds: [up.documentId],
    note: 'UAT: synthetic sandbox payslip opened and read.',
  });
  if (r.status !== 201) return { ok: false, error: `record ${r.status}: ${r.json?.error}` };
  const d = await call(decideIncome, `/api/v1/admin/income-checks/${r.json.check.id}/decision`, checker.token, { decision: 'CONFIRM', note: 'UAT: independent checker read the same synthetic payslip.' }, { id: String(r.json.check.id) });
  return d.status === 200 ? { ok: true, checkId: String(r.json.check.id) } : { ok: false, error: `confirm ${d.status}: ${d.json?.error}` };
}

/** Seeds an approved loan request and an ACTIVE listing for a borrower (Phase 23 pattern). */
export async function seedActiveListing(db: any, rec: UatRecorder, borrower: Actor, targetPaise: string) {
  const lr = await db.query(
    `INSERT INTO borrower_loan_requests (reference_number, auth_user_id, borrower_id, requested_amount_paise,
       requested_tenure_months, loan_purpose, status, borrower_consent_accepted)
     VALUES ($1, $2, $3, $4, 12, 'UAT synthetic working capital', 'APPROVED_FOR_NEXT_STAGE', TRUE) RETURNING id;`,
    [`BLR-${rec.tag.toUpperCase()}-${rec.listings.length}`, borrower.authUserId, borrower.participantId, targetPaise]
  );
  const loanRequestId = String(lr.rows[0].id);
  const ls = await db.query(
    `INSERT INTO marketplace_listings (listing_uuid, loan_request_id, auth_user_id, borrower_id, anonymized_borrower_code,
       risk_grade, risk_category, credit_score, target_principal_paise, funded_principal_paise, remaining_principal_paise,
       tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise, status, published_at, expires_at)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, 'GRADE_A', 'LOW_RISK', 780, $5, 0, $5, 12, 1400, 1550,
       50000, 5000000, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days') RETURNING id;`,
    [loanRequestId, borrower.authUserId, borrower.participantId, `BRW_${rec.tag.slice(4, 12).toUpperCase()}${rec.listings.length}`, targetPaise]
  );
  const listingId = String(ls.rows[0].id);
  rec.listings.push(listingId);
  return { loanRequestId, listingId };
}

/** Disables every synthetic record created by a run. Audit tables are immutable by design, so nothing is deleted. */
export async function disableUatData(db: any, rec: UatRecorder): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const pids = rec.participants;
  try {
    const w = await db.query(
      `UPDATE lender_commitments SET status = 'WITHDRAWN', updated_at = CURRENT_TIMESTAMP
       WHERE lender_id = ANY($1::bigint[]) AND status IN ('PENDING_CONFIRMATION', 'COMMITTED') RETURNING id;`,
      [pids]
    );
    out.commitmentsWithdrawn = w.rows.length;
  } catch (e: any) {
    out.commitmentsWithdrawn = `skipped: ${String(e.message).slice(0, 120)}`;
  }
  try {
    const ag = await db.query(
      `UPDATE p2p_loan_agreements SET status = 'CANCELLED', cancelled_at = CURRENT_TIMESTAMP, cancellation_reason = $2, updated_at = CURRENT_TIMESTAMP
       WHERE borrower_id = ANY($1::bigint[]) AND status NOT IN ('CANCELLED', 'INVALIDATED', 'SUPERSEDED', 'REJECTED', 'EXPIRED', 'DISBURSED') RETURNING id;`,
      [pids, `UAT ${rec.tag} cleanup`]
    );
    out.agreementsCancelled = ag.rows.length;
  } catch (e: any) {
    out.agreementsCancelled = `skipped: ${String(e.message).slice(0, 120)}`;
  }
  try {
    const sc = await db.query(
      `UPDATE p2p_repayment_schedules SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
       WHERE borrower_id = ANY($1::bigint[]) AND status = 'ACTIVE' RETURNING id;`,
      [pids]
    );
    out.schedulesCancelled = sc.rows.length;
  } catch (e: any) {
    out.schedulesCancelled = `skipped: ${String(e.message).slice(0, 120)}`;
  }
  if (rec.listings.length) {
    const l = await db.query(`UPDATE marketplace_listings SET status = 'WITHDRAWN', updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::bigint[]) RETURNING id;`, [rec.listings]);
    out.listingsWithdrawn = l.rows.length;
  }
  const p = await db.query(`UPDATE participants SET status = 'DEACTIVATED', updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::bigint[]) RETURNING id;`, [pids]);
  out.participantsDeactivated = p.rows.length;
  const a = await db.query(
    `UPDATE auth_users SET status = 'DISABLED', updated_at = CURRENT_TIMESTAMP
     WHERE (participant_id = ANY($1::bigint[]) OR id = ANY($2::bigint[])) AND email LIKE $3 RETURNING id;`,
    [pids, rec.staff, `%.${rec.tag}@${UAT_EMAIL_DOMAIN}`]
  );
  out.authUsersDisabled = a.rows.length;
  const s = await db.query(
    `UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE auth_user_id = ANY($1::bigint[]) AND revoked_at IS NULL AND user_agent = $2 RETURNING session_id;`,
    [a.rows.map((r: any) => r.id), HARNESS_USER_AGENT]
  );
  out.sessionsRevoked = s.rows.length;
  return out;
}
