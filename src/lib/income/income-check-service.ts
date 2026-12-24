// =============================================================================
// Phase 90: the staff income check, done by two people.
//   1. A maker opens the borrower's uploaded documents and records the monthly income found in them: the
//      amount, what it is based on, the period covered, which documents, and a note in their own words.
//   2. A different checker opens the same documents and confirms the figure or returns it with a reason.
// Only a confirmed check makes an income "checked". The policy check is then run again with that figure by
// the existing assessment service. Records are append-only (migration 077) and every step writes an audit
// event in the same transaction. The borrower's own declared figure is never overwritten.
// =============================================================================

import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import type { AuthContext, UserRole } from '@/lib/auth/rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { HAS_STORED_FILE_SQL } from '@/lib/documents/upload-errors';
import { indiaDate } from '@/lib/time/india-date';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { UnderwritingService } from '@/lib/underwriting/service';
import { INCOME_BASIS_LABEL, INCOME_READY_SQL, INCOME_SCHEMA_MISSING, INCOME_SOURCES, declaredChange, loadIncomeState, type IncomeBasis, type IncomeSource } from './income-state';

/** The same people who review loan requests: PERFORM_UNDERWRITING_REVIEW as maker, the underwriting checkers as checker. */
export const INCOME_MAKER_ROLES: UserRole[] = ['ADMIN', 'OPERATIONS', 'UNDERWRITER'];
export const INCOME_CHECKER_ROLES: UserRole[] = ['ADMIN', 'OPERATIONS_CHECKER', 'UNDERWRITER'];
export const MIN_INCOME_NOTE = 10;
/** Above this a monthly income is almost certainly a typing slip (₹1 crore a month). */
export const MAX_MONTHLY_INCOME_PAISE = 1_000_000_000n;

/** Document types that can show an income, and the one each basis needs. */
export const INCOME_DOCUMENT_TYPES = ['SALARY_SLIP', 'BANK_STATEMENT', 'ITR_V'] as const;
export const DOCUMENT_FOR_BASIS: Record<IncomeBasis, (typeof INCOME_DOCUMENT_TYPES)[number]> = {
  PAYSLIPS: 'SALARY_SLIP', BANK_STATEMENT: 'BANK_STATEMENT', ITR_FORM16: 'ITR_V',
};
const DOCUMENT_WORD: Record<IncomeBasis, string> = { PAYSLIPS: 'payslip', BANK_STATEMENT: 'bank statement', ITR_FORM16: 'income tax return or Form 16' };

/** Requests whose decision is still to come: they pick up the new policy check. */
const OPEN_REQUEST_STATUSES = ['DRAFT', 'READY_FOR_SUBMISSION', 'SUBMITTED', 'RESUBMITTED', 'UNDER_OPERATIONS_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'RETURNED_TO_BORROWER'];

export interface StaffActor { auth: AuthContext; userId: number; ipAddress?: string; userAgent?: string }

export async function inTx<T>(fn: (c: DatabaseClient) => Promise<T>, db?: DatabaseClient): Promise<T> {
  if (db) return fn(db);
  const client = await PostgresConnectionManager.getClient();
  if (client.withTransaction) return client.withTransaction(fn);
  await client.query('BEGIN;');
  try { const r = await fn(client); await client.query('COMMIT;'); return r; }
  catch (e) { await client.query('ROLLBACK;').catch(() => {}); throw e; }
}

export async function incomeSchemaReady(db: DatabaseClient): Promise<boolean> {
  return Boolean((await db.query(`SELECT ${INCOME_READY_SQL} AS ok;`)).rows[0]?.ok);
}

function requireNote(v: unknown, what: string): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < MIN_INCOME_NOTE) throw new Error(`VALIDATION_ERROR: ${what} (at least ${MIN_INCOME_NOTE} characters).`);
  return s.slice(0, 2000);
}

function requireDate(v: unknown, what: string): string {
  const s = String(v ?? '').trim();
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  if (!ok) throw new Error(`VALIDATION_ERROR: Enter the ${what} date of the period the documents cover.`);
  return s;
}

