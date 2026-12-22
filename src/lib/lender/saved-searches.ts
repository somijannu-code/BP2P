// =============================================================================
// Phase 84: lender saved searches, new-listing alerts and a watchlist (like the filters and alerts other
// P2P platforms offer for manual lending). Model A is unchanged and enforced here by construction:
// - this module never creates, confirms or changes a commitment, and imports nothing that can;
// - an alert only tells the lender a listing matches — they still open it, read the risk disclosure
//   and confirm each loan themselves;
// - alerts respect the lender's NEW_LISTING_ALERTS preference (off in email by default).
// =============================================================================
import type { DatabaseClient } from '@/db/client';
import { notify } from '@/lib/notifications/lifecycle';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export const MAX_SAVED_SEARCHES = 10;
export const MAX_WATCHLIST = 50;
const RISK_GRADES = ['GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D'];

export interface SavedSearchCriteria {
  riskGrade?: string;
  tenureMonths?: number;
  minRateBps?: number;
  maxRateBps?: number;
  minAmountPaise?: number;
  maxAmountPaise?: number;
  incomeBracket?: string;
  purposeCategory?: string;
}

/** Listing fields an alert is matched on (risk grade = the genuine underwriting grade, see F65-36). */
export interface MatchableListing {
  riskGrade: string | null;
  tenureMonths: number;
  rateBps: number;
  amountPaise: number;
  incomeBracket: string | null;
  purposeCategory: string | null;
}

function fail(code: string, msg: string): never {
  throw new Error(`${code}: ${msg}`);
}

const intOrUndef = (v: unknown, min: number, max: number): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) fail('INVALID_CRITERIA', 'One of the filters has a value out of range.');
  return n;
};
const textOrUndef = (v: unknown, max = 80): string | undefined => {
  if (v === undefined || v === null || v === '' || v === 'ALL') return undefined;
  const s = String(v).trim();
  if (!s || s.length > max || /[<>]/.test(s)) fail('INVALID_CRITERIA', 'One of the filters has an invalid value.');
  return s;
};

/** Accepts only known filters with sane ranges; unknown keys are dropped. */
export function normaliseCriteria(raw: unknown): SavedSearchCriteria {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const c: SavedSearchCriteria = {};
  const grade = textOrUndef(r.riskGrade, 10);
  if (grade !== undefined) {
    if (!RISK_GRADES.includes(grade)) fail('INVALID_CRITERIA', 'Unknown risk grade.');
    c.riskGrade = grade;
  }
  const t = intOrUndef(r.tenureMonths, 1, 36);
  if (t !== undefined) c.tenureMonths = t;
  const lo = intOrUndef(r.minRateBps, 0, 10000);
  const hi = intOrUndef(r.maxRateBps, 0, 10000);
  if (lo !== undefined) c.minRateBps = lo;
  if (hi !== undefined) c.maxRateBps = hi;
  if (lo !== undefined && hi !== undefined && lo > hi) fail('INVALID_CRITERIA', 'The lowest rate is above the highest rate.');
  const aLo = intOrUndef(r.minAmountPaise, 0, 1_000_000_00);
  const aHi = intOrUndef(r.maxAmountPaise, 0, 1_000_000_00);
  if (aLo !== undefined) c.minAmountPaise = aLo;
  if (aHi !== undefined) c.maxAmountPaise = aHi;
  if (aLo !== undefined && aHi !== undefined && aLo > aHi) fail('INVALID_CRITERIA', 'The lowest amount is above the highest amount.');
  const inc = textOrUndef(r.incomeBracket);
  if (inc !== undefined) c.incomeBracket = inc;
  const purpose = textOrUndef(r.purposeCategory);
  if (purpose !== undefined) c.purposeCategory = purpose;
  return c;
}

export function listingMatches(c: SavedSearchCriteria, l: MatchableListing): boolean {
  if (c.riskGrade && l.riskGrade !== c.riskGrade) return false;
  if (c.tenureMonths !== undefined && l.tenureMonths !== c.tenureMonths) return false;
  if (c.minRateBps !== undefined && l.rateBps < c.minRateBps) return false;
  if (c.maxRateBps !== undefined && l.rateBps > c.maxRateBps) return false;
  if (c.minAmountPaise !== undefined && l.amountPaise < c.minAmountPaise) return false;
  if (c.maxAmountPaise !== undefined && l.amountPaise > c.maxAmountPaise) return false;
  if (c.incomeBracket && l.incomeBracket !== c.incomeBracket) return false;
  if (c.purposeCategory && l.purposeCategory !== c.purposeCategory) return false;
  return true;
}

