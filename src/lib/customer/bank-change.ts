// =============================================================================
// Phase 89B: a customer changes the bank account their money goes to and comes from.
//   1. Password (and authenticator code when two-step is on), then the account is checked through the same
//      bank check as onboarding, against the VERIFIED legal name. A different name is refused.
//   2. The new account waits 24 hours. Until then every payment keeps using the old one
//      (lib/banking/payout-account.ts), the customer is alerted at once and can cancel.
//   3. After the wait it is put into use by the next payment, the daily job or the customer opening their
//      profile, whichever comes first, and the customer is alerted again.
// The full number is stored as onboarding stores it: encrypted, plus a keyed index and a masked form.
// Sandbox only: no live bank check is ever called from here; outside the sandbox the change is refused.
// =============================================================================
import type { DatabaseClient } from '@/db/client';
import { activateDueBankChanges, bankChangesReady, resolvePayoutAccount } from '@/lib/banking/payout-account';
import { ConsentManagementService } from '@/lib/consent/manager';
import { VerificationProviderRegistry } from '@/lib/kyc/providers/provider-registry';
import { nameMatchScore } from '@/lib/kyc/identity/name-match';
import { VerificationService } from '@/lib/kyc/verification-service';
import { sandboxOutboxAllowed } from '@/lib/notifications/sandbox-outbox';
import { notify } from '@/lib/notifications/lifecycle';
import { SecurityCrypto } from '@/lib/security/crypto';
import { formatIndiaDate } from '@/lib/ui/format';
import { auditCustomerChange, inTx, loadCustomerLogin, reauthenticate, type CustomerActor } from './reauth';

export const BANK_WAIT_HOURS = 24;
export const MAX_BANK_CHANGES_PER_DAY = 5;
const MIN_NAME_SCORE = 70; // the same bar as the onboarding bank check
export const BANK_CONSENT_TEXT = 'I agree that Bankscart checks this bank account with the bank to confirm it is in my name.';

const REFUSALS: Record<string, string> = {
  NAME_MISMATCH: 'The name on this bank account does not match your verified name, so we can’t use it. Use an account in your own name.',
  ACCOUNT_NOT_CONFIRMED: 'The bank could not confirm this account. Check the account number and IFSC, then try again.',
};

const profileUrl = (role: string) => (role === 'LENDER' ? '/lender/profile' : '/borrower/profile');
const last4 = (masked: unknown) => String(masked || '').slice(-4);

async function currentCase(db: DatabaseClient, authUserId: number) {
  return (await db.query(
    `SELECT input_identifier_masked, blind_index, normalized_result FROM verification_cases
      WHERE auth_user_id = $1 AND verification_type = 'BANK_ACCOUNT' AND status = 'VERIFIED' LIMIT 1;`, [authUserId])).rows[0] as any;
}

async function waitingRow(db: DatabaseClient, participantId: string) {
  return (await db.query(`SELECT * FROM bank_account_changes WHERE participant_id = $1 AND status = 'WAITING' LIMIT 1;`, [participantId])).rows[0] as any;
}

const changeJson = (r: any) => ({
  accountMasked: r.new_account_masked as string, ifsc: r.new_ifsc as string,
  requestedAt: new Date(r.requested_at).toISOString(), effectiveAt: new Date(r.effective_at).toISOString(),
});

export async function bankOverview(db: DatabaseClient, participantId: string) {
  const ready = await bankChangesReady(db);
  const inUse = await resolvePayoutAccount(db, participantId);
  if (ready) await alertActivatedBankChanges(db, participantId);
  const w = ready ? await waitingRow(db, participantId) : null;
  return { current: inUse ? { accountMasked: inUse.masked, ifsc: inUse.ifsc } : null, waiting: w ? changeJson(w) : null, canChange: ready && sandboxOutboxAllowed() && !!inUse };
}

