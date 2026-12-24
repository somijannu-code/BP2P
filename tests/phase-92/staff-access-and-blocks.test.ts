// Phase 92: staff invitations, own sign-in security, two-person approval, system settings and customer account blocks.
// Through the real route handlers on the in-memory database; the loan part runs the real sandbox loan journey.
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { openFundingCallViaApi } from '../../scripts/uat/funding-flow';
import { call, createParticipantUser, disableUatData, issueSession, newTag, seedActiveListing, UatRecorder } from '../../scripts/uat/uat-kit';
import { StagingAuthService, hashPassword } from '../../src/lib/auth/staging-auth-service';
import { TotpMfa } from '../../src/lib/auth/totp';
import { SecurityRateLimiter } from '../../src/lib/security/rate-limiter';
import { NotificationProviderService } from '../../src/lib/notifications/provider';
import { listSandboxEmails } from '../../src/lib/notifications/sandbox-outbox';
import { BLOCK_CATEGORIES } from '../../src/lib/compliance/account-block-policy';
import { LIFECYCLE_TEMPLATES } from '../../src/lib/notifications/lifecycle';
import { LIFECYCLE_TEMPLATES_HI } from '../../src/lib/notifications/lifecycle-hi';
import { GET as staffGet, PATCH as staffPatch, POST as staffPost } from '../../src/app/api/v1/admin/staff/route';
import { POST as setupLinkPost } from '../../src/app/api/v1/admin/staff/setup-links/[id]/route';
import { GET as requestsGet, POST as requestsPost } from '../../src/app/api/v1/admin/access-requests/route';
import { POST as decisionPost } from '../../src/app/api/v1/admin/access-requests/[id]/decision/route';
import { POST as assignRolePost } from '../../src/app/api/v1/auth/admin/assign-role/route';
import { POST as staffSetupPost } from '../../src/app/api/v1/auth/staff-setup/route';
import { POST as revokePost } from '../../src/app/api/v1/auth/revoke/route';
import { POST as loginPost } from '../../src/app/api/v1/auth/login/route';
import { GET as mySecurityGet, POST as mySecurityPost } from '../../src/app/api/v1/admin/me/security/route';
import { GET as meGet } from '../../src/app/api/v1/admin/me/route';
import { GET as configGet, PATCH as configPatch } from '../../src/app/api/v1/admin/config/route';
import { GET as blocksGet, POST as blocksPost } from '../../src/app/api/v1/admin/account-blocks/route';
import { GET as blockGet } from '../../src/app/api/v1/admin/account-blocks/[participantId]/route';
import { POST as liftPost } from '../../src/app/api/v1/admin/account-blocks/[participantId]/lift-request/route';
import { POST as loanRequestPost } from '../../src/app/api/v1/loan-requests/route';
import { POST as commitmentPost } from '../../src/app/api/v1/lender/commitments/route';
import { POST as withdrawPost } from '../../src/app/api/v1/lender/commitments/[id]/withdraw/route';
import { POST as acceptPost } from '../../src/app/api/v1/agreements/[id]/accept/route';
import { POST as bankPost } from '../../src/app/api/v1/onboarding/verification/bank/route';
import { PUT as borrowerProfilePut } from '../../src/app/api/v1/borrower/profile/route';
import { PUT as lenderProfilePut } from '../../src/app/api/v1/lender/profile/route';
import { POST as listingResumePost } from '../../src/app/api/v1/marketplace/listings/[id]/resume/route';
import { POST as payPayin } from '../../src/app/api/v1/lender/payins/[id]/pay/route';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as payRepayment } from '../../src/app/api/v1/borrower/repayments/pay/route';
import { POST as distribute } from '../../src/app/api/v1/operations/collections/[id]/distribute/route';
import { GET as statementGet } from '../../src/app/api/v1/borrower/loans/[id]/statement/route';
import { POST as grievancePost } from '../../src/app/api/v1/compliance/grievances/route';
import { POST as privacyPost } from '../../src/app/api/v1/privacy/requests/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const WHY = 'Synthetic test reason, written in full.';
const PASSWORD = 'Own-Choice-Pass-92';

/** Same as the kit's `call`, for handlers that are not POST. */
async function send(handler: any, method: string, url: string, token: string | null, body?: unknown, params?: Record<string, string>) {
  const res = await handler(new NextRequest(`http://localhost:3000${url}`, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), params ? { params: Promise.resolve(params) } : undefined);
  return { status: res.status as number, json: await res.json().catch(() => null) as any, headers: res.headers as Headers };
}