function rowOut(r: any) {
  return {
    id: String(r.id),
    name: String(r.name),
    criteria: (r.criteria_json || {}) as SavedSearchCriteria,
    alertsEnabled: Boolean(r.alerts_enabled),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export const SavedSearchService = {
  async list(db: DatabaseClient, lenderId: bigint | string) {
    const rows = (await db.query<any>(
      `SELECT id, name, criteria_json, alerts_enabled, created_at FROM lender_saved_searches
        WHERE lender_participant_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC, id DESC;`,
      [String(lenderId)]
    )).rows;
    return rows.map(rowOut);
  },

  async create(db: DatabaseClient, lenderId: bigint | string, p: { name: unknown; criteria: unknown; alertsEnabled?: unknown }) {
    const name = String(p.name ?? '').trim().slice(0, 60);
    if (!name) fail('INVALID_NAME', 'Give the search a name.');
    const criteria = normaliseCriteria(p.criteria);
    if (Object.keys(criteria).length === 0) fail('EMPTY_SEARCH', 'Choose at least one filter before saving a search.');
    const n = Number((await db.query<any>(`SELECT COUNT(*)::int AS n FROM lender_saved_searches WHERE lender_participant_id = $1 AND deleted_at IS NULL;`, [String(lenderId)])).rows[0]?.n || 0);
    if (n >= MAX_SAVED_SEARCHES) fail('TOO_MANY_SEARCHES', `You can keep up to ${MAX_SAVED_SEARCHES} saved searches. Delete one first.`);
    const r = (await db.query<any>(
      `INSERT INTO lender_saved_searches (lender_participant_id, name, criteria_json, alerts_enabled)
       VALUES ($1, $2, $3::jsonb, $4) RETURNING id, name, criteria_json, alerts_enabled, created_at;`,
      [String(lenderId), name, JSON.stringify(criteria), p.alertsEnabled === undefined ? true : Boolean(p.alertsEnabled)]
    )).rows[0];
    return rowOut(r);
  },

  async setAlerts(db: DatabaseClient, lenderId: bigint | string, id: string, enabled: boolean) {
    if (!/^\d+$/.test(String(id))) fail('NOT_FOUND', 'Saved search not found.');
    const r = (await db.query<any>(
      `UPDATE lender_saved_searches SET alerts_enabled = $3, updated_at = NOW()
        WHERE id = $1 AND lender_participant_id = $2 AND deleted_at IS NULL
        RETURNING id, name, criteria_json, alerts_enabled, created_at;`,
      [id, String(lenderId), enabled]
    )).rows[0];
    if (!r) fail('NOT_FOUND', 'Saved search not found.');
    return rowOut(r);
  },

  async remove(db: DatabaseClient, lenderId: bigint | string, id: string) {
    if (!/^\d+$/.test(String(id))) fail('NOT_FOUND', 'Saved search not found.');
    const r = await db.query<any>(
      `UPDATE lender_saved_searches SET deleted_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND lender_participant_id = $2 AND deleted_at IS NULL RETURNING id;`,
      [id, String(lenderId)]
    );
    if (r.rows.length === 0) fail('NOT_FOUND', 'Saved search not found.');
    return { deleted: true };
  },
};

export const WatchlistService = {
  /** Listing ids only, plus the public listing fields a card needs; no borrower personal data. */
  async list(db: DatabaseClient, lenderId: bigint | string) {
    const rows = (await db.query<any>(
      `SELECT w.listing_id, w.created_at, l.status, l.tenure_months, l.interest_rate_bps, l.target_principal_paise,
              COALESCE(l.funded_principal_paise, 0) AS funded_principal_paise, l.purpose_category
         FROM lender_watchlist w JOIN marketplace_listings l ON l.id = w.listing_id
        WHERE w.lender_participant_id = $1 ORDER BY w.created_at DESC;`,
      [String(lenderId)]
    )).rows;
    return rows.map((r) => ({
      listingId: String(r.listing_id),
      savedAt: new Date(r.created_at).toISOString(),
      status: String(r.status),
      open: ['ACTIVE', 'FUNDING_IN_PROGRESS'].includes(String(r.status)),
      tenureMonths: Number(r.tenure_months),
      interestRateBps: Number(r.interest_rate_bps),
      targetPaise: String(r.target_principal_paise),
      fundedPaise: String(r.funded_principal_paise),
      purposeCategory: r.purpose_category || null,
    }));
  },

  async add(db: DatabaseClient, lenderId: bigint | string, listingId: unknown) {
    const id = String(listingId ?? '');
    if (!/^\d+$/.test(id)) fail('NOT_FOUND', 'Listing not found.');
    const l = (await db.query<any>(`SELECT status FROM marketplace_listings WHERE id = $1;`, [id])).rows[0];
    if (!l || !['ACTIVE', 'FUNDING_IN_PROGRESS'].includes(String(l.status))) fail('NOT_FOUND', 'Only open listings can be saved.');
    const n = Number((await db.query<any>(`SELECT COUNT(*)::int AS n FROM lender_watchlist WHERE lender_participant_id = $1;`, [String(lenderId)])).rows[0]?.n || 0);
    if (n >= MAX_WATCHLIST) fail('WATCHLIST_FULL', `You can save up to ${MAX_WATCHLIST} listings. Remove one first.`);
    await db.query(`INSERT INTO lender_watchlist (lender_participant_id, listing_id) VALUES ($1, $2) ON CONFLICT DO NOTHING;`, [String(lenderId), id]);
    return { saved: true };
  },

  async remove(db: DatabaseClient, lenderId: bigint | string, listingId: unknown) {
    const id = String(listingId ?? '');
    if (!/^\d+$/.test(id)) fail('NOT_FOUND', 'Listing not found.');
    await db.query(`DELETE FROM lender_watchlist WHERE lender_participant_id = $1 AND listing_id = $2;`, [String(lenderId), id]);
    return { saved: false };
  },
};

/**
 * After a listing is published: tell each lender whose saved search matches. One alert per lender per
 * listing (de-duplicated by the notification key), only for active lender accounts, never the
 * listing's own borrower. Never throws; returns how many lenders were alerted.
 */
export async function alertLendersForListing(db: DatabaseClient, listingId: string | number | bigint): Promise<number> {
  try {
    const l = (await db.query<any>(
      `SELECT l.id, l.status, l.tenure_months, l.interest_rate_bps, l.target_principal_paise, l.purpose_category,
              l.borrower_id,
              CASE WHEN l.underwriting_assessment_id IS NOT NULL THEN l.borrower_income_bracket END AS income_bracket,
              CASE WHEN l.underwriting_assessment_id IS NOT NULL THEN l.risk_grade
                   ELSE (SELECT ue.assigned_risk_grade FROM underwriting_evaluations ue WHERE ue.application_id = l.application_id ORDER BY ue.id DESC LIMIT 1) END AS effective_grade
         FROM marketplace_listings l WHERE l.id = $1;`,
      [String(listingId)]
    )).rows[0];
    if (!l || !['ACTIVE', 'FUNDING_IN_PROGRESS'].includes(String(l.status))) return 0;
    const listing: MatchableListing = {
      riskGrade: l.effective_grade || null,
      tenureMonths: Number(l.tenure_months),
      rateBps: Number(l.interest_rate_bps),
      amountPaise: Number(l.target_principal_paise),
      incomeBracket: l.income_bracket || null,
      purposeCategory: l.purpose_category || null,
    };
    const searches = (await db.query<any>(
      `SELECT s.lender_participant_id, s.criteria_json
         FROM lender_saved_searches s JOIN participants p ON p.id = s.lender_participant_id
        WHERE s.deleted_at IS NULL AND s.alerts_enabled AND p.status = 'ACTIVE';`
    )).rows;
    const lenders = new Set<string>();
    for (const s of searches) {
      const lender = String(s.lender_participant_id);
      if (l.borrower_id && lender === String(l.borrower_id)) continue;
      if (listingMatches((s.criteria_json || {}) as SavedSearchCriteria, listing)) lenders.add(lender);
    }
    if (lenders.size === 0) return 0;
    await notify('LISTING_MATCHES_SEARCH', [...lenders], { entityKey: `listing:${l.id}`, reference: `#${l.id}`, actionUrl: `/lender/marketplace/${l.id}` }, db);
    return lenders.size;
  } catch (e: any) {
    StructuredLogger.warn('Saved-search alerts failed', { reason: String(e?.message || e).slice(0, 120) });
    return 0;
  }
}