/** Documents this person has actually opened (downloads granted, from the access log). */
export async function openedDocumentIds(db: DatabaseClient, userId: number, participantId: string): Promise<Set<string>> {
  if (!(await db.query(`SELECT to_regclass('public.kyc_document_access_log') IS NOT NULL AS ok;`)).rows[0]?.ok) return new Set();
  const rows = (await db.query(
    `SELECT DISTINCT document_id FROM kyc_document_access_log
      WHERE accessed_by_user_id = $1 AND participant_id = $2 AND action = 'DOWNLOAD' AND outcome = 'GRANTED';`, [userId, participantId])).rows;
  return new Set(rows.map((r) => String(r.document_id)));
}

/** The borrower's uploaded files, with what an income check needs to know about each. */
export async function reviewDocuments(db: DatabaseClient, userId: number, participantId: string) {
  const [docs, opened] = await Promise.all([
    db.query(
      `SELECT id, document_type, file_name, malware_scan_status, created_at, ${HAS_STORED_FILE_SQL} FROM kyc_documents kd
        WHERE participant_id = $1 ORDER BY created_at DESC LIMIT 100;`, [participantId]),
    openedDocumentIds(db, userId, participantId),
  ]);
  return docs.rows.map((d) => ({
    id: String(d.id), type: String(d.document_type), fileName: d.file_name as string, uploadedAt: d.created_at ? new Date(d.created_at).toISOString() : null,
    scanStatus: d.malware_scan_status as string, hasStoredFile: Boolean(d.has_stored_file),
    showsIncome: (INCOME_DOCUMENT_TYPES as readonly string[]).includes(d.document_type), openedByYou: opened.has(String(d.id)),
  }));
}

async function requireOpened(db: DatabaseClient, userId: number, participantId: string, ids: string[]) {
  const opened = await openedDocumentIds(db, userId, participantId);
  const missing = ids.filter((d) => !opened.has(d));
  if (missing.length) {
    throw new Error(`DOCUMENTS_NOT_OPENED: Open ${missing.length === 1 ? 'the document' : `all ${ids.length} documents`} first. ${missing.length} of ${ids.length} not opened by you yet.`);
  }
}

export interface RecordIncomeCheckInput {
  /** The loan request being reviewed, or the borrower's customer number when there is no request yet. */
  loanRequestId?: unknown; participantId?: unknown; basis: unknown; monthlyIncomePaise: unknown; periodFrom: unknown; periodTo: unknown; documentIds: unknown; note: unknown;
  source?: IncomeSource;
}

