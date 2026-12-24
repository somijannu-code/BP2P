// Phase 95: one search across customers, loan requests, listings, agreements and complaints.
//
// Each group appears only for roles that can open its screen. A full PAN or mobile number is matched exactly — PAN
// through the keyed blind index, mobile by its ten digits — and never comes back in the answer. The audit record keeps
// the kind of search, a keyed fingerprint and the counts, never the text.

import type { DatabaseClient } from '@/db/client';
import type { AuthContext } from '@/lib/auth/rbac';
import { AdminRbacService, type AdminPermission } from './admin-rbac';
import { searchTrace } from './lists/query';
import { CUSTOMER_NAME, customerJoins } from './lists/sql';
import { recordLinks } from './record-links';
import { recordAdminAuditEvent } from './audit-logger';
import { SecurityCrypto } from '@/lib/security/crypto';
import { normalizeIndianMobile } from '@/lib/validation/indian-mobile';
import { formatInrFromPaise, formatPersonName, statusLabel } from '@/lib/ui/format';

export const SEARCH_MIN_LENGTH = 3;
export const SEARCH_MAX_LENGTH = 100;
const PER_GROUP = 6;

export interface SearchHit { id: string; title: string; detail: string; href: string }
export interface SearchGroup { key: string; label: string; hits: SearchHit[]; more: boolean; allHref: string | null }
export type SearchKind = 'PAN' | 'MOBILE' | 'EMAIL' | 'NUMBER' | 'TEXT';

export class SearchInputError extends Error {}

