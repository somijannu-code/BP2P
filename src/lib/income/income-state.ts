// =============================================================================
// Phase 90: is a borrower's income checked, and at what figure?
// One answer for every reader (policy check, loan formation, staff screens, listings). An income counts as
// checked only when a confirmed two-person income check stands behind it (income_verification_reviews, migrations 072 and 077).
// A figure in borrower_profiles.verified_monthly_income_paise proves nothing by itself.
// =============================================================================

import { indiaDate } from '@/lib/time/india-date';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import type { IncomeVerificationStatus } from '@/lib/underwriting/types';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

/**
 * Where a checked income comes from. Only the staff document check exists. A consent-based bank-data provider
 * (Account Aggregator) would be added here as another source writing the same record; nothing calls one today.
 */
export type IncomeSource = 'STAFF_DOCUMENT_CHECK' | 'ACCOUNT_AGGREGATOR';
export const INCOME_SOURCES: Record<IncomeSource, { available: boolean; label: string }> = {
  STAFF_DOCUMENT_CHECK: { available: true, label: 'Checked by Bankscart from documents' },
  ACCOUNT_AGGREGATOR: { available: false, label: 'Bank data shared with the borrower\u2019s consent (not connected)' },
};

export type IncomeBasis = 'PAYSLIPS' | 'BANK_STATEMENT' | 'ITR_FORM16';
export const INCOME_BASIS_LABEL: Record<IncomeBasis, string> = {
  PAYSLIPS: 'Payslips',
  BANK_STATEMENT: 'Bank statement',
  ITR_FORM16: 'Income tax return or Form 16',
};

/** A confirmed check is used for this many days. Draft internal policy, awaiting Board approval. */
export const INCOME_CHECK_VALID_DAYS = 180;
export const INCOME_SCHEMA_MISSING = 'Income checks need a database update (migration 077).';

/** True once migration 077 has added the evidence to the income reviews. */
export const INCOME_READY_SQL = `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'income_verification_reviews' AND column_name = 'evidence')`;

export type OutOfDateReason = 'DECLARED_INCOME_CHANGED' | 'EMPLOYER_CHANGED' | 'TOO_OLD';
export const OUT_OF_DATE_LABEL: Record<OutOfDateReason, string> = {
  DECLARED_INCOME_CHANGED: 'the borrower changed the income they declared',
  EMPLOYER_CHANGED: 'the borrower changed their employer or type of work',
  TOO_OLD: `the check is more than ${INCOME_CHECK_VALID_DAYS} days old`,
};

/** What the borrower has declared, from both places they can type it (the profile page and the loan application). */
export interface DeclaredSnapshot {
  applicationIncomePaise: string | null;
  applicationEmployer: string | null;
  applicationWork: string | null;
  profileIncomePaise: string | null;
  profileEmployer: string | null;
  profileWork: string | null;
}

export interface ConfirmedCheck {
  id: string;
  version: number;
  source: IncomeSource;
  basis: IncomeBasis;
  monthlyIncomePaise: bigint;
  periodFrom: string;
  periodTo: string;
  decidedOn: string;
  validUntil: string;
}

export interface IncomeState {
  participantId: string;
  schemaReady: boolean;
  declaredPaise: bigint | null;
  declared: DeclaredSnapshot;
  /** True only for a confirmed check that is still current. */
  verified: boolean;
  verifiedPaise: bigint | null;
  verificationStatus: IncomeVerificationStatus;
  /** Latest confirmed check, current or not. */
  check: ConfirmedCheck | null;
  outOfDate: OutOfDateReason | null;
}

const EMPTY_DECLARED: DeclaredSnapshot = {
  applicationIncomePaise: null, applicationEmployer: null, applicationWork: null,
  profileIncomePaise: null, profileEmployer: null, profileWork: null,
};

const text = (v: unknown): string | null => {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return s || null;
};
/** The two forms use different words for the same kind of work. */
const work = (v: unknown): string | null => {
  const s = text(v);
  return s === 'self_employed_professional' ? 'self_employed' : s;
};
const amount = (v: unknown): string | null => (v === null || v === undefined || BigInt(v as any) <= 0n ? null : String(BigInt(v as any)));

