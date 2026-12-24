// =============================================================================
// Phase 93: simple patterns for a person to look at. Not a score and not a finding: most have an ordinary explanation.
// Read from existing records each time. The key covers the facts, so a new fact brings the pattern back after a review.
// =============================================================================
import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { inTx, type StaffActor } from '@/lib/staff/tx';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { NEEDS_083, typed } from './registers-http';
import { openCase, suspiciousSchemaReady } from './suspicious-activity';
import { RESTRICTED_AUDIT_ENTITY } from './restricted-audit';

type Db = Pick<DatabaseClient, 'query'>;
export interface Indicator { key: string; title: string; explanation: string; customers: string[] }

const build = (title: string, explanation: string, customers: unknown[], facts: unknown[]): Indicator => {
  const ids = [...new Set(customers.map(String))].sort((a, b) => Number(a) - Number(b));
  return { key: crypto.createHash('sha256').update(JSON.stringify([title, ids, facts.map(String).sort()])).digest('hex'), title, explanation, customers: ids };
};

export async function findIndicators(db: Db): Promise<Indicator[]> {
  const q = async (sql: string) => (await db.query<any>(sql)).rows;
  const [banks, mobiles, changes, loans, payers] = await Promise.all([
    q(`SELECT blind_index, array_agg(DISTINCT participant_id) AS ids FROM verification_cases
        WHERE verification_type = 'BANK_ACCOUNT' AND status = 'VERIFIED' AND blind_index IS NOT NULL AND participant_id IS NOT NULL
        GROUP BY blind_index HAVING COUNT(DISTINCT participant_id) > 1;`),
    q(`WITH numbers AS (
         SELECT id AS pid, RIGHT(regexp_replace(mobile_number, '\\D', '', 'g'), 10) AS m FROM participants WHERE mobile_number IS NOT NULL AND participant_type <> 'EMPLOYEE' AND mobile_source IS DISTINCT FROM 'UNKNOWN'
         UNION SELECT COALESCE(u.participant_id, o.participant_id), RIGHT(regexp_replace(COALESCE(o.step_data->'basicProfile'->>'mobileNumber', o.step_data->>'mobileNumber', ''), '\\D', '', 'g'), 10)
           FROM onboarding_progress o JOIN auth_users u ON u.id = o.auth_user_id)
       SELECT m, array_agg(DISTINCT pid) AS ids FROM numbers WHERE m ~ '^[6-9][0-9]{9}$' AND pid IS NOT NULL GROUP BY m HAVING COUNT(DISTINCT pid) > 1;`),
    q(`SELECT participant_id, COUNT(*)::int AS n, MAX(at) AS last FROM (
         SELECT participant_id, finished_at AS at FROM contact_change_requests WHERE status = 'CONFIRMED'
         UNION ALL SELECT participant_id, requested_at FROM bank_account_changes WHERE status IN ('WAITING', 'ACTIVE')) c
        WHERE at > NOW() - INTERVAL '30 days' GROUP BY participant_id HAVING COUNT(*) >= 3;`),
    q(`SELECT r.id, r.borrower_id FROM borrower_loan_requests r
        WHERE r.submitted_at > NOW() - INTERVAL '90 days' AND EXISTS (
          SELECT 1 FROM (SELECT participant_id, finished_at AS at FROM contact_change_requests WHERE status = 'CONFIRMED'
                         UNION ALL SELECT participant_id, requested_at FROM bank_account_changes WHERE status IN ('WAITING', 'ACTIVE')) c
           WHERE c.participant_id = r.borrower_id AND c.at BETWEEN r.submitted_at - INTERVAL '7 days' AND r.submitted_at);`),
    // Compared by last four digits: the only part of the paying account that is kept. Accounts the customer has used before are expected.
    q(`SELECT c.borrower_id, array_agg(DISTINCT c.id) AS ids FROM p2p_borrower_collections c
        WHERE c.source_account_masked ~ '[0-9]{4}$'
          AND EXISTS (SELECT 1 FROM verification_cases v WHERE v.participant_id = c.borrower_id AND v.verification_type = 'BANK_ACCOUNT' AND v.status = 'VERIFIED' AND v.input_identifier_masked ~ '[0-9]{4}$')
          AND NOT EXISTS (SELECT 1 FROM verification_cases v WHERE v.participant_id = c.borrower_id AND v.verification_type = 'BANK_ACCOUNT' AND RIGHT(v.input_identifier_masked, 4) = RIGHT(c.source_account_masked, 4))
          AND NOT EXISTS (SELECT 1 FROM bank_account_changes b WHERE b.participant_id = c.borrower_id AND RIGHT(c.source_account_masked, 4) IN (RIGHT(b.new_account_masked, 4), RIGHT(b.previous_account_masked, 4)))
        GROUP BY c.borrower_id;`),
  ]);
  return [
    ...banks.map((r) => build('Shared bank account', `${r.ids.length} customers have the same verified bank account.`, r.ids, [r.blind_index])),
    ...mobiles.map((r) => build('Shared mobile number', `${r.ids.length} customers gave the same mobile number.`, r.ids, [r.m])),
    ...changes.map((r) => build('Several contact or bank changes', `This customer changed their contact or bank details ${r.n} times in the last 30 days.`, [r.participant_id], [new Date(r.last).toISOString()])),
    ...loans.map((r) => build('Loan request soon after a change', 'This customer asked for a loan within 7 days of changing their contact or bank details.', [r.borrower_id], [r.id])),
    ...payers.map((r) => build('Repayment from another account', 'A repayment came from an account that does not match any bank account this customer has given.', [r.borrower_id], r.ids)),
  ];
}