/** DRAFT limits, to be approved by the Board with the 180-day validity: how much time documents cover and how recent they are. */
const PERIOD_RULE: Record<IncomeBasis, { minDays: number; minWords: string; maxAgeDays: number; ageWords: string }> = {
  PAYSLIPS: { minDays: 28, minWords: 'one full month', maxAgeDays: 90, ageWords: '90 days' },
  BANK_STATEMENT: { minDays: 28, minWords: 'one full month', maxAgeDays: 90, ageWords: '90 days' },
  ITR_FORM16: { minDays: 300, minWords: 'most of a tax year', maxAgeDays: 730, ageWords: 'two years' },
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** How the stored words read on screens. */
const STATUS_WORD: Record<string, string> = { PENDING_CHECKER: 'PENDING_CHECK', APPROVED: 'CONFIRMED', REJECTED: 'RETURNED' };

export class IncomeCheckService {
  /** Maker step. */
  static async record(input: RecordIncomeCheckInput, actor: StaffActor, client?: DatabaseClient) {
    if (!INCOME_MAKER_ROLES.includes(actor.auth.role)) throw new Error(`Unauthorized: Role '${actor.auth.role}' cannot record an income check.`);
    const source: IncomeSource = input.source ?? 'STAFF_DOCUMENT_CHECK';
    if (!INCOME_SOURCES[source]?.available) throw new Error('VALIDATION_ERROR: This income source is not connected.');
    const loanRequestId = String(input.loanRequestId ?? '').trim();
    const byParticipant = loanRequestId ? '' : String(input.participantId ?? '').trim();
    if (loanRequestId ? !/^[0-9a-f-]{36}$/i.test(loanRequestId) : !/^\d{1,18}$/.test(byParticipant)) throw new Error('VALIDATION_ERROR: Open the borrower or loan request this income check is for.');
    const basis = String(input.basis ?? '').toUpperCase() as IncomeBasis;
    if (!INCOME_BASIS_LABEL[basis]) throw new Error('VALIDATION_ERROR: Choose what the income is based on.');
    const raw = String(input.monthlyIncomePaise ?? '').trim();
    if (!/^\d{1,15}$/.test(raw) || BigInt(raw) <= 0n) throw new Error('VALIDATION_ERROR: Enter the monthly income you found, in rupees.');
    const income = BigInt(raw);
    if (income > MAX_MONTHLY_INCOME_PAISE) throw new Error('VALIDATION_ERROR: Check the monthly income: it is more than ₹1 crore a month.');
    const periodFrom = requireDate(input.periodFrom, 'first');
    const periodTo = requireDate(input.periodTo, 'last');
    const today = istBusinessDate();
    if (periodTo < periodFrom) throw new Error('VALIDATION_ERROR: The period must end on or after the day it starts.');
    if (periodTo > today) throw new Error('VALIDATION_ERROR: The period cannot end in the future.');
    const rule = PERIOD_RULE[basis];
    if (daysBetween(periodFrom, periodTo) + 1 < rule.minDays) throw new Error(`VALIDATION_ERROR: The documents must cover at least ${rule.minWords}.`);
    if (daysBetween(periodTo, today) > rule.maxAgeDays) throw new Error(`VALIDATION_ERROR: These documents are too old. The period must have ended in the last ${rule.ageWords}.`);
    const ids = Array.isArray(input.documentIds) ? [...new Set(input.documentIds.map((d) => String(d).trim().toLowerCase()))] : [];
    if (ids.length === 0 || ids.length > 10 || ids.some((d) => !/^[0-9a-f-]{36}$/.test(d))) throw new Error('VALIDATION_ERROR: Choose the documents you used (1 to 10).');
    const note = requireNote(input.note, 'Write what you saw in the documents, in your own words');

    return inTx(async (tx) => {
      if (!(await incomeSchemaReady(tx))) throw new Error(`INCOME_SCHEMA_MISSING: ${INCOME_SCHEMA_MISSING}`);
      const lr = loanRequestId
        ? (await tx.query(
            `SELECT lr.auth_user_id, COALESCE(lr.borrower_id, u.participant_id) AS participant_id
               FROM borrower_loan_requests lr JOIN auth_users u ON u.id = lr.auth_user_id WHERE lr.id = $1;`, [loanRequestId])).rows[0]
        : (await tx.query(
            `SELECT u.id AS auth_user_id, p.id AS participant_id FROM participants p JOIN auth_users u ON u.participant_id = p.id
              WHERE p.id = $1 AND p.participant_type = 'BORROWER' ORDER BY u.id LIMIT 1;`, [byParticipant])).rows[0];
      if (!lr || !lr.participant_id) throw new Error('LOAN_REQUEST_NOT_FOUND: That borrower or loan request was not found.');
      if (Number(lr.auth_user_id) === actor.userId) throw new Error('INCOME_CHECK_OWN_RECORD: You cannot check your own income.');
      const participantId = String(lr.participant_id);
      // One writer per borrower, so versions stay in order.
      await tx.query(`SELECT id FROM participants WHERE id = $1 FOR UPDATE;`, [participantId]);
      const docs = (await tx.query(
        `SELECT id, participant_id, document_type, file_name, file_hash_sha256, malware_scan_status, ${HAS_STORED_FILE_SQL}
           FROM kyc_documents kd WHERE id = ANY($1::uuid[]) AND participant_id = $2;`, [ids, participantId])).rows;
      if (docs.length !== ids.length) throw new Error('VALIDATION_ERROR: Choose only documents this borrower uploaded.');
      if (docs.some((d) => !(INCOME_DOCUMENT_TYPES as readonly string[]).includes(d.document_type))) throw new Error('VALIDATION_ERROR: Choose payslips, bank statements or income tax documents only.');
      if (docs.some((d) => !d.has_stored_file || ['INFECTED', 'QUARANTINED'].includes(d.malware_scan_status))) throw new Error('VALIDATION_ERROR: One of these files is not available to open. Ask the borrower to upload it again.');
      if (!docs.some((d) => d.document_type === DOCUMENT_FOR_BASIS[basis])) throw new Error(`VALIDATION_ERROR: Choose at least one ${DOCUMENT_WORD[basis]} from the documents.`);
      await requireOpened(tx, actor.userId, participantId, ids);

      const last = (await tx.query(`SELECT version, status, before_evidence_rules AS older FROM income_verification_reviews WHERE participant_id = $1 ORDER BY version DESC LIMIT 1;`, [participantId])).rows[0];
      if (last?.status === 'PENDING_CHECKER' && !last.older) throw new Error('INCOME_CHECK_ALREADY_PENDING: An income check for this borrower is already waiting for a checker.');
      const state = await loadIncomeState(tx, participantId);
      const row = (await tx.query(
        `INSERT INTO income_verification_reviews (participant_id, loan_request_id, version, source, basis, verified_monthly_income_paise, period_from, period_to, evidence, declared_snapshot,
                                    maker_auth_user_id, maker_role, maker_note, verification_method, document_id, financial_profile_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9::jsonb, $10::jsonb, $11, $12, $13, $14, $15,
                 (SELECT id FROM borrower_financial_profiles WHERE auth_user_id = $16 ORDER BY updated_at DESC LIMIT 1)) RETURNING id, version;`,
        [participantId, loanRequestId || null, Number(last?.version || 0) + 1, source, basis, income.toString(), periodFrom, periodTo,
          JSON.stringify(docs.map((d) => ({ documentId: String(d.id), type: d.document_type, fileName: d.file_name, sha256: d.file_hash_sha256 }))),
          JSON.stringify(state!.declared), actor.userId, actor.auth.role, note,
          basis === 'BANK_STATEMENT' ? 'BANK_STATEMENT_VERIFIED' : 'DOCUMENT_VERIFIED', String(docs.find((d) => d.document_type === DOCUMENT_FOR_BASIS[basis])!.id), lr.auth_user_id])).rows[0];
      await recordAdminAuditEvent({
        auth: actor.auth, actionType: 'INCOME_CHECK_RECORDED', targetEntityType: 'INCOME_CHECK', targetEntityId: String(row.id),
        ipAddress: actor.ipAddress, userAgent: actor.userAgent, client: tx,
        details: { participantId, loanRequestId: loanRequestId || null, version: Number(row.version), basis, monthlyIncomePaise: income.toString(), declaredPaise: state!.declaredPaise?.toString() ?? null, periodFrom, periodTo, documentIds: ids },
      });
      return { id: String(row.id), version: Number(row.version), participantId };
    }, client);
  }

  /** Checker step: confirm the figure or return it. */
  static async decide(input: { checkId: unknown; decision: unknown; note: unknown }, actor: StaffActor, client?: DatabaseClient) {
    if (!INCOME_CHECKER_ROLES.includes(actor.auth.role)) throw new Error(`Unauthorized: Role '${actor.auth.role}' cannot confirm an income check.`);
    const checkId = String(input.checkId ?? '').trim();
    if (!/^\d+$/.test(checkId)) throw new Error('VALIDATION_ERROR: Choose an income check.');
    const decision = String(input.decision ?? '').toUpperCase();
    if (decision !== 'CONFIRM' && decision !== 'RETURN') throw new Error('VALIDATION_ERROR: Choose confirm or return.');
    const note = requireNote(input.note, 'Write your reason in your own words');

    return inTx(async (tx) => {
      if (!(await incomeSchemaReady(tx))) throw new Error(`INCOME_SCHEMA_MISSING: ${INCOME_SCHEMA_MISSING}`);
      const c = (await tx.query(`SELECT r.*, r.verified_monthly_income_paise AS monthly_income_paise, r.maker_auth_user_id AS maker_user_id FROM income_verification_reviews r WHERE id = $1 FOR UPDATE;`, [checkId])).rows[0];
      if (!c) throw new Error('INCOME_CHECK_NOT_FOUND: That income check was not found.');
      if (c.status !== 'PENDING_CHECKER') throw new Error('INCOME_CHECK_ALREADY_DECIDED: Someone has already decided this income check. Refresh the page.');
      if (Number(c.maker_user_id) === actor.userId) throw new Error('INCOME_CHECK_SAME_PERSON: You recorded this income, so a different person must check it.');
      const participantId = String(c.participant_id);
      const owner = (await tx.query(`SELECT id FROM auth_users WHERE participant_id = $1;`, [participantId])).rows;
      if (owner.some((u) => Number(u.id) === actor.userId)) throw new Error('INCOME_CHECK_OWN_RECORD: You cannot check your own income.');
      const evidence: Array<{ documentId: string }> = typeof c.evidence === 'string' ? JSON.parse(c.evidence) : c.evidence || [];
      const confirm = decision === 'CONFIRM';
      if (confirm && c.before_evidence_rules) throw new Error('INCOME_CHECK_TOO_OLD: This was recorded before the documents and period were kept with it. Return it and record it again.');
      if (confirm) {
        await requireOpened(tx, actor.userId, participantId, evidence.map((e) => String(e.documentId)));
        const state = await loadIncomeState(tx, participantId);
        const snap = typeof c.declared_snapshot === 'string' ? JSON.parse(c.declared_snapshot) : c.declared_snapshot;
        if (declaredChange(snap, state!.declared)) {
          throw new Error('INCOME_DECLARATION_CHANGED: The borrower changed their income or work details after this was recorded. Return it so it can be checked again.');
        }
      }
      await tx.query(
        `UPDATE income_verification_reviews SET status = $2, checker_auth_user_id = $3, checker_role = $4, checker_note = $5, decided_at = NOW(), updated_at = NOW() WHERE id = $1 AND status = 'PENDING_CHECKER';`,
        [checkId, confirm ? 'APPROVED' : 'REJECTED', actor.userId, actor.auth.role, note]);
      let assessmentId: string | null = null;
      if (confirm) {
        await tx.query(`UPDATE borrower_profiles SET verified_monthly_income_paise = $2 WHERE participant_id = $1;`, [participantId, String(c.monthly_income_paise)]);
        for (const u of owner) {
          await tx.query(`UPDATE borrower_financial_profiles SET income_verification_status = $2 WHERE auth_user_id = $1;`,
            [u.id, c.basis === 'BANK_STATEMENT' ? 'BANK_STATEMENT_VERIFIED' : 'DOCUMENT_VERIFIED']);
          assessmentId = (await this.rerunPolicyCheck(tx, Number(u.id), actor.userId)) ?? assessmentId;
        }
      }
      await recordAdminAuditEvent({
        auth: actor.auth, actionType: confirm ? 'INCOME_CHECK_CONFIRMED' : 'INCOME_CHECK_RETURNED', targetEntityType: 'INCOME_CHECK', targetEntityId: checkId,
        ipAddress: actor.ipAddress, userAgent: actor.userAgent, client: tx,
        details: { participantId, version: Number(c.version), basis: c.basis, monthlyIncomePaise: String(c.monthly_income_paise), makerUserId: Number(c.maker_user_id), policyCheckId: assessmentId },
      });
      return { id: checkId, participantId, status: confirm ? 'CONFIRMED' : 'RETURNED', assessmentId };
    }, client);
  }

  /** The existing policy check, run again with the checked figure; requests still being reviewed point to the new result. */
  private static async rerunPolicyCheck(tx: DatabaseClient, authUserId: number, actorUserId: number): Promise<string | null> {
    const a = (await tx.query(
      `SELECT application_id FROM underwriting_assessments WHERE auth_user_id = $1 AND is_latest = TRUE ORDER BY created_at DESC LIMIT 1;`, [authUserId])).rows[0];
    if (!a || !(await UnderwritingService.getFinancialProfile(authUserId, tx))) return null;
    // The borrower certifies their loans on other P2P platforms when they send the request, after the first policy check:
    // the new check uses that declaration, not the "not declared yet" copied before it.
    await tx.query(
      `UPDATE underwriting_applications ua SET p2p_declaration_status = fp.p2p_borrowing_declaration_status, declared_other_p2p_outstanding_paise = fp.declared_other_p2p_outstanding_paise,
              p2p_cross_platform_verified = (fp.p2p_borrowing_declaration_status = 'CERTIFIED_BY_BORROWER')
         FROM borrower_financial_profiles fp WHERE fp.auth_user_id = $2 AND ua.id = $1;`, [a.application_id, authUserId]);
    const next = await UnderwritingService.reassessApplication(String(a.application_id), actorUserId, 'Income checked by staff from documents', tx);
    await tx.query(
      `UPDATE borrower_loan_requests SET underwriting_assessment_id = $1, underwriting_application_id = $2, updated_at = CURRENT_TIMESTAMP
        WHERE auth_user_id = $3 AND status = ANY($4::text[]);`, [next.id, a.application_id, authUserId, OPEN_REQUEST_STATUSES]);
    return String(next.id);
  }

  /**
   * After the borrower saves income or work details: if they no longer match what was checked, the check is marked
   * out of date for good. The checked figure itself stays on record unchanged; it just stops counting as checked.
   */
  static async markOutOfDateIfChanged(db: DatabaseClient, participantId: string | null, by: { authUserId: number | null }): Promise<boolean> {
    if (!participantId) return false;
    const state = await loadIncomeState(db, participantId);
    if (!state?.schemaReady || !state.check || !state.outOfDate || state.outOfDate === 'TOO_OLD') return false;
    const r = await db.query(
      `UPDATE income_verification_reviews SET out_of_date_at = NOW(), out_of_date_reason = $2, updated_at = NOW() WHERE id = $1 AND out_of_date_at IS NULL RETURNING id;`, [state.check.id, state.outOfDate]);
    if (r.rows.length === 0) return false;
    await db.query(`UPDATE borrower_profiles SET verified_monthly_income_paise = NULL WHERE participant_id = $1;`, [participantId]);
    await db.query(
      `UPDATE borrower_financial_profiles SET income_verification_status = 'SELF_DECLARED' WHERE auth_user_id IN (SELECT id FROM auth_users WHERE participant_id = $1);`, [participantId]);
    await recordAdminAuditEvent({
      auth: { isAuthenticated: true, role: 'BORROWER', authUserId: by.authUserId ?? undefined, userId: by.authUserId ? String(by.authUserId) : undefined } as AuthContext,
      actionType: 'INCOME_CHECK_OUT_OF_DATE', targetEntityType: 'INCOME_CHECK', targetEntityId: state.check.id, client: db,
      details: { participantId, reason: state.outOfDate, checkedPaise: state.check.monthlyIncomePaise.toString(), declaredPaise: state.declaredPaise?.toString() ?? null },
    });
    return true;
  }

  /** Every income check for a borrower, newest first, with the people's display names. */
  static async history(db: DatabaseClient, participantId: string) {
    if (!(await incomeSchemaReady(db))) return [];
    const rows = (await db.query(
      `SELECT c.*, m.display_name AS maker_name, k.display_name AS checker_name FROM income_verification_reviews c
         LEFT JOIN auth_users m ON m.id = c.maker_auth_user_id LEFT JOIN auth_users k ON k.id = c.checker_auth_user_id
        WHERE c.participant_id = $1 ORDER BY c.version DESC LIMIT 50;`, [participantId])).rows;
    return rows.map((c) => ({
      id: String(c.id), version: Number(c.version), status: STATUS_WORD[String(c.status)] || String(c.status), beforeEvidenceRules: Boolean(c.before_evidence_rules), source: c.source as IncomeSource,
      basis: c.basis as IncomeBasis, basisLabel: INCOME_BASIS_LABEL[c.basis as IncomeBasis] || (c.verification_method === 'BANK_STATEMENT_VERIFIED' ? 'Bank statement' : 'Documents'), monthlyIncomePaise: String(c.verified_monthly_income_paise),
      periodFrom: indiaDate(c.period_from), periodTo: indiaDate(c.period_to),
      documents: (typeof c.evidence === 'string' ? JSON.parse(c.evidence) : c.evidence || []) as Array<{ documentId: string; type: string; fileName: string }>,
      makerUserId: Number(c.maker_auth_user_id), makerName: c.maker_name || null, makerRole: c.maker_role, makerNote: c.maker_note, recordedAt: new Date(c.created_at).toISOString(),
      checkerUserId: c.checker_auth_user_id === null ? null : Number(c.checker_auth_user_id), checkerName: c.checker_name || null, checkerRole: c.checker_role || null,
      checkerNote: c.checker_note || null, decidedAt: c.decided_at ? new Date(c.decided_at).toISOString() : null,
      outOfDateAt: c.out_of_date_at ? new Date(c.out_of_date_at).toISOString() : null, outOfDateReason: c.out_of_date_reason || null,
    }));
  }
}