export async function runPhase92StaffAccessTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 92: staff access, two-person approval and customer account blocks');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`92 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 500)}`); console.log(`  ✗ ${name}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p92'));
  const mail = (l: string) => `${l}.${rec.tag}@uat.bankscart.test`;
  const staffIds: number[] = [];
  const parked: number[] = [];

  const makeStaff = async (role: string, label: string) => {
    const { hash, salt } = hashPassword(PASSWORD);
    const secret = TotpMfa.generateSecret();
    const id = Number((await db.query(
      `INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified, mfa_enabled, mfa_totp_secret) VALUES ($1, $2, $3, $4, 'ACTIVE', TRUE, TRUE, $5) RETURNING id;`,
      [mail(label), hash, salt, role, secret])).rows[0].id);
    staffIds.push(id);
    return { id, role, email: mail(label), secret, token: await issueSession(db, id, String(id), role) };
  };
  const decide = (token: string, id: string, decision = 'APPROVE', reason: string = WHY) => call(decisionPost, `/api/v1/admin/access-requests/${id}/decision`, token, { decision, reason }, { id });
  const patch = (token: string, body: unknown) => send(staffPatch, 'PATCH', '/api/v1/admin/staff', token, body);
  const setup = (body: unknown) => call(staffSetupPost, '/api/v1/auth/staff-setup', null, body);
  const login = (email: string, password: string, totpCode?: string) => call(loginPost, '/api/v1/auth/login', null, { email, password, totpCode });
  const user = async (id: number | string) => (await db.query(`SELECT * FROM auth_users WHERE id = $1;`, [id])).rows[0];
  const audits = async (type: string, target: string) => (await db.query(`SELECT * FROM audit_events WHERE action_type = $1 AND target_entity_id = $2 ORDER BY created_at DESC;`, [type, target])).rows;
  const live = async (id: number) => Number((await db.query(`SELECT COUNT(*)::int AS n FROM auth_sessions WHERE auth_user_id = $1 AND revoked_at IS NULL;`, [id])).rows[0].n);
  const tokenOf = (link: string) => new URL(link).hash.replace('#token=', '');

  const savedEnv = { ...process.env };
  const emailKeys = ['EMAIL_PROVIDER_NAME', 'EMAIL_PROVIDER_API_URL', 'EMAIL_PROVIDER_API_KEY'];
  try {
    process.env.FINANCIAL_ENVIRONMENT = 'sandbox';
    for (const k of emailKeys) delete process.env[k];
    SecurityRateLimiter.clearAll();
    NotificationProviderService.resetLocalRateLimiter();
    const A = await makeStaff('ADMIN', 'admin-a');
    const B = await makeStaff('ADMIN', 'admin-b');
    const C = await makeStaff('COMPLIANCE', 'compliance');
    const K = await makeStaff('KYC_OFFICER', 'kyc');
    const O = await makeStaff('OPERATIONS', 'ops');
    const chk = await makeStaff('OPERATIONS_CHECKER', 'checker');
    const aud = await makeStaff('AUDITOR', 'auditor');
    const customer = await createParticipantUser(db, rec, 'BORROWER', 'customer');

    // ---- 1. Invitations ----------------------------------------------------------------------------------------
    const usersBefore = Number((await db.query(`SELECT COUNT(*)::int AS n FROM auth_users;`)).rows[0].n);
    const custBefore = await user(customer.authUserId);
    const invite = (token: string, b: Record<string, unknown>) => call(staffPost, '/api/v1/admin/staff', token, { action: 'INVITE', displayName: 'Asha Verma', role: 'KYC_OFFICER', reason: WHY, ...b });
    const onCustomer = await invite(A.token, { email: rec.email('customer').toUpperCase() });
    const onStaff = await invite(A.token, { email: K.email });
    const withPassword = await invite(A.token, { email: mail('new1'), password: 'Chosen-By-Admin-1' });
    const custAfter = await user(customer.authUserId);
    check('92.1 an email that belongs to a customer or a colleague is refused and nothing changes; an admin cannot send a password',
      onCustomer.status === 409 && onStaff.status === 409 && withPassword.status === 400 && withPassword.json.code === 'PASSWORD_NOT_ACCEPTED' &&
      custBefore.password_hash === custAfter.password_hash && custAfter.role === 'BORROWER', [onCustomer, onStaff, withPassword].map((r) => [r.status, r.json?.code]));
    const bad = [await invite(A.token, { email: 'nope' }), await invite(A.token, { email: mail('x'), role: 'BORROWER' }), await invite(A.token, { email: mail('x'), reason: 'short' }), await invite(A.token, { email: mail('x'), displayName: '' })];
    const byOps = await invite(O.token, { email: mail('x') });
    const byC = await invite(C.token, { email: mail('x') });
    check('92.2 bad input is refused (400) and only an administrator can invite (403)', bad.every((r) => r.status === 400) && byOps.status === 403 && byC.status === 403, [...bad, byOps, byC].map((r) => [r.status, r.json?.error]));

    const asked = await invite(A.token, { email: mail('new1') });
    const reqId = String(asked.json?.request?.id);
    const twice = await invite(B.token, { email: mail('new1') });
    check('92.3 inviting only asks: no login exists, a second request for the same email is refused, and the answer names who can approve',
      asked.status === 202 && asked.json.pendingApproval === true && twice.status === 409 && asked.json.request.approvers.length >= 2 && !asked.json.request.approvers.some((a: any) => a.id === String(A.id)) &&
      Number((await db.query(`SELECT COUNT(*)::int AS n FROM auth_users;`)).rows[0].n) === usersBefore, [asked.json, twice.status]);
    const self = await decide(A.token, reqId);
    const opsTries = await decide(O.token, reqId);
    const checkerTries = await decide(chk.token, reqId);
    const noReason = await decide(B.token, reqId, 'APPROVE', 'ok');
    let dbRefused = false;
    try { await db.query(`UPDATE staff_change_requests SET status = 'APPROVED', decided_by_user_id = requested_by_user_id, decided_at = NOW(), decision_reason = $2 WHERE id = $1;`, [reqId, WHY]); } catch { dbRefused = true; }
    check('92.4 the person who asked cannot approve (server and database both refuse), nor can operations; a decision needs a reason',
      self.status === 403 && self.json.code === 'SELF_APPROVAL_BLOCKED' && opsTries.status === 403 && checkerTries.status === 403 && noReason.status === 400 && dbRefused, [self, opsTries, checkerTries, noReason].map((r) => [r.status, r.json?.code]));
    const ok = await decide(C.token, reqId);
    const linkRow = (await db.query(`SELECT * FROM staff_setup_links WHERE change_request_id = $1;`, [reqId])).rows[0];
    const again = await decide(B.token, reqId);
    check('92.5 a different person approves; still no login; the audit row names both; it cannot be decided twice',
      ok.status === 200 && ok.json.linkState === 'WAITING_FOR_REQUESTER' && linkRow.status === 'READY' && linkRow.token_hash === null && again.status === 409 &&
      (await db.query(`SELECT 1 FROM auth_users WHERE email = $1;`, [mail('new1')])).rows.length === 0 &&
      (await audits('STAFF_INVITATION_APPROVED', String(linkRow.id)))[0]?.details?.askedBy === String(A.id), [ok.json, linkRow, again.status]);

    const act = (token: string, id: string, b: unknown) => call(setupLinkPost, `/api/v1/admin/staff/setup-links/${id}`, token, b, { id });
    const byApprover = await act(B.token, String(linkRow.id), { action: 'SEND' });
    const got = await act(A.token, String(linkRow.id), { action: 'SEND' });
    const raw1 = got.json?.link ? tokenOf(got.json.link) : '';
    const stored = (await db.query(`SELECT * FROM staff_setup_links WHERE id = $1;`, [linkRow.id])).rows[0];
    const outbox = await listSandboxEmails(db, { recipient: mail('new1') });
    check('92.6 with no email in the sandbox only the person who asked can collect the link, labelled; only its hash is stored; the outbox copy withholds it',
      byApprover.status === 403 && byApprover.json.code === 'LINK_NOT_YOURS' && got.status === 200 && /Sandbox only/.test(got.json.sandboxNotice) && raw1.length === 64 &&
      stored.token_hash === crypto.createHash('sha256').update(raw1).digest('hex') && !JSON.stringify(stored).includes(raw1) &&
      outbox.length > 0 && outbox.every((m) => !m.bodyText.includes(raw1) && !m.bodyText.includes('token=')) && outbox[0].secretsWithheld, [byApprover.json, got.status, outbox[0]?.bodyText]);
    const got2 = await act(A.token, String(linkRow.id), { action: 'SEND' });
    const raw = tokenOf(got2.json.link);
    const oldLink = await setup({ action: 'OPEN', token: raw1 });
    const nonsense = await setup({ action: 'OPEN', token: 'f'.repeat(64) });
    const opened = await setup({ action: 'OPEN', token: raw });
    const dir = await send(staffGet, 'GET', '/api/v1/admin/staff', A.token);
    check('92.7 sending again replaces the link; a replaced and an unknown link get the same answer; staff screens never carry the key or the token',
      oldLink.status === 410 && nonsense.status === 410 && oldLink.json.error === nonsense.json.error && opened.status === 200 && opened.json.email === mail('new1') && /^otpauth:/.test(opened.json.otpauthUri) &&
      dir.json.setupLinks.some((l: any) => l.id === String(linkRow.id) && l.state === 'SENT') && !JSON.stringify([dir.json, got2.json]).includes(opened.json.secret) && !JSON.stringify(dir.json).includes(raw) && !/key_|token_hash|password_/.test(JSON.stringify(dir.json)),
      [oldLink.json, opened.status, dir.json?.setupLinks]);
    const code = TotpMfa.generateCode(opened.json.secret);
    const weak = await setup({ action: 'COMPLETE', token: raw, password: 'weak', code });
    const wrongCode = await setup({ action: 'COMPLETE', token: raw, password: PASSWORD, code: code === '000000' ? '000001' : '000000' });
    const before = (await db.query(`SELECT 1 FROM auth_users WHERE email = $1;`, [mail('new1')])).rows.length;
    const doneSetup = await setup({ action: 'COMPLETE', token: raw, password: PASSWORD, code });
    const joined = (await db.query(`SELECT * FROM auth_users WHERE email = $1;`, [mail('new1')])).rows[0];
    if (joined) staffIds.push(Number(joined.id));
    const reuse = await setup({ action: 'COMPLETE', token: raw, password: PASSWORD, code });
    const noCode = await login(mail('new1'), PASSWORD);
    const signedIn = await login(mail('new1'), PASSWORD, code);
    check('92.8 the account exists only after a strong password and a matching code; the link then stops working; sign-in needs the code',
      weak.status === 400 && wrongCode.status === 400 && before === 0 && doneSetup.status === 200 && joined?.role === 'KYC_OFFICER' && joined.mfa_enabled && joined.display_name === 'Asha Verma' && reuse.status === 410 &&
      noCode.json.code === 'MFA_REQUIRED' && signedIn.status === 200 && (await audits('STAFF_ACCOUNT_PROVISIONED', String(joined.id)))[0]?.details?.approvedBy === String(C.id), [weak.json, wrongCode.json, doneSetup.json, signedIn.status]);

    // Expiry, cancel, too many tries, and an email taken in the meantime.
    const inviteThrough = async (label: string) => {
      const r = await invite(A.token, { email: mail(label) });
      await decide(B.token, r.json.request.id);
      const id = String((await db.query(`SELECT id FROM staff_setup_links WHERE change_request_id = $1;`, [r.json.request.id])).rows[0].id);
      return { id, token: tokenOf((await act(A.token, id, { action: 'SEND' })).json.link) };
    };
    const l2 = await inviteThrough('new2');
    await db.query(`UPDATE staff_setup_links SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1;`, [l2.id]);
    const expired = await setup({ action: 'OPEN', token: l2.token });
    const renewed = tokenOf((await act(A.token, l2.id, { action: 'SEND' })).json.link);
    const cancelled = await act(A.token, l2.id, { action: 'CANCEL', reason: WHY });
    const afterCancel = await setup({ action: 'OPEN', token: renewed });
    const l3 = await inviteThrough('new3');
    const s3 = (await setup({ action: 'OPEN', token: l3.token })).json.secret;
    const wrong3 = TotpMfa.generateCode(s3) === '123456' ? '654321' : '123456';
    for (let i = 0; i < 10; i++) await setup({ action: 'COMPLETE', token: l3.token, password: PASSWORD, code: wrong3 });
    const lockedOut = await setup({ action: 'COMPLETE', token: l3.token, password: PASSWORD, code: TotpMfa.generateCode(s3) });
    check('92.9 a link stops working when it expires, is cancelled, or after ten wrong tries', expired.status === 410 && cancelled.status === 200 && afterCancel.status === 410 && lockedOut.status === 410, [expired.status, cancelled.json, afterCancel.status, lockedOut.json]);
    SecurityRateLimiter.clearAll();
    const l4 = await inviteThrough('new4');
    const s4 = (await setup({ action: 'OPEN', token: l4.token })).json.secret;
    const reg = await new StagingAuthService(db).registerCustomer({ email: mail('new4'), password: 'Customer-Own-Pass-1', role: 'LENDER', emailVerified: true });
    rec.participants.push(String(reg.user.participant_id));
    const clash = await setup({ action: 'COMPLETE', token: l4.token, password: PASSWORD, code: TotpMfa.generateCode(s4) });
    check('92.10 if a customer signs up with that email first, finishing the invitation is refused and the customer keeps their login',
      clash.status === 409 && (await user(reg.user.id)).role === 'LENDER' && (await login(mail('new4'), 'Customer-Own-Pass-1')).status === 200, clash.json);

    // The person who asked is suspended, or loses the role, after approval but before the colleague finishes.
    SecurityRateLimiter.clearAll();
    {
    const D = await makeStaff('ADMIN', 'asker-suspended');
    const inviteBy = async (who: { token: string }, label: string) => {
      const r = await invite(who.token, { email: mail(label), role: 'ADMIN' });
      await decide(B.token, r.json.request.id);
      const id = String((await db.query(`SELECT id FROM staff_setup_links WHERE change_request_id = $1;`, [r.json.request.id])).rows[0].id);
      return { id, token: tokenOf((await act(who.token, id, { action: 'SEND' })).json.link) };
    };
    const l5 = await inviteBy(D, 'orphan-one');
    const first = (await setup({ action: 'OPEN', token: l5.token })).json.secret;
    const second = (await setup({ action: 'OPEN', token: l5.token })).json.secret;
    const oldKey = await setup({ action: 'COMPLETE', token: l5.token, password: PASSWORD, code: TotpMfa.generateCode(first) });
    const openings = (await db.query(`SELECT 1 FROM auth_audit_events WHERE event_type = 'STAFF_SETUP_LINK_OPENED' AND details_json->>'linkId' = $1;`, [l5.id])).rows.length;
    check('92.10a each opening of a link makes a new authenticator key and is recorded, so whoever passed it on cannot know the key',
      Boolean(first) && Boolean(second) && first !== second && oldKey.status === 400 && openings === 2, [oldKey.status, openings]);
    const off = await patch(A.token, { action: 'UPDATE_STATUS', targetAuthUserId: D.id, status: 'SUSPENDED', reason: WHY });
    const linkAfter = (await db.query(`SELECT status FROM staff_setup_links WHERE id = $1;`, [l5.id])).rows[0].status;
    const useAfter = await setup({ action: 'COMPLETE', token: l5.token, password: PASSWORD, code: TotpMfa.generateCode(second) });
    const F = await makeStaff('ADMIN', 'asker-demoted');
    const l6 = await inviteBy(F, 'orphan-two');
    await db.query(`UPDATE auth_users SET role = 'AUDITOR' WHERE id = $1;`, [F.id]);
    const demoted = await setup({ action: 'OPEN', token: l6.token });
    check('92.10b an invitation dies with the authority of the person who asked: suspended or moved to another role, no new account can come of it',
      off.status === 200 && linkAfter === 'CANCELLED' && useAfter.status === 410 && demoted.status === 410 &&
      (await db.query(`SELECT 1 FROM auth_users WHERE email = ANY($1);`, [[mail('orphan-one'), mail('orphan-two')]])).rows.length === 0, [off.json, linkAfter, useAfter.status, demoted.status]);
    }

    // ---- 2. No one-person path is left ----------------------------------------------------------------------------
    const viaPatch = await patch(A.token, { action: 'ASSIGN_ROLE', targetAuthUserId: K.id, role: 'UNDERWRITER', reason: WHY });
    const viaOld = await call(assignRolePost, '/api/v1/auth/admin/assign-role', B.token, { targetAuthUserId: K.id, role: 'ADMIN', reason: WHY });
    const customerRole = await call(assignRolePost, '/api/v1/auth/admin/assign-role', A.token, { targetAuthUserId: customer.authUserId, role: 'GRO', reason: WHY });
    const own = await patch(A.token, { action: 'ASSIGN_ROLE', targetAuthUserId: A.id, role: 'COMPLIANCE', reason: WHY });
    check('92.11 both role routes only ask; the role is unchanged; a customer can never be given a staff role; nobody changes their own',
      viaPatch.status === 202 && viaOld.status === 409 && (await user(K.id)).role === 'KYC_OFFICER' && customerRole.status === 404 && (await user(customer.authUserId)).role === 'BORROWER' && own.status === 400, [viaPatch.json, viaOld.json, customerRole.json, own.json]);
    const src = ['src/app', 'src/lib'].flatMap((d) => {
      const out: string[] = [];
      const walk = (p: string) => fs.readdirSync(path.join(ROOT, p), { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(`${p}/${e.name}`) : /\.tsx?$/.test(e.name) && out.push(`${p}/${e.name}`)));
      walk(d);
      return out;
    });
    const roleWriters = src.filter((f) => /UPDATE auth_users\s+SET[^;`]*\brole\s*=/.test(read(f))).sort();
    check('92.12 only the approval service (and the owner-run set-up script) can write a role, and no web route can create a staff login with a password',
      JSON.stringify(roleWriters) === JSON.stringify(['src/lib/auth/staging-auth-service.ts', 'src/lib/staff/access-requests.ts']) && src.filter((f) => /provisionPrivilegedAccount|allowBootstrap/.test(read(f))).join() === 'src/lib/auth/staging-auth-service.ts', roleWriters);
    let noBootstrap = '';
    try { await new StagingAuthService(db).provisionPrivilegedAccount({ email: mail('direct'), password: PASSWORD, role: 'ADMIN' }); } catch (e) { noBootstrap = (e as Error).message; }
    check('92.13 the account creator refuses to run outside the set-up script', /UNAUTHORIZED_PROVISIONING/.test(noBootstrap), noBootstrap);

    // ---- 3. Role change, step by step ---------------------------------------------------------------------------------
    const roleReq = String(viaPatch.json.request.id);
    const KC = await issueSession(db, C.id, String(C.id), 'COMPLIANCE');
    const rejected = await decide(KC, roleReq, 'REJECT');
    const stillKyc = (await user(K.id)).role;
    const r2 = await patch(A.token, { action: 'ASSIGN_ROLE', targetAuthUserId: K.id, role: 'UNDERWRITER', reason: WHY });
    const approved = await decide(B.token, r2.json.request.id);
    const kNow = await user(K.id);
    check('92.14 rejecting changes nothing; approving changes the role, ends their sessions and writes the audit row',
      rejected.status === 200 && stillKyc === 'KYC_OFFICER' && approved.status === 200 && kNow.role === 'UNDERWRITER' && (await live(K.id)) === 0 &&
      (await audits('STAFF_ROLE_UPDATED', String(K.id)))[0]?.details?.fromRole === 'KYC_OFFICER' && (await audits('ACCESS_CHANGE_REJECTED', roleReq)).length === 1, [rejected.json, approved.json, kNow.role]);
    const r3 = await patch(A.token, { action: 'ASSIGN_ROLE', targetAuthUserId: C.id, role: 'ADMIN', reason: WHY });
    const aboutMe = await decide(C.token, r3.json.request.id);
    const drop = await decide(A.token, r3.json.request.id, 'WITHDRAW');
    check('92.15 the person a request is about cannot approve it; the person who asked can withdraw it', aboutMe.status === 403 && drop.status === 200 && (await user(C.id)).role === 'COMPLIANCE', [aboutMe.json, drop.json]);
    const r4 = await patch(A.token, { action: 'ASSIGN_ROLE', targetAuthUserId: K.id, role: 'GRO', reason: WHY });
    await db.query(`UPDATE auth_users SET role = 'COLLECTIONS' WHERE id = $1;`, [K.id]);
    const stale = await decide(B.token, r4.json.request.id);
    await db.query(`UPDATE auth_users SET role = 'UNDERWRITER' WHERE id = $1;`, [K.id]);
    await db.query(`UPDATE staff_change_requests SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1;`, [r4.json.request.id]);
    const lapsed = await decide(B.token, r4.json.request.id);
    check('92.16 a request is refused if the role changed meanwhile, and lapses after its time', stale.status === 409 && stale.json.code === 'REQUEST_OUT_OF_DATE' && lapsed.status === 409 && lapsed.json.code === 'REQUEST_CLOSED', [stale.json, lapsed.json]);
    const D = await makeStaff('ADMIN', 'admin-d');
    const r5 = await patch(D.token, { action: 'ASSIGN_ROLE', targetAuthUserId: K.id, role: 'GRO', reason: WHY });
    await db.query(`UPDATE auth_users SET status = 'SUSPENDED' WHERE id = $1;`, [D.id]);
    const ghost = await decide(B.token, r5.json.request.id);
    await db.query(`UPDATE auth_users SET status = 'ACTIVE' WHERE id = $1;`, [D.id]);
    const suspendD = await patch(A.token, { action: 'UPDATE_STATUS', targetAuthUserId: D.id, status: 'SUSPENDED', reason: WHY });
    const closed = (await db.query(`SELECT status FROM staff_change_requests WHERE id = $1;`, [r5.json.request.id])).rows[0].status;
    check('92.17 a request from someone since suspended cannot be approved, and suspending someone withdraws their open requests',
      ghost.status === 409 && ghost.json.code === 'REQUESTER_NO_LONGER_ALLOWED' && suspendD.status === 200 && closed === 'CANCELLED', [ghost.json, suspendD.json, closed]);

    // ---- 4. Suspend (one person, now) and turn back on (two people) ------------------------------------------------------
    const noWhy = await patch(A.token, { action: 'UPDATE_STATUS', targetAuthUserId: O.id, status: 'SUSPENDED' });
    const selfSuspend = await patch(A.token, { action: 'UPDATE_STATUS', targetAuthUserId: A.id, status: 'SUSPENDED', reason: WHY });
    const suspend = await patch(A.token, { action: 'UPDATE_STATUS', targetAuthUserId: O.id, status: 'SUSPENDED', reason: WHY });
    const deadSession = await send(blocksGet, 'GET', '/api/v1/admin/account-blocks', O.token);
    const on = await patch(A.token, { action: 'UPDATE_STATUS', targetAuthUserId: O.id, status: 'ACTIVE', reason: WHY });
    const stillOff = (await user(O.id)).status;
    await decide(B.token, on.json.request.id);
    check('92.18 suspending is immediate, needs a reason and ends sessions; turning the account back on waits for a second person',
      noWhy.status === 400 && selfSuspend.status === 400 && suspend.status === 200 && deadSession.status === 401 && on.status === 202 && stillOff === 'SUSPENDED' && (await user(O.id)).status === 'ACTIVE' &&
      (await audits('STAFF_STATUS_CHANGED', String(O.id))).length === 2, [noWhy.status, suspend.json, deadSession.status, on.json]);
    O.token = await issueSession(db, O.id, String(O.id), 'OPERATIONS');
    const outNoWhy = await call(revokePost, '/api/v1/auth/revoke', A.token, { targetAuthUserId: O.id });
    const outByOps = await call(revokePost, '/api/v1/auth/revoke', O.token, { targetAuthUserId: K.id, reason: WHY });
    const longWhy = 'A long reason that goes well past the length of the session column. '.repeat(3);
    const signOut = await call(revokePost, '/api/v1/auth/revoke', A.token, { targetAuthUserId: O.id, reason: `ADMIN_REVOKE: ${longWhy}` });
    check('92.19 signing a colleague out is immediate, administrators only, needs a reason and is audited', outNoWhy.status === 400 && outByOps.status === 403 && signOut.status === 200 && signOut.json.revokedCount >= 1 && (await audits('STAFF_SESSIONS_REVOKED', String(O.id))).length === 1, [outNoWhy.json, outByOps.status, signOut.json]);
    O.token = await issueSession(db, O.id, String(O.id), 'OPERATIONS');

    // ---- 5. The last administrator --------------------------------------------------------------------------------------
    for (const r of (await db.query(`SELECT id FROM auth_users WHERE role = 'ADMIN' AND status = 'ACTIVE' AND NOT (id = ANY($1::bigint[]));`, [[A.id, B.id]])).rows) parked.push(Number(r.id));
    await db.query(`UPDATE auth_users SET status = 'SUSPENDED' WHERE id = ANY($1::bigint[]);`, [parked]);
    const dropB = await patch(A.token, { action: 'ASSIGN_ROLE', targetAuthUserId: B.id, role: 'AUDITOR', reason: WHY });
    // B asks for the same to happen to A while both requests wait: only one of them can go through.
    const dropA = await patch(B.token, { action: 'ASSIGN_ROLE', targetAuthUserId: A.id, role: 'AUDITOR', reason: WHY });
    // An administrator who is waiting for a new authenticator does not count: they cannot sign in.
    await db.query(`UPDATE auth_users SET mfa_totp_secret = NULL WHERE id = $1;`, [A.id]);
    const wouldLock = await decide(C.token, dropB.json.request.id);
    await db.query(`UPDATE auth_users SET mfa_totp_secret = $2 WHERE id = $1;`, [A.id, A.secret]);
    const first = await decide(C.token, dropB.json.request.id);
    const second = await decide(C.token, dropA.json.request.id);
    const lastSuspend = await patch(A.token, { action: 'UPDATE_STATUS', targetAuthUserId: B.id, status: 'SUSPENDED', reason: WHY });
    check('92.20 the last administrator who can sign in is never removed, even when two removals race; the only approver left is named, not bypassed',
      wouldLock.status === 409 && wouldLock.json.code === 'LAST_ADMIN' && first.status === 200 && second.status === 409 && (await user(A.id)).role === 'ADMIN' && lastSuspend.status === 200, [wouldLock.json, first.json, second.json, lastSuspend.json]);
    await db.query(`UPDATE auth_users SET role = 'ADMIN', status = 'ACTIVE' WHERE id = $1;`, [B.id]);
    B.token = await issueSession(db, B.id, String(B.id), 'ADMIN');
    await db.query(`UPDATE auth_users SET status = 'SUSPENDED' WHERE id = $1;`, [B.id]);
    await db.query(`UPDATE auth_users SET status = 'SUSPENDED' WHERE role = 'COMPLIANCE' AND id <> $1 AND status = 'ACTIVE' AND email LIKE '%@uat.bankscart.test';`, [C.id]);
    const onlyMe = await send(staffGet, 'GET', '/api/v1/admin/staff', A.token);
    const names = onlyMe.json.approvers.map((a: any) => a.id);
    check('92.21 the staff screen is told exactly who else can approve (never the viewer, never someone suspended)', names.includes(String(C.id)) && !names.includes(String(A.id)) && !names.includes(String(B.id)), onlyMe.json.approvers);
    await db.query(`UPDATE auth_users SET status = 'ACTIVE' WHERE id = $1;`, [B.id]);
    await db.query(`UPDATE auth_users SET status = 'ACTIVE' WHERE id = ANY($1::bigint[]);`, [parked]);
    parked.length = 0;

    // ---- 6. My security --------------------------------------------------------------------------------------------------
    const S = '/api/v1/admin/me/security';
    const over = await send(mySecurityGet, 'GET', S, aud.token);
    const byCustomer = await send(mySecurityGet, 'GET', S, customer.token);
    const pwNoCode = await call(mySecurityPost, S, aud.token, { action: 'CHANGE_PASSWORD', currentPassword: PASSWORD, newPassword: 'Another-Pass-92x' });
    const startNoCode = await call(mySecurityPost, S, aud.token, { action: 'TWO_STEP_START', currentPassword: PASSWORD });
    const other = await issueSession(db, aud.id, String(aud.id), 'AUDITOR');
    const start = await call(mySecurityPost, S, aud.token, { action: 'TWO_STEP_START', currentPassword: PASSWORD, code: TotpMfa.generateCode(aud.secret) });
    const newCode = TotpMfa.generateCode(start.json?.secret || 'A');
    const fromOther = await call(mySecurityPost, S, other, { action: 'TWO_STEP_CONFIRM', code: newCode });
    const confirm = await call(mySecurityPost, S, aud.token, { action: 'TWO_STEP_CONFIRM', code: newCode });
    const off = await call(mySecurityPost, S, aud.token, { action: 'TWO_STEP_DISABLE' });
    const pwOk = await call(mySecurityPost, S, aud.token, { action: 'CHANGE_PASSWORD', currentPassword: PASSWORD, newPassword: 'Another-Pass-92x', code: newCode });
    check('92.22 every staff role sees only their own security; password and authenticator changes need the current code; only the session that started a swap can finish it; others are signed out; it cannot be turned off',
      over.status === 200 && over.json.account.email === aud.email && !JSON.stringify(over.json).includes(aud.secret) && byCustomer.status === 403 && pwNoCode.json.code === 'INVALID_CODE' && startNoCode.json.code === 'INVALID_CODE' &&
      start.status === 200 && fromOther.status === 409 && confirm.status === 200 && confirm.json.otherSessionsSignedOut === 1 && off.status === 403 && pwOk.status === 200 && (await user(aud.id)).mfa_totp_secret === start.json.secret,
      [over.status, byCustomer.status, pwNoCode.json, startNoCode.json, fromOther.json, confirm.json, off.status, pwOk.json]);

    // ---- 7. Resetting a colleague's authenticator ----------------------------------------------------------------------------
    const R = '/api/v1/admin/access-requests';
    const resetByOps = await call(requestsPost, R, O.token, { kind: 'AUTHENTICATOR_RESET', targetAuthUserId: K.id, reason: WHY });
    const resetSelf = await call(requestsPost, R, C.token, { kind: 'AUTHENTICATOR_RESET', targetAuthUserId: C.id, reason: WHY });
    const reset = await call(requestsPost, R, C.token, { kind: 'AUTHENTICATOR_RESET', targetAuthUserId: K.id, reason: WHY });
    await issueSession(db, K.id, String(K.id), 'UNDERWRITER');
    const stillWorks = (await user(K.id)).mfa_totp_secret === K.secret;
    const resetOk = await decide(A.token, reset.json.request.id);
    const kReset = await user(K.id);
    const oldCode = await login(K.email, PASSWORD, TotpMfa.generateCode(K.secret));
    const resetLink = String((await db.query(`SELECT id FROM staff_setup_links WHERE change_request_id = $1;`, [reset.json.request.id])).rows[0].id);
    const linkFor = await act(C.token, resetLink, { action: 'SEND' });
    const rTok = tokenOf(linkFor.json.link);
    const rOpen = await setup({ action: 'OPEN', token: rTok });
    const holderOnly = await setup({ action: 'COMPLETE', token: rTok, password: 'Guessed-Password-1', code: TotpMfa.generateCode(rOpen.json.secret) });
    const owner = await setup({ action: 'COMPLETE', token: rTok, password: PASSWORD, code: TotpMfa.generateCode(rOpen.json.secret) });
    SecurityRateLimiter.clearAll();
    const back = await login(K.email, PASSWORD, TotpMfa.generateCode(rOpen.json.secret));
    const told = await listSandboxEmails(db, { recipient: K.email });
    check('92.23 a lost authenticator needs two people; approval ends sessions and the old code; whoever passes the link on cannot use it without the person\'s password; the person is emailed',
      resetByOps.status === 403 && resetSelf.status === 400 && reset.status === 202 && stillWorks && resetOk.status === 200 && kReset.mfa_enabled && kReset.mfa_totp_secret === null && (await live(K.id)) <= 1 && oldCode.status === 401 &&
      linkFor.status === 200 && holderOnly.status === 400 && holderOnly.json.code === 'WRONG_PASSWORD' && owner.status === 200 && back.status === 200 && told.some((m) => m.templateCode === 'STAFF_AUTHENTICATOR_RESET') &&
      (await audits('STAFF_AUTHENTICATOR_RESET', String(K.id))).length === 1, [resetByOps.status, resetSelf.json, resetOk.json, oldCode.json, holderOnly.json, owner.json, back.json]);
    await db.query(`UPDATE auth_users SET mfa_enabled = FALSE, mfa_totp_secret = NULL WHERE id = $1;`, [K.id]);
    const without = await login(K.email, PASSWORD);
    check('92.24 a staff login without an authenticator gets no session', without.status === 401 && without.json.code === 'STAFF_AUTHENTICATOR_REQUIRED', without.json);

    // ---- 8. Settings ------------------------------------------------------------------------------------------------------------
    const cfg = await send(configGet, 'GET', '/api/v1/admin/config', aud.token);
    const ask = (token: string, key: string, message: string) => send(configPatch, 'PATCH', '/api/v1/admin/config', token, { configKey: key, configValue: { message, enabled: false }, reason: WHY });
    const locked = await ask(A.token, 'rbi_p2p_exposure_caps', 'Sandbox limits changed for a test.');
    const fake = await ask(A.token, 'sandbox_maintenance_banner', 'The platform is live and fully registered.');
    const byAuditor = await ask(aud.token, 'sandbox_maintenance_banner', 'Sandbox: training week for the team.');
    const text = `Sandbox: training week ${rec.tag}.`;
    const chg = await ask(A.token, 'sandbox_maintenance_banner', text);
    const beforeOk = await send(meGet, 'GET', '/api/v1/admin/me', aud.token);
    const chgOk = await decide(C.token, chg.json.request.id);
    const afterOk = await send(meGet, 'GET', '/api/v1/admin/me', aud.token);
    const val = (await db.query(`SELECT config_value FROM platform_system_config WHERE config_key = 'sandbox_maintenance_banner';`)).rows[0].config_value;
    check('92.25 settings read in plain words; the notice changes only after a second person approves, always stays on and must say sandbox; RBI limits stay locked',
      cfg.status === 200 && cfg.json.settings.every((s: any) => s.label && !s.label.includes('_')) && cfg.json.settings.filter((s: any) => s.canChange).length === 1 && cfg.json.providers.every((p: any) => p.displayName && !/_/.test(p.displayName)) &&
      locked.status === 403 && fake.status === 400 && byAuditor.status === 403 && chg.status === 202 && beforeOk.json.staff.notice !== text && chgOk.status === 200 && afterOk.json.staff.notice === text && val.enabled === true &&
      (await audits('SYSTEM_CONFIG_UPDATED', 'sandbox_maintenance_banner')).length >= 1, [cfg.json.settings?.map((s: any) => s.label), locked.json, fake.json, byAuditor.status, chg.json, afterOk.json?.staff]);

    // ---- 9. Who sees which request ------------------------------------------------------------------------------------------------
    const seen = async (t: string) => send(requestsGet, 'GET', R, t);
    const [forC, forChk, forAud, forOps, forCust] = [await seen(C.token), await seen(chk.token), await seen(aud.token), await seen(O.token), await seen(customer.token)];
    check('92.26 the request list is limited by role: checkers see only customer blocks, auditors read all, operations and customers are refused',
      forC.status === 200 && forC.json.requests.some((r: any) => r.kind === 'STAFF_INVITE') && forChk.status === 200 && forChk.json.requests.every((r: any) => r.kind === 'CUSTOMER_UNBLOCK') &&
      forAud.json.requests.length > 0 && forAud.json.requests.every((r: any) => !r.canDecide) && forOps.status === 403 && forCust.status === 403 && forC.headers.get('cache-control') === 'no-store', [forC.status, forChk.json?.requests?.length, forOps.status]);

    // ---- 10. Customer blocks -----------------------------------------------------------------------------------------------------------
    const BL = '/api/v1/admin/account-blocks';
    const block = (token: string, participantId: string, level: string, category = 'IDENTITY_CONCERN', reason = WHY) => call(blocksPost, BL, token, { participantId, level, category, reason });
    const view = (token: string, id: string) => send(blockGet, 'GET', `${BL}/${id}`, token, undefined, { participantId: id });
    const lift = (token: string, id: string, extra = {}) => call(liftPost, `${BL}/${id}/lift-request`, token, { reason: WHY, ...extra }, { participantId: id });
    const unblock = async (id: string) => { const r = await lift(C.token, id); const d = await decide(A.token, r.json?.request?.id); if (d.status !== 200) throw new Error(`unblock ${id}: ${JSON.stringify([r.json, d.json])}`); };
    const lender = await createParticipantUser(db, rec, 'LENDER', 'lender');
    const borrower2 = await createParticipantUser(db, rec, 'BORROWER', 'borrower2');
    for (const p of [customer, borrower2]) await db.query(`INSERT INTO borrower_profiles (participant_id, employment_type, residential_status) VALUES ($1, 'SALARIED', 'OWNED') ON CONFLICT DO NOTHING;`, [p.participantId]);
    await db.query(`INSERT INTO lender_profiles (participant_id) VALUES ($1) ON CONFLICT DO NOTHING;`, [lender.participantId]);
    const { listingId } = await seedActiveListing(db, rec, borrower2, '1000000');

    const badBlocks = [await block(O.token, customer.participantId, 'NO_NEW_BUSINESS', 'NOT_A_REASON'), await block(O.token, customer.participantId, 'EVERYTHING'), await block(O.token, customer.participantId, 'NO_NEW_BUSINESS', 'OTHER', 'short')];
    const notFound = await block(O.token, '999999999', 'NO_NEW_BUSINESS');
    const byAud = await block(aud.token, customer.participantId, 'NO_NEW_BUSINESS');
    const byKyc = await send(blocksGet, 'GET', BL, await issueSession(db, K.id, String(K.id), 'UNDERWRITER'));
    const placed = await block(O.token, customer.participantId, 'NO_NEW_BUSINESS');
    check('92.27 operations can block at once with a reason; auditors cannot; bad input and unknown customers are refused; other roles do not see blocks',
      badBlocks.every((r) => r.status === 400) && notFound.status === 404 && byAud.status === 403 && byKyc.status === 403 && placed.status === 201 && (await audits('CUSTOMER_ACCOUNT_BLOCKED', customer.participantId)).length === 1, [badBlocks.map((r) => r.status), notFound.status, byAud.status, byKyc.status, placed.json]);
    const loanBody = { requestedAmountPaise: '2000000', requestedTenureMonths: 12, loanPurpose: 'Medical' };
    const newLoan = await call(loanRequestPost, '/api/v1/loan-requests', customer.token, loanBody);
    const newBank = await call(bankPost, '/api/v1/onboarding/verification/bank', customer.token, { accountNumber: '50100087654321', ifscCode: 'HDFC0000123', declaredName: 'Test Person' });
    const newPhone = await send(borrowerProfilePut, 'PUT', '/api/v1/borrower/profile', customer.token, { phone: '9876501234' });
    const complaint = await call(grievancePost, '/api/v1/compliance/grievances', customer.token, { action: 'SUBMIT', category: 'OTHER', subject: `Block complaint ${rec.tag}`, description: 'I would like to complain about the pause on my account.' });
    const dataAsk = await call(privacyPost, '/api/v1/privacy/requests', customer.token, { requestType: 'DSAR_EXPORT', reason: 'Please send me a copy of my data.' });
    check('92.28 "no new business": the customer stays signed in; a new loan request, bank or contact change is refused in neutral words; a complaint and a data request still work',
      [newLoan, newBank, newPhone].every((r) => r.status === 409 && r.json.code === 'ACCOUNT_ACTION_PAUSED') && complaint.status === 200 && dataAsk.status < 300 && (await live(customer.authUserId)) >= 1,
      [newLoan, newBank, newPhone, complaint, dataAsk].map((r) => [r.status, r.json?.code, String(r.json?.error).slice(0, 60)]));

    await block(O.token, lender.participantId, 'NO_NEW_BUSINESS');
    const commit = (t: string) => call(commitmentPost, '/api/v1/lender/commitments', t, { listingId, amountPaise: '100000', idempotencyKey: `p92-${rec.tag}-${crypto.randomBytes(3).toString('hex')}` });
    const blockedLender = await commit(lender.token);
    const lenderPhone = await send(lenderProfilePut, 'PUT', '/api/v1/lender/profile', lender.token, { phone: '9876501235' });
    await unblock(lender.participantId);
    const draft = await commit(lender.token);
    await block(O.token, borrower2.participantId, 'NO_NEW_BUSINESS', 'SUSPICIOUS_ACTIVITY');
    const toBlocked = await commit(lender.token);
    await db.query(`UPDATE marketplace_listings SET status = 'PAUSED' WHERE id = $1;`, [listingId]);
    const resume = await call(listingResumePost, `/api/v1/marketplace/listings/${listingId}/resume`, chk.token, {}, { id: listingId });
    const wd = draft.json?.commitment?.id ? await call(withdrawPost, `/api/v1/lender/commitments/${draft.json.commitment.id}/withdraw`, lender.token, { reason: 'Changed my mind' }, { id: String(draft.json.commitment.id) }) : null;
    check('92.29 a blocked lender cannot commit; another lender cannot commit to a blocked borrower\'s listing and is not told why; the listing cannot go live again; withdrawing still works',
      blockedLender.status === 409 && lenderPhone.status === 409 && toBlocked.status === 409 && toBlocked.json.code === 'NOT_AVAILABLE_NOW' && !/block|pause|borrower/i.test(toBlocked.json.error) && resume.status === 409 && resume.json.code === 'CUSTOMER_ACCOUNT_BLOCKED' && (!wd || wd.status === 200),
      [blockedLender.json, lenderPhone.status, draft.json?.error || draft.status, toBlocked.json, resume.json, wd?.json]);

    // Restricted reasons.
    const opsView = await view(O.token, borrower2.participantId);
    const chkView = await view(chk.token, borrower2.participantId);
    const cView = await view(C.token, borrower2.participantId);
    const opsLift = await lift(O.token, borrower2.participantId);
    const secretAudit = (await audits('CUSTOMER_ACCOUNT_BLOCKED', borrower2.participantId))[0];
    const relabel = await block(chk.token, borrower2.participantId, 'NO_SIGN_IN', 'OTHER');
    const cat = (await db.query(`SELECT category FROM customer_account_blocks WHERE participant_id = $1 AND status = 'ACTIVE';`, [borrower2.participantId])).rows[0].category;
    const cLift = await lift(C.token, borrower2.participantId);
    const chkList = await seen(chk.token);
    const chkDecide = await decide(chk.token, cLift.json.request.id);
    check('92.30 a suspicious-activity reason is shown only to compliance, administrators, auditors and whoever placed it; it stays out of the audit details; it cannot be relabelled to get an easier approval',
      opsView.json.current.reason === WHY && chkView.json.current.reason === null && !/uspicious/.test(JSON.stringify(chkView.json)) && cView.json.current.categoryLabel === 'Suspicious activity' && opsLift.status === 403 &&
      secretAudit.details.restricted === true && !/SUSPICIOUS|Synthetic/.test(JSON.stringify(secretAudit.details)) && relabel.status === 201 && cat === 'SUSPICIOUS_ACTIVITY' &&
      !JSON.stringify(chkList.json).includes(borrower2.participantId) && chkDecide.status === 403, [opsView.json.current, chkView.json.current, opsLift.status, secretAudit.details, relabel.json, cat, chkDecide.status]);
    const notices = (await db.query(`SELECT recipient_id, title, message FROM in_app_notifications WHERE recipient_id = ANY($1::bigint[]) AND event_key LIKE 'ACCOUNT_%';`, [[customer.participantId, borrower2.participantId]])).rows;
    const ordinary = notices.find((n: any) => String(n.recipient_id) === customer.participantId);
    const suspicious = notices.find((n: any) => String(n.recipient_id) === borrower2.participantId && n.title === ordinary?.title);
    const hints = /suspicio|report|investigat|fraud|authority|court|launder|complian/i;
    const allTexts = [LIFECYCLE_TEMPLATES, LIFECYCLE_TEMPLATES_HI].flatMap((t: any) => ['ACCOUNT_ACTIONS_PAUSED', 'ACCOUNT_SIGN_IN_PAUSED', 'ACCOUNT_RESTORED'].map((k) => `${t[k]?.title({})} ${t[k]?.body({})}`));
    check('92.31 no tipping off: the customer gets exactly the same words whatever the reason, in English and Hindi, and none of them hint at one',
      Boolean(ordinary && suspicious && ordinary.message === suspicious.message) && allTexts.length === 6 && allTexts.every((t) => !hints.test(t) && !t.includes('undefined')) && !hints.test(newLoan.json.error), [ordinary, suspicious]);

    // No sign-in.
    const pwC = 'Customer-Pass-92a';
    const h = hashPassword(pwC);
    await db.query(`UPDATE auth_users SET password_hash = $2, password_salt = $3 WHERE id = $1;`, [customer.authUserId, h.hash, h.salt]);
    const tighten = await block(C.token, customer.participantId, 'NO_SIGN_IN', 'ACCOUNT_TAKEOVER');
    const loosen = await block(C.token, customer.participantId, 'NO_NEW_BUSINESS', 'OTHER');
    const cutOff = await call(loanRequestPost, '/api/v1/loan-requests', customer.token, loanBody);
    SecurityRateLimiter.clearAll();
    const rightPw = await login(rec.email('customer'), pwC);
    const wrongPw = await login(rec.email('customer'), 'Wrong-Password-1');
    check('92.32 "no sign-in": sessions end, sign-in shows a neutral message with how to get in touch, and only after the right password; it leaves no session behind; loosening needs a second person',
      tighten.status === 201 && loosen.status === 409 && cutOff.status === 401 && rightPw.status === 403 && rightPw.json.code === 'ACCOUNT_ACCESS_PAUSED' && /Help centre/.test(rightPw.json.error) && !hints.test(rightPw.json.error) &&
      !rightPw.json.sessionId && wrongPw.json.code === 'INVALID_CREDENTIALS' && (await live(customer.authUserId)) === 0, [tighten.json, loosen.json, cutOff.status, rightPw.json, wrongPw.json]);
    const askLift = await lift(O.token, customer.participantId, { keepNoNewBusiness: true });
    const opsSelf = await decide(O.token, askLift.json.request.id);
    const chkOk = await decide(chk.token, askLift.json.request.id);
    SecurityRateLimiter.clearAll();
    const signIn2 = await login(rec.email('customer'), pwC);
    const v2 = await view(C.token, customer.participantId);
    let liftedAlone = false;
    try { await db.query(`UPDATE customer_account_blocks SET status = 'LIFTED', ended_at = NOW() WHERE participant_id = $1 AND status = 'ACTIVE';`, [customer.participantId]); liftedAlone = true; } catch { /* the database refuses */ }
    check('92.33 a different person approves lifting; it can be loosened to "no new business"; history is kept; the database refuses a lift without an approved request',
      askLift.status === 202 && opsSelf.status === 403 && chkOk.status === 200 && signIn2.status === 200 && v2.json.current.level === 'NO_NEW_BUSINESS' && v2.json.history.length === 2 && !liftedAlone &&
      (await audits('CUSTOMER_BLOCK_LIFTED', customer.participantId)).length === 1, [askLift.json, opsSelf.json, chkOk.json, signIn2.json, v2.json?.history?.length, liftedAlone]);
    await unblock(customer.participantId);
    const afterAll = await call(loanRequestPost, '/api/v1/loan-requests', await issueSession(db, customer.authUserId, customer.participantId, 'BORROWER'), loanBody);
    check('92.34 once lifted, the customer can start new business again and is told', afterAll.json?.code !== 'ACCOUNT_ACTION_PAUSED' && afterAll.status !== 409 &&
      (await db.query(`SELECT 1 FROM in_app_notifications WHERE recipient_id = $1 AND event_key LIKE 'ACCOUNT_RESTORED%';`, [customer.participantId])).rows.length === 1, [afterAll.status, afterAll.json?.error]);

    // ---- 11. A real loan: what a block stops, and what it must never stop --------------------------------------------------------------
    const loanRun = await runPhase60AgreementUat({
      label: 'phase92-blocks', tagPrefix: 'p92l',
      onReady: async (ctx) => {
        const { agreementId, borrower, lenders, maker, checker } = ctx;
        const { payinIds } = await openFundingCallViaApi(ctx);
        const pay = (i: number, k: string) => call(payPayin, `/api/v1/lender/payins/${payinIds[i]}/pay`, lenders[i].token, { idempotencyKey: `p92-${rec.tag}-${k}` }, { id: payinIds[i] });
        await block(O.token, lenders[0].participantId, 'NO_NEW_BUSINESS');
        const ownPay = await pay(0, 'pay-a0');
        const otherPay = await pay(1, 'pay-b0');
        const accept = await call(acceptPost, `/api/v1/agreements/${agreementId}/accept`, lenders[0].token, { expectedContentHash: 'f'.repeat(64), commitmentId: ctx.commitmentIds[0] }, { id: agreementId });
        await unblock(lenders[0].participantId);
        check('92.35 while a lender is blocked no money is taken for the new loan, the other lender gets a neutral answer, and the agreement cannot be accepted',
          ownPay.json?.code === 'ACCOUNT_ACTION_PAUSED' && otherPay.json?.code === 'NOT_AVAILABLE_NOW' && accept.status === 409 && accept.json.code === 'ACCOUNT_ACTION_PAUSED', [ownPay.json, otherPay.json, accept.json]);
        const paid = [await pay(0, 'pay-a1'), await pay(1, 'pay-b1')];
        const DP = '/api/v1/operations/disbursements';
        await block(O.token, borrower.participantId, 'NO_NEW_BUSINESS');
        const askBlocked = await call(requestDisbursement, DP, maker.token, { agreementId, idempotencyKey: `p92-${rec.tag}-d0` });
        await unblock(borrower.participantId);
        const dReq = await call(requestDisbursement, DP, maker.token, { agreementId, idempotencyKey: `p92-${rec.tag}-d1` });
        const dId = String(dReq.json?.disbursement?.id ?? '');
        await block(O.token, borrower.participantId, 'NO_NEW_BUSINESS');
        const approve = () => call(approveDisbursement, `${DP}/${dId}/approve`, checker.token, { notes: 'checked for the block test' }, { id: dId });
        const execute = () => call(executeDisbursement, `${DP}/${dId}/execute`, checker.token, {}, { id: dId });
        const apBlocked = await approve();
        await unblock(borrower.participantId);
        const ap = await approve();
        await block(O.token, lenders[1].participantId, 'NO_NEW_BUSINESS');
        const exBlocked = await execute();
        await unblock(lenders[1].participantId);
        const ex = await execute();
        check('92.36 a loan cannot be requested for payout, approved or paid out while its borrower or a lender is blocked, and can once the block is lifted',
          paid.every((r) => r.status === 201) && [askBlocked, apBlocked, exBlocked].every((r) => r.status === 409 && r.json.code === 'CUSTOMER_ACCOUNT_BLOCKED') && ap.status === 200 && ex.status === 200,
          [paid.map((r) => r.json?.error), askBlocked.json, dReq.json?.error, apBlocked.json, ap.json?.error, exBlocked.json, ex.json?.error]);

        // Now the loan is running: block everyone, as hard as possible.
        await block(C.token, borrower.participantId, 'NO_NEW_BUSINESS', 'SUSPICIOUS_ACTIVITY');
        await block(C.token, lenders[0].participantId, 'NO_SIGN_IN', 'AUTHORITY_ORDER');
        const inst = (await db.query(`SELECT i.id, i.total_installment_paise FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id WHERE s.agreement_id = $1 ORDER BY i.installment_number;`, [agreementId])).rows;
        const emi = await call(payRepayment, '/api/v1/borrower/repayments/pay', borrower.token, { installmentId: String(inst[0].id), idempotencyKey: `p92-${rec.tag}-emi` });
        const collId = String(emi.json?.collection?.id ?? '');
        const dist = await call(distribute, `/api/v1/operations/collections/${collId}/distribute`, checker.token, {}, { id: collId });
        const payouts = (await db.query(`SELECT lender_id, status, amount_paise FROM p2p_collection_payouts WHERE collection_id = $1;`, [collId])).rows;
        const statement = await send(statementGet, 'GET', `/api/v1/borrower/loans/${agreementId}/statement`, borrower.token, undefined, { id: agreementId });
        check('92.37 a block never stops an EMI being received, the repayment reaching every lender (even one who cannot sign in), or the statement',
          emi.status === 201 && dist.status === 200 && payouts.length === 2 && payouts.every((p: any) => p.status === 'PAID') && payouts.reduce((t: bigint, p: any) => t + BigInt(p.amount_paise), 0n) === BigInt(inst[0].total_installment_paise) && statement.status === 200,
          [emi.json?.error, dist.json?.error, payouts, statement.status]);
        // Pay-in, EMI and payout code must not start calling the guard by accident.
        const never = ['src/lib/collections/collection-service.ts', 'src/lib/servicing/repayment-service.ts', 'src/lib/servicing/allocation.ts', 'src/lib/jobs/job-runner.ts', 'src/lib/compliance/grievance.ts', 'src/lib/security/privacy-governance.ts'];
        check('92.38 collection, payout, allocation, complaint and data-request code never consults blocks', never.every((f) => !/account-blocks/.test(read(f))));
      },
    });
    check('92.39 the loan journey itself still passes', loanRun.outcome === 'PASS', loanRun.steps.filter((s) => s.status === 'FAIL').map((s) => s.name));
    const mustGuard = ['src/lib/loan-request/service.ts', 'src/lib/borrower/application.ts', 'src/lib/marketplace/service.ts', 'src/lib/lender-commitment/service.ts', 'src/lib/agreements/agreement-service.ts', 'src/lib/disbursement/disbursement-service.ts',
      'src/lib/funding/payin-service.ts', 'src/lib/kyc/verification-service.ts', 'src/app/api/v1/borrower/profile/route.ts', 'src/app/api/v1/lender/profile/route.ts'].filter((f) => !/account-blocks/.test(read(f)));
    check('92.40 every service that starts new business or changes contact or bank details consults the one guard', mustGuard.length === 0, mustGuard);

    // ---- 12. Before the database update ------------------------------------------------------------------------------------------------------
    await db.query(`ALTER TABLE customer_account_blocks RENAME TO customer_account_blocks_tmp;`);
    await db.query(`ALTER TABLE staff_change_requests RENAME TO staff_change_requests_tmp;`);
    try {
      SecurityRateLimiter.clearAll();
      const s0 = await send(staffGet, 'GET', '/api/v1/admin/staff', A.token);
      const c0 = await send(configGet, 'GET', '/api/v1/admin/config', A.token);
      const b0 = await send(blocksGet, 'GET', BL, A.token);
      const v0 = await view(A.token, customer.participantId);
      const r0 = await seen(A.token);
      const ask0 = await patch(A.token, { action: 'ASSIGN_ROLE', targetAuthUserId: chk.id, role: 'AUDITOR', reason: WHY });
      const susp0 = await patch(A.token, { action: 'UPDATE_STATUS', targetAuthUserId: chk.id, status: 'SUSPENDED', reason: WHY });
      const in0 = await login(rec.email('customer'), pwC);
      const loan0 = await call(loanRequestPost, '/api/v1/loan-requests', await issueSession(db, customer.authUserId, customer.participantId, 'BORROWER'), loanBody);
      check('92.41 before migration 078 the screens open and say so, sign-in and loans work, suspending works, and a role change is refused rather than made by one person',
        [s0, c0, b0, v0, r0].every((r) => r.status === 200 && r.json.schemaReady === false) && ask0.status === 503 && (await user(chk.id)).role === 'OPERATIONS_CHECKER' && susp0.status === 200 && in0.status === 200 && loan0.json?.code !== 'ACCOUNT_ACTION_PAUSED' && loan0.status !== 500,
        [[s0, c0, b0, v0, r0].map((r) => r.status), ask0.json, susp0.json, in0.json?.error, loan0.json?.error]);
    } finally {
      await db.query(`ALTER TABLE customer_account_blocks_tmp RENAME TO customer_account_blocks;`);
      await db.query(`ALTER TABLE staff_change_requests_tmp RENAME TO staff_change_requests;`);
    }

    // ---- 13. Wording and the migration ------------------------------------------------------------------------------------------------------------
    const mig = read('src/db/migrations/078_staff_access_requests_and_customer_blocks.sql');
    check('92.42 the migration only adds (no DROP, no DELETE) and lists exactly the reasons the screens offer',
      !/\b(DROP|DELETE FROM|TRUNCATE)\b/i.test(mig) && Object.keys(BLOCK_CATEGORIES).every((k) => mig.includes(`'${k}'`)));
  } catch (e: any) {
    errors.push(`92 UNEXPECTED: ${String(e?.stack || e).slice(0, 700)}`);
    console.log(`  ✗ unexpected error: ${String(e?.message || e)}`);
  } finally {
    for (const k of ['FINANCIAL_ENVIRONMENT', ...emailKeys]) { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; }
    if (parked.length) await db.query(`UPDATE auth_users SET status = 'ACTIVE' WHERE id = ANY($1::bigint[]);`, [parked]);
    rec.staff.push(...staffIds.map(String));
    await db.query(`UPDATE customer_account_blocks SET status = 'REPLACED', ended_at = NOW() WHERE participant_id = ANY($1::bigint[]) AND status = 'ACTIVE';`, [rec.participants]).catch(() => {});
    await disableUatData(db, rec).catch(() => {});
    SecurityRateLimiter.clearAll();
  }
  return { passed, failed: errors.length, errors };
}

if (require.main === module) {
  (process.env as any).NODE_ENV = 'test';
  runPhase92StaffAccessTests().then((r) => { console.log(`Phase 92: ${r.passed} passed, ${r.failed} failed`); if (r.failed) { console.log(r.errors.join('\n')); process.exit(1); } process.exit(0); });
}