/** Patterns nobody has looked at yet. Reviewed ones are taken out before any limit, so they can't crowd out new ones. */
export async function openIndicators(db: Db, perPattern = Infinity): Promise<Indicator[]> {
  const all = await findIndicators(db);
  const seen = new Set((await db.query<any>(`SELECT indicator_key FROM suspicious_indicator_reviews;`)).rows.map((r) => String(r.indicator_key)));
  const shown = new Map<string, number>();
  return all.filter((i) => {
    if (seen.has(i.key)) return false;
    const n = (shown.get(i.title) || 0) + 1;
    shown.set(i.title, n);
    return n <= perPattern;
  });
}

/** A person opens a case, or writes why the pattern is ordinary. */
export async function reviewIndicator(actor: StaffActor, b: any): Promise<string | null> {
  return inTx(async (tx) => {
    if (!(await suspiciousSchemaReady(tx))) throw new Error(NEEDS_083);
    if (b?.outcome !== 'CASE_OPENED' && b?.outcome !== 'NOT_SUSPICIOUS') throw new Error('VALIDATION_ERROR: Choose what to do.');
    const reason = typed(b.reason, 'Write your reason');
    const it = (await openIndicators(tx)).find((i) => i.key === b.key);
    if (!it) throw new Error('RECORD_CHANGED: Someone has already looked at this, or the facts have changed. Refresh the page.');
    const caseId = b.outcome === 'CASE_OPENED' ? await openCase(tx, actor, { source: 'INDICATOR', indicatorKey: it.key, customers: it.customers.slice(0, 20), concern: `${it.title}: ${it.explanation}\n\n${reason}` }) : null;
    await tx.query(`INSERT INTO suspicious_indicator_reviews (indicator_key, outcome, reason, case_id, reviewed_by_user_id) VALUES ($1, $2, $3, $4, $5);`, [it.key, b.outcome, reason, caseId, actor.userId]);
    if (!caseId) await recordAdminAuditEvent({ auth: actor.auth, client: tx, actionType: 'SUSPICIOUS_ACTIVITY_INDICATOR_CLEARED', targetEntityType: RESTRICTED_AUDIT_ENTITY, targetEntityId: it.key.slice(0, 16), ipAddress: actor.ipAddress, userAgent: actor.userAgent });
    return caseId;
  });
}
