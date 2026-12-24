// =============================================================================
// Phase 89B: the one place that answers "which bank account does this customer's money use?".
// Disbursements, lender pay-ins, borrower repayments, lender payouts, refunds and cooling-off
// settlements all resolve it here. The account is the customer's VERIFIED bank check
// (verification_cases). A requested change (bank_account_changes) replaces it only after its waiting
// period: until then the old account keeps being used; from then on the new one is.
// Returns null when there is no verified account with a valid IFSC; callers must refuse to move money.
// =============================================================================
import { blocksSchemaReady } from '@/lib/compliance/account-blocks';
import { maskAccountNumber } from '@/lib/escrow/mask';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export interface PayoutAccount {
  masked: string;
  ifsc: string;
}

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** False until migration 076 is applied: no account changes exist then, so there is nothing to activate. */
export async function bankChangesReady(db: Db): Promise<boolean> {
  return Boolean((await db.query(`SELECT to_regclass('public.bank_account_changes') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

/**
 * Puts changes whose waiting period has ended into use (one customer, or everyone when none is given).
 * One statement, so it is all-or-nothing with or without a surrounding transaction, and it writes the
 * audit event with the change. A suspended, blocked or closed customer's change stays waiting.
 * Returns the ids of the changes now in use.
 */
export async function activateDueBankChanges(db: Db, participantId?: string | number | bigint | null): Promise<string[]> {
  if (!(await bankChangesReady(db))) return [];
  const one = participantId === undefined || participantId === null ? null : String(participantId);
  const notBlocked = (await blocksSchemaReady(db as any))
    ? `AND NOT EXISTS (SELECT 1 FROM customer_account_blocks k WHERE k.participant_id = ch.participant_id AND k.status = 'ACTIVE')` : '';
  const r = await db.query(
    `WITH due AS (
       SELECT ch.* FROM bank_account_changes ch
         JOIN participants p ON p.id = ch.participant_id
         JOIN auth_users u ON u.id = ch.auth_user_id
        WHERE ch.status = 'WAITING' AND ch.effective_at <= CURRENT_TIMESTAMP
          AND ($1::bigint IS NULL OR ch.participant_id = $1::bigint)
          AND p.status IN ('ACTIVE', 'PENDING_VERIFICATION') AND u.status = 'ACTIVE' ${notBlocked}
        FOR UPDATE OF ch
     ), used AS (
       UPDATE verification_cases v
          SET provider_name = COALESCE(due.check_result->>'providerName', v.provider_name),
              provider_reference = due.check_result->>'providerReferenceId',
              input_identifier_masked = due.new_account_masked, blind_index = due.new_blind_index,
              encrypted_data = due.new_account_encrypted, match_score = due.name_match_score,
              normalized_result = due.check_result, error_code = NULL,
              is_simulated = COALESCE((due.check_result->>'isSimulated')::boolean, TRUE),
              updated_at = CURRENT_TIMESTAMP, completed_at = CURRENT_TIMESTAMP
         FROM due
        WHERE v.auth_user_id = due.auth_user_id AND v.verification_type = 'BANK_ACCOUNT' AND v.status = 'VERIFIED'
       RETURNING due.id AS change_id
     ), checks AS (
       UPDATE bank_verification_requests b SET is_active = (b.id = due.bank_check_id)
         FROM due JOIN used ON used.change_id = due.id
        WHERE b.participant_id = due.participant_id
       RETURNING b.id
     ), audited AS (
       INSERT INTO auth_audit_events (event_type, auth_user_id, actor_role, outcome, details_json)
       SELECT 'BANK_ACCOUNT_CHANGED', due.auth_user_id, 'SYSTEM', 'SUCCESS',
              jsonb_build_object('changeId', due.change_uuid, 'previousMasked', due.previous_account_masked, 'nextMasked', due.new_account_masked,
                                 'requestedAt', due.requested_at, 'effectiveAt', due.effective_at)
         FROM due JOIN used ON used.change_id = due.id
       RETURNING id
     )
     UPDATE bank_account_changes ch SET status = 'ACTIVE', activated_at = CURRENT_TIMESTAMP, new_account_encrypted = NULL
       FROM used WHERE ch.id = used.change_id
     RETURNING ch.id;`,
    [one]
  );
  return r.rows.map((x) => String(x.id));
}

/** The verified account this customer's money uses right now, or null. */
export async function resolvePayoutAccount(db: Db, participantId: string | number | bigint): Promise<PayoutAccount | null> {
  await activateDueBankChanges(db, participantId);
  const b = (await db.query(
    `SELECT input_identifier_masked, normalized_result FROM verification_cases
      WHERE participant_id = $1 AND verification_type = 'BANK_ACCOUNT' AND status = 'VERIFIED' ORDER BY updated_at DESC LIMIT 1;`,
    [String(participantId)]
  )).rows[0];
  const nr = typeof b?.normalized_result === 'string' ? JSON.parse(b.normalized_result) : b?.normalized_result || {};
  const ifsc = String(nr.ifscCode || '').toUpperCase();
  if (!b || !IFSC_RE.test(ifsc)) return null;
  return { masked: maskAccountNumber(b.input_identifier_masked), ifsc };
}