export function classifySearch(raw: unknown): { text: string; kind: SearchKind } {
  const text = String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (text.length > SEARCH_MAX_LENGTH) throw new SearchInputError(`Search text can be at most ${SEARCH_MAX_LENGTH} characters.`);
  const tight = text.replace(/[\s-]/g, '');
  if (/^\d{12}$/.test(tight) && !normalizeIndianMobile(text)) throw new SearchInputError('Do not search by Aadhaar number. Use the name, email, PAN, mobile or customer number.');
  if (/^[A-Z]{5}\d{4}[A-Z]$/i.test(tight)) return { text: tight.toUpperCase(), kind: 'PAN' };
  const mobile = normalizeIndianMobile(text);
  if (mobile) return { text: mobile, kind: 'MOBILE' };
  // Record numbers may be short: "7" finds customer 7.
  if (/^#?\d{1,15}$/.test(text)) return { text: text.replace('#', ''), kind: 'NUMBER' };
  if (text.length < SEARCH_MIN_LENGTH) throw new SearchInputError(`Type at least ${SEARCH_MIN_LENGTH} characters, or a record number.`);
  return { text, kind: text.includes('@') ? 'EMAIL' : 'TEXT' };
}

const like = (t: string) => `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export async function globalSearch(db: DatabaseClient, auth: AuthContext, raw: unknown): Promise<{ kind: SearchKind; groups: SearchGroup[] }> {
  const { text, kind } = classifySearch(raw);
  const can = (p: AdminPermission) => AdminRbacService.hasPermission(auth, p);
  const person = kind === 'PAN' || kind === 'MOBILE';
  const p1 = kind === 'PAN' ? SecurityCrypto.generateBlindIndex(text) : kind === 'MOBILE' || kind === 'NUMBER' ? text : like(text);
  const limit = PER_GROUP + 1;

  const customers = async (permission: AdminPermission, types: string, key: 'borrower' | 'lender', label: string): Promise<SearchGroup | null> => {
    if (!can(permission)) return null;
    const where = kind === 'PAN' ? 'i.pan_blind_index = $1::text'
      : kind === 'MOBILE' ? `right(regexp_replace(p.mobile_number, '\\D', '', 'g'), 10) = $1::text`
      : kind === 'NUMBER' ? 'p.id = $1::bigint'
      : `(p.email ILIKE $1::text OR ${CUSTOMER_NAME} ILIKE $1::text)`;
    const rows = (await db.query<any>(
      `SELECT p.id, p.email, p.status, ${CUSTOMER_NAME} AS name FROM participants p ${customerJoins('p.id')}
        WHERE p.participant_type IN (${types}) AND ${where} ORDER BY p.id DESC LIMIT ${limit};`, [p1])).rows;
    return group(key, label, rows, (r) => ({
      id: String(r.id), title: formatPersonName(r.name) || `Customer ${r.id}`, href: recordLinks[key](String(r.id)),
      detail: `Customer ${r.id} · ${r.email} · ${statusLabel(r.status)}${kind === 'PAN' ? ' · found by PAN' : kind === 'MOBILE' ? ' · found by mobile' : ''}`,
    }), person ? null : `/admin/${key}s?search=${encodeURIComponent(text)}`);
  };

  // A PAN or mobile number belongs to a person, so only customers are searched for it.
  const records = async (permission: AdminPermission, key: string, label: string, run: () => Promise<any[]>, hit: (r: any) => SearchHit, allHref: string | null) =>
    person || !can(permission) ? null : group(key, label, await run(), hit, allHref);
  const q = async (sql: string) => (await db.query<any>(`${sql} LIMIT ${limit};`, [p1])).rows;
  const all = `search=${encodeURIComponent(text)}`;
  const byNumber = kind === 'NUMBER';

  const groups = (await Promise.all([
    customers('VIEW_BORROWERS', `'BORROWER'`, 'borrower', 'Borrowers'),
    customers('VIEW_LENDERS', `'INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER'`, 'lender', 'Lenders'),
    records('VIEW_UNDERWRITING_QUEUE', 'loanRequest', 'Loan requests',
      () => (byNumber ? Promise.resolve([]) : q(`SELECT lr.id, lr.reference_number, lr.requested_amount_paise, lr.requested_tenure_months, lr.status FROM borrower_loan_requests lr WHERE lr.reference_number ILIKE $1::text ORDER BY lr.created_at DESC`)),
      (r) => ({ id: String(r.id), title: r.reference_number, detail: `${formatInrFromPaise(r.requested_amount_paise)} for ${r.requested_tenure_months} months · ${statusLabel(r.status)}`, href: recordLinks.loanRequest(String(r.id)) }),
      `/admin/underwriting?${all}`),
    records('VIEW_MARKETPLACE_OVERSIGHT', 'listing', 'Listings',
      () => q(`SELECT ml.id, ml.anonymized_borrower_code, ml.target_principal_paise, ml.status FROM marketplace_listings ml WHERE ${byNumber ? 'ml.id = $1::bigint' : 'ml.anonymized_borrower_code ILIKE $1::text'} ORDER BY ml.id DESC`),
      (r) => ({ id: String(r.id), title: `Listing ${r.id}`, detail: `${r.anonymized_borrower_code} · ${formatInrFromPaise(r.target_principal_paise)} · ${statusLabel(r.status)}`, href: recordLinks.listing(String(r.id)) }),
      `/admin/marketplace?${all}`),
    records('VIEW_LOAN_OPERATIONS', 'agreement', 'Agreements',
      () => q(`SELECT a.id, a.agreement_number, a.principal_amount_paise, a.status FROM p2p_loan_agreements a WHERE ${byNumber ? "a.agreement_number LIKE '%' || $1::text || '%'" : 'a.agreement_number ILIKE $1::text'} ORDER BY a.id DESC`),
      (r) => ({ id: String(r.id), title: r.agreement_number, detail: `${formatInrFromPaise(r.principal_amount_paise)} · ${statusLabel(r.status)}`, href: recordLinks.agreement(r.agreement_number) }),
      `/admin/loans?${all}`),
    records('VIEW_GRIEVANCES', 'complaint', 'Complaints',
      () => q(`SELECT g.id, g.ticket_number, g.category, g.status FROM grievance_tickets g WHERE ${byNumber ? "g.ticket_number LIKE '%' || $1::text || '%'" : 'g.ticket_number ILIKE $1::text'} ORDER BY g.created_at DESC`),
      (r) => ({ id: String(r.id), title: r.ticket_number, detail: `${statusLabel(r.category)} · ${statusLabel(r.status)}`, href: recordLinks.complaint(String(r.id)) }),
      null),
  ])).filter((g): g is SearchGroup => Boolean(g && g.hits.length));

  await recordAdminAuditEvent({
    auth,
    actionType: 'ADMIN_GLOBAL_SEARCH',
    targetEntityType: 'ADMIN_SEARCH',
    targetEntityId: kind,
    details: { searchedBy: kind, ...searchTrace(text), found: Object.fromEntries(groups.map((g) => [g.key, g.hits.length])) },
    client: db,
  });
  return { kind, groups };
}

function group(key: string, label: string, rows: any[], hit: (r: any) => SearchHit, allHref: string | null): SearchGroup {
  return { key, label, hits: rows.slice(0, PER_GROUP).map(hit), more: rows.length > PER_GROUP, allHref: rows.length > PER_GROUP ? allHref : null };
}