export async function requestBankChange(
  db: DatabaseClient, actor: CustomerActor,
  p: { accountNumber: unknown; ifsc: unknown; password?: unknown; twoStepCode?: unknown; consent?: unknown; ipAddress?: string; userAgent?: string }
) {
  if (!(await bankChangesReady(db))) throw new Error('UPDATE_NEEDED: Changing your bank account isn’t available yet. It needs a database update (migration 076).');
  if (!sandboxOutboxAllowed()) throw new Error('BANK_CHECK_UNAVAILABLE: Bank accounts can’t be changed here yet. Contact support.');
  const accountNumber = String(p.accountNumber ?? '').replace(/[\s-]/g, '');
  const ifsc = String(p.ifsc ?? '').trim().toUpperCase();
  if (!/^\d{9,18}$/.test(accountNumber)) throw new Error('INVALID_DETAILS: Enter the full account number (9 to 18 digits).');
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw new Error('INVALID_DETAILS: Enter a valid 11-character IFSC, for example HDFC0001234.');
  if (p.consent !== true) throw new Error('INVALID_DETAILS: Tick the box to let us check this account with the bank.');

  const login = await reauthenticate(db, actor, p, 'BANK_ACCOUNT_CHANGE');
  const pid = login.participantId;
  const status = String((await db.query(`SELECT status FROM participants WHERE id = $1;`, [pid])).rows[0]?.status || '');
  if (!['ACTIVE', 'PENDING_VERIFICATION'].includes(status)) throw new Error('ACCOUNT_NOT_ACTIVE: Your account is on hold. Contact support to change your bank account.');
  const inUse = await resolvePayoutAccount(db, pid);
  const current = await currentCase(db, login.authUserId);
  if (!inUse || !current) throw new Error('BANK_NOT_VERIFIED_YET: You don’t have a verified bank account yet. Add your first one in Identity check (KYC).');
  const legalName = String((await db.query(
    `SELECT full_legal_name FROM identity_records WHERE participant_id = $1 ORDER BY verified_at DESC, id DESC LIMIT 1;`, [pid])).rows[0]?.full_legal_name || '').trim();
  if (!legalName) throw new Error('IDENTITY_NOT_VERIFIED: Finish your identity check first. We match the bank account to your verified name.');
  const blindIndex = SecurityCrypto.generateBlindIndex(accountNumber);
  const masked = `XXXX-XXXX-${accountNumber.slice(-4)}`;
  if (current.blind_index === blindIndex && inUse.ifsc === ifsc) throw new Error('SAME_ACCOUNT: This is already the bank account we use.');

  const assertMayStart = async (c: DatabaseClient) => {
    if (await waitingRow(c, pid)) throw new Error('CHANGE_ALREADY_WAITING: You already have a new bank account waiting. Cancel it first if you want a different one.');
    const n = Number((await c.query(`SELECT COUNT(*)::int AS n FROM bank_account_changes WHERE participant_id = $1 AND requested_at > NOW() - INTERVAL '24 hours';`, [pid])).rows[0]?.n || 0);
    if (n >= MAX_BANK_CHANGES_PER_DAY) throw new Error('TOO_MANY_CHANGES: You have tried to change your bank account too many times today. Try again tomorrow, or contact support.');
  };
  await assertMayStart(db);
  if (!(await ConsentManagementService.isConsentActive(Number(pid), 'BANK_VERIFICATION', db))) {
    await VerificationService.recordConsent({ authUserId: login.authUserId, participantId: Number(pid), purposeCode: 'BANK_VERIFICATION', consentText: BANK_CONSENT_TEXT, ipAddress: p.ipAddress, userAgent: p.userAgent, clientDb: db });
  }

  // live: false on purpose. This screen never makes a live bank call.
  const check = await VerificationProviderRegistry.getBankProvider({ live: false }).verifyBankAccount({ accountNumber, ifscCode: ifsc, declaredName: legalName, authUserId: login.authUserId });
  if (check.status === 'TIMEOUT' || check.status === 'UNAVAILABLE') {
    await auditCustomerChange(db, actor, login.role, 'BANK_ACCOUNT_CHANGE_CHECK_FAILED', 'FAILED', { nextMasked: masked, reason: check.status });
    throw new Error('BANK_CHECK_UNAVAILABLE: The bank did not answer, so we couldn’t check this account. Nothing has changed. Try again later.');
  }
  // Accepted only on a clear match: the provider's own score AND our comparison with the verified name.
  const score = Math.max(0, Math.min(100, Math.round(Number(check.nameMatchScore) || 0)));
  const nameOk = score >= MIN_NAME_SCORE && nameMatchScore(check.registeredAccountName, legalName) >= MIN_NAME_SCORE;
  const refusal = check.status === 'SUCCESS' && nameOk ? null : check.status === 'FAILED' ? 'ACCOUNT_NOT_CONFIRMED' : 'NAME_MISMATCH';
  const { rawResponse: _raw, ...result } = check as any;

  const row = await inTx(db, async (tx) => {
    await tx.query(`SELECT id FROM participants WHERE id = $1 FOR UPDATE;`, [pid]);
    await assertMayStart(tx);
    // The check is on record at once but inactive: it counts as the customer's account only once in use.
    const bankCheck = (await tx.query(
      `INSERT INTO bank_verification_requests (participant_id, account_number_masked, ifsc_code, declared_holder_name, provider_name, provider_reference_id,
         penny_drop_status, penny_drop_utr, registered_account_name, name_match_score, is_active, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, FALSE, CURRENT_TIMESTAMP) RETURNING id;`,
      [pid, masked, ifsc, legalName.slice(0, 200), check.providerName, check.providerReferenceId, refusal === null ? 'SUCCESS' : refusal === 'NAME_MISMATCH' ? 'NAME_MISMATCH' : 'FAILED',
        check.pennyDropUtr || null, String(check.registeredAccountName || '').slice(0, 200), score]
    )).rows[0] as any;
    const r = (await tx.query(
      `INSERT INTO bank_account_changes (participant_id, auth_user_id, status, new_account_masked, new_ifsc, new_blind_index, new_account_encrypted, previous_account_masked, previous_ifsc,
         bank_check_id, check_result, name_match_score, refusal_code, requested_at, effective_at)
       VALUES ($1, $2, $3::varchar, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), CASE WHEN $3::varchar = 'WAITING' THEN NOW() + ($14 || ' hours')::interval END) RETURNING *;`,
      [pid, login.authUserId, refusal === null ? 'WAITING' : 'REFUSED', masked, ifsc, blindIndex, refusal === null ? JSON.stringify(SecurityCrypto.encrypt(accountNumber)) : null,
        inUse.masked, inUse.ifsc, bankCheck.id, JSON.stringify({ ...result, accountNumberMasked: masked, ifscCode: ifsc }), score, refusal, String(BANK_WAIT_HOURS)]
    )).rows[0] as any;
    await auditCustomerChange(tx, actor, login.role, refusal === null ? 'BANK_ACCOUNT_CHANGE_REQUESTED' : 'BANK_ACCOUNT_CHANGE_REFUSED', refusal === null ? 'SUCCESS' : 'DENIED', {
      changeId: r.change_uuid, previousMasked: inUse.masked, nextMasked: masked, ...(refusal === null ? { effectiveAt: r.effective_at } : { reason: refusal }),
    });
    return r;
  });
  if (refusal) throw new Error(`${refusal}: ${REFUSALS[refusal]}`);
  await notify('BANK_CHANGE_REQUESTED', [pid], { entityKey: `bank-change:${row.change_uuid}`, reference: last4(masked), dueDate: formatIndiaDate(row.effective_at, { withTime: true }), actionUrl: profileUrl(login.role) }, db);
  return changeJson(row);
}