/** Same source: any difference counts. A source that was empty then: only a value that disagrees with the other source counts. */
function differs(now: string | null, before: string | null, otherBefore: string | null): boolean {
  if (before !== null) return now !== before;
  return now !== null && now !== otherBefore;
}

export function declaredChange(before: DeclaredSnapshot, now: DeclaredSnapshot): OutOfDateReason | null {
  if (differs(now.applicationIncomePaise, before.applicationIncomePaise, before.profileIncomePaise)
    || differs(now.profileIncomePaise, before.profileIncomePaise, before.applicationIncomePaise)) return 'DECLARED_INCOME_CHANGED';
  if (differs(now.applicationEmployer, before.applicationEmployer, before.profileEmployer)
    || differs(now.profileEmployer, before.profileEmployer, before.applicationEmployer)
    || differs(now.applicationWork, before.applicationWork, before.profileWork)
    || differs(now.profileWork, before.profileWork, before.applicationWork)) return 'EMPLOYER_CHANGED';
  return null;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const statusFor = (basis: IncomeBasis): IncomeVerificationStatus => (basis === 'BANK_STATEMENT' ? 'BANK_STATEMENT_VERIFIED' : 'DOCUMENT_VERIFIED');

/** Income states for many borrowers in two reads. Works before migration 077 too (nothing is checked then). */
export async function loadIncomeStates(db: Db, participantIds: Array<string | number | bigint>, today = istBusinessDate()): Promise<Map<string, IncomeState>> {
  const ids = [...new Set(participantIds.map((x) => String(x)).filter((x) => /^\d+$/.test(x)))];
  const out = new Map<string, IncomeState>();
  if (ids.length === 0) return out;
  const rows = (await db.query(
    `SELECT p.id, bp.declared_monthly_income_paise, bp.employer_name AS profile_employer, bp.employment_type AS profile_work,
            fp.net_monthly_income_paise, fp.employer_name AS application_employer, fp.employment_type AS application_work,
            ${INCOME_READY_SQL} AS ready
       FROM participants p
       LEFT JOIN borrower_profiles bp ON bp.participant_id = p.id
       LEFT JOIN LATERAL (
         SELECT f.net_monthly_income_paise, f.employer_name, f.employment_type
           FROM borrower_financial_profiles f JOIN auth_users u ON u.id = f.auth_user_id
          WHERE COALESCE(u.participant_id, f.participant_id) = p.id ORDER BY f.updated_at DESC LIMIT 1) fp ON TRUE
      WHERE p.id = ANY($1::bigint[]);`, [ids])).rows;
  const ready = Boolean(rows[0]?.ready);
  const checks = ready
    ? (await db.query(
        `SELECT DISTINCT ON (participant_id) id, participant_id, version, source, basis, verified_monthly_income_paise AS monthly_income_paise, period_from, period_to,
                declared_snapshot, decided_at, out_of_date_at, out_of_date_reason
           FROM income_verification_reviews WHERE participant_id = ANY($1::bigint[]) AND status = 'APPROVED' AND NOT before_evidence_rules
          ORDER BY participant_id, version DESC;`, [ids])).rows
    : [];
  const byParticipant = new Map(checks.map((c) => [String(c.participant_id), c]));
  for (const r of rows) {
    const id = String(r.id);
    const declared: DeclaredSnapshot = {
      applicationIncomePaise: amount(r.net_monthly_income_paise),
      applicationEmployer: text(r.application_employer),
      applicationWork: work(r.application_work),
      profileIncomePaise: amount(r.declared_monthly_income_paise),
      profileEmployer: text(r.profile_employer),
      profileWork: work(r.profile_work),
    };
    const declaredRaw = declared.applicationIncomePaise ?? declared.profileIncomePaise;
    const declaredPaise = declaredRaw === null ? null : BigInt(declaredRaw);
    const c = byParticipant.get(id);
    let check: ConfirmedCheck | null = null;
    let outOfDate: OutOfDateReason | null = null;
    if (c) {
      const decidedOn = indiaDate(c.decided_at) as string;
      check = {
        id: String(c.id), version: Number(c.version), source: c.source, basis: c.basis, monthlyIncomePaise: BigInt(c.monthly_income_paise),
        periodFrom: indiaDate(c.period_from) as string, periodTo: indiaDate(c.period_to) as string,
        decidedOn, validUntil: addDays(decidedOn, INCOME_CHECK_VALID_DAYS),
      };
      const snap = typeof c.declared_snapshot === 'string' ? JSON.parse(c.declared_snapshot) : c.declared_snapshot || {};
      outOfDate = c.out_of_date_at ? (c.out_of_date_reason as OutOfDateReason) : declaredChange({ ...EMPTY_DECLARED, ...snap }, declared);
      if (!outOfDate && today > check.validUntil) outOfDate = 'TOO_OLD';
    }
    const verified = Boolean(check && !outOfDate);
    out.set(id, {
      participantId: id, schemaReady: ready, declaredPaise, declared, verified,
      verifiedPaise: verified ? check!.monthlyIncomePaise : null,
      verificationStatus: verified ? statusFor(check!.basis) : declaredPaise ? 'SELF_DECLARED' : 'UNVERIFIED',
      check, outOfDate,
    });
  }
  return out;
}

export async function loadIncomeState(db: Db, participantId: string | number | bigint | null | undefined): Promise<IncomeState | null> {
  if (participantId === null || participantId === undefined) return null;
  return (await loadIncomeStates(db, [participantId])).get(String(participantId)) ?? null;
}

export async function participantIdForUser(db: Db, authUserId: number): Promise<string | null> {
  const r = (await db.query(`SELECT participant_id FROM auth_users WHERE id = $1;`, [authUserId])).rows[0];
  return r?.participant_id ? String(r.participant_id) : null;
}

/** JSON for staff screens and components. */
export function incomeStateJson(s: IncomeState | null) {
  if (!s) return null;
  return {
    schemaReady: s.schemaReady,
    declaredPaise: s.declaredPaise?.toString() ?? null,
    verified: s.verified,
    verifiedPaise: s.verifiedPaise?.toString() ?? null,
    outOfDate: s.outOfDate,
    outOfDateText: s.outOfDate ? OUT_OF_DATE_LABEL[s.outOfDate] : null,
    check: s.check
      ? { ...s.check, monthlyIncomePaise: s.check.monthlyIncomePaise.toString(), basisLabel: INCOME_BASIS_LABEL[s.check.basis] }
      : null,
  };
}

// ---- Approving a loan request without a checked income --------------------------------------------------------
export const INCOME_EXCEPTION_EVENT = 'INCOME_EXCEPTION_RECORDED';
export const MIN_EXCEPTION_REASON = 10;

export interface IncomeException { reason: string; by: number; role: string; on: string; declaredPaise: bigint | null }

/** The exception a checker recorded when approving this request with an unchecked income, if any. */
export async function loadIncomeException(db: Db, loanRequestId: string | null | undefined): Promise<IncomeException | null> {
  if (!loanRequestId) return null;
  const r = (await db.query(
    `SELECT e.actor_user_id, e.actor_role, e.notes, e.metadata, e.created_at FROM loan_request_lifecycle_events e
       JOIN borrower_loan_requests lr ON lr.id = e.loan_request_id AND lr.status = 'APPROVED_FOR_NEXT_STAGE' AND lr.checker_user_id = e.actor_user_id
      WHERE e.loan_request_id = $1 AND e.event_type = $2 ORDER BY e.created_at DESC LIMIT 1;`, [loanRequestId, INCOME_EXCEPTION_EVENT])).rows[0];
  if (!r) return null;
  const m = typeof r.metadata === 'string' ? JSON.parse(r.metadata) : r.metadata || {};
  return {
    reason: String(r.notes || ''), by: Number(r.actor_user_id), role: String(r.actor_role), on: indiaDate(r.created_at) as string,
    declaredPaise: m.declaredPaise ? BigInt(m.declaredPaise) : null,
  };
}