export async function cancelBankChange(db: DatabaseClient, actor: CustomerActor): Promise<{ accountMasked: string }> {
  if (!(await bankChangesReady(db))) throw new Error('NOTHING_TO_CANCEL: There is no new bank account waiting.');
  const login = await loadCustomerLogin(db, actor.authUserId);
  const row = await inTx(db, async (tx) => {
    await activateDueBankChanges(tx, login.participantId); // too late to cancel once the wait has ended
    const r = (await tx.query(
      `UPDATE bank_account_changes SET status = 'CANCELLED', cancelled_at = NOW(), new_account_encrypted = NULL WHERE participant_id = $1 AND status = 'WAITING' RETURNING *;`, [login.participantId])).rows[0] as any;
    if (r) await auditCustomerChange(tx, actor, login.role, 'BANK_ACCOUNT_CHANGE_CANCELLED', 'SUCCESS', { changeId: r.change_uuid, nextMasked: r.new_account_masked });
    return r;
  });
  if (!row) throw new Error('NOTHING_TO_CANCEL: There is no new bank account waiting. If its 24 hours have passed, it is already in use.');
  await notify('BANK_CHANGE_CANCELLED', [login.participantId], { entityKey: `bank-change:${row.change_uuid}`, reference: last4(row.new_account_masked), actionUrl: profileUrl(login.role) }, db);
  return { accountMasked: row.new_account_masked };
}

/** Tells customers whose new account is now in use (each change once). Never throws. */
export async function alertActivatedBankChanges(db: DatabaseClient, participantId?: string | null): Promise<number> {
  try {
    const rows = (await db.query(
      `UPDATE bank_account_changes ch SET activation_alerted_at = NOW() FROM auth_users u
        WHERE u.id = ch.auth_user_id AND ch.status = 'ACTIVE' AND ch.activation_alerted_at IS NULL AND ($1::bigint IS NULL OR ch.participant_id = $1::bigint)
        RETURNING ch.change_uuid, ch.participant_id, ch.new_account_masked, u.role;`, [participantId ?? null])).rows as any[];
    for (const r of rows) {
      await notify('BANK_CHANGE_ACTIVE', [r.participant_id], { entityKey: `bank-change:${r.change_uuid}`, reference: last4(r.new_account_masked), actionUrl: profileUrl(r.role) }, db);
    }
    return rows.length;
  } catch {
    return 0;
  }
}

/** Daily: put accounts whose wait has ended into use, and tell those customers. */
export async function runDueBankChanges(db: DatabaseClient): Promise<{ activated: number; alerted: number }> {
  if (!(await bankChangesReady(db))) return { activated: 0, alerted: 0 };
  const activated = (await activateDueBankChanges(db)).length;
  return { activated, alerted: await alertActivatedBankChanges(db) };
}
