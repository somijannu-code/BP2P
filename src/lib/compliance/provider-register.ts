// =============================================================================
// Phase 93: register of outside providers (NBFC-P2P Directions 2025, paras 33 and 72).
// Nothing about a provider is assumed: whatever nobody has typed in stays "not recorded".
// The yearly self-assessment needs two people, and can't be approved if pricing decisions sit with the provider.
// =============================================================================
import { type DatabaseClient } from '@/db/client';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { inTx, type StaffActor } from '@/lib/staff/tx';
import { indiaDate } from '@/lib/time/india-date';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { NEEDS_083, typed, typedDate } from './registers-http';
import { AGREEMENT, ASSESSMENT_QUESTIONS } from './provider-register-text';

type Db = Pick<DatabaseClient, 'query'>;
export async function providersSchemaReady(db: Db): Promise<boolean> {
  return Boolean((await db.query<any>(`SELECT to_regclass('public.outsourced_providers') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

const short = (v: unknown, what: string, max: number, required = false): string | null => {
  const s = String(v ?? '').trim();
  if (s.length > max) throw new Error(`VALIDATION_ERROR: ${what} is too long (${max} characters at most).`);
  if (required && s.length < 2) throw new Error(`VALIDATION_ERROR: Write ${what.toLowerCase()}.`);
  return s || null;
};

export async function listProviders(db: Db, userId: number) {
  const today = istBusinessDate(new Date());
  const year = Number(today.slice(0, 4));
  const [rows, checks] = await Promise.all([
    db.query<any>(`SELECT * FROM outsourced_providers ORDER BY lower(name);`),
    db.query<any>(`SELECT * FROM outsourced_provider_assessments ORDER BY assessment_year DESC, id DESC;`),
  ]);
  return rows.rows.map((p) => {
    const assessments = checks.rows.filter((a) => String(a.provider_id) === String(p.id)).map((a) => ({
      id: String(a.id), year: a.assessment_year, status: a.status, pricingKeptInHouse: a.pricing_kept_in_house, answers: a.answers, findings: a.findings,
      madeByMe: Number(a.maker_user_id) === userId, madeAt: new Date(a.made_at).toISOString(), reason: a.checker_reason,
    }));
    const nextReview = indiaDate(p.next_review_date);
    return {
      id: String(p.id), name: p.name, service: p.service, dataShared: p.data_shared, dataLocation: p.data_location, agreementStatus: p.agreement_status, agreementReference: p.agreement_reference,
      dueDiligenceDate: indiaDate(p.due_diligence_date), riskRating: p.risk_rating, nextReviewDate: nextReview, inUse: p.in_use as boolean | null,
      reviewOverdue: Boolean(p.in_use !== false && nextReview && nextReview < today), assessedThisYear: assessments.some((a) => a.year === year && a.status === 'APPROVED'), assessments,
    };
  });
}

export async function providersSummary(db: Db) {
  if (!(await providersSchemaReady(db))) return null;
  const list = (await listProviders(db, 0)).filter((p) => p.inUse !== false);
  return { reviewsOverdue: list.filter((p) => p.reviewOverdue).length, noReviewDate: list.filter((p) => !p.nextReviewDate).length, notAssessedThisYear: list.filter((p) => !p.assessedThisYear).length };
}

export async function saveProvider(actor: StaffActor, b: any): Promise<string> {
  const v = {
    name: short(b?.name, 'The provider name', 160, true), service: short(b?.service, 'The service', 300, true), data_shared: short(b?.dataShared, 'Data shared', 2000), data_location: short(b?.dataLocation, 'Where the data is held', 200),
    agreement_status: String(b?.agreementStatus || 'NOT_ON_FILE'), agreement_reference: short(b?.agreementReference, 'The agreement reference', 200),
    due_diligence_date: typedDate(b?.dueDiligenceDate, 'The due-diligence date'), risk_rating: b?.riskRating || null, next_review_date: typedDate(b?.nextReviewDate, 'The next review date'),
    in_use: typeof b?.inUse === 'boolean' ? b.inUse : null,
  };
  if (!(v.agreement_status in AGREEMENT)) throw new Error('VALIDATION_ERROR: Choose the agreement status.');
  if (v.agreement_status === 'SIGNED' && (v.agreement_reference || '').length < 3) throw new Error('VALIDATION_ERROR: Write where the signed agreement is kept, or its reference.');
  if (v.risk_rating && !['LOW', 'MEDIUM', 'HIGH'].includes(v.risk_rating)) throw new Error('VALIDATION_ERROR: Choose the risk rating.');
  if (v.due_diligence_date && v.due_diligence_date > istBusinessDate(new Date())) throw new Error('VALIDATION_ERROR: The due-diligence date is in the future.');
  const id = b?.id ? String(b.id) : null;
  if (id && !/^\d{1,18}$/.test(id)) throw new Error('RECORD_NOT_FOUND: No such provider.');
  const cols = Object.keys(v);
  return inTx(async (tx) => {
    if (!(await providersSchemaReady(tx))) throw new Error(NEEDS_083);
    const before = id ? (await tx.query<any>(`SELECT * FROM outsourced_providers WHERE id = $1 FOR UPDATE;`, [id])).rows[0] : null;
    if (id && !before) throw new Error('RECORD_NOT_FOUND: No such provider.');
    const r = id
      ? await tx.query<any>(`UPDATE outsourced_providers SET ${cols.map((c, i) => `${c} = $${i + 3}`).join(', ')}, updated_by_user_id = $2, updated_at = NOW() WHERE id = $1 RETURNING id;`, [id, actor.userId, ...Object.values(v)])
      : await tx.query<any>(`INSERT INTO outsourced_providers (updated_by_user_id, ${cols.join(', ')}) VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING id;`, [actor.userId, ...Object.values(v)]);
    const same = (c: string) => (/_date$/.test(c) ? indiaDate(before[c]) : before[c]) === (v as any)[c];
    await recordAdminAuditEvent({
      auth: actor.auth, client: tx, actionType: id ? 'PROVIDER_RECORD_CHANGED' : 'PROVIDER_ADDED', targetEntityType: 'OUTSOURCED_PROVIDER', targetEntityId: String(r.rows[0].id), ipAddress: actor.ipAddress, userAgent: actor.userAgent,
      details: before ? Object.fromEntries(cols.filter((c) => !same(c)).map((c) => [c, { from: /_date$/.test(c) ? indiaDate(before[c]) : before[c], to: (v as any)[c] }])) : v,
    });
    return String(r.rows[0].id);
  });
}

export async function submitAssessment(actor: StaffActor, providerId: string, b: any): Promise<void> {
  if (!/^\d{1,18}$/.test(providerId)) throw new Error('RECORD_NOT_FOUND: No such provider.');
  const thisYear = Number(istBusinessDate(new Date()).slice(0, 4));
  const year = Number(b?.year);
  if (year !== thisYear && year !== thisYear - 1) throw new Error('VALIDATION_ERROR: Choose this year or last year.');
  if (typeof b?.pricingKeptInHouse !== 'boolean') throw new Error('VALIDATION_ERROR: Say who decides pricing.');
  const answers: Record<string, boolean> = {};
  for (const q of ASSESSMENT_QUESTIONS) {
    if (typeof b?.answers?.[q.key] !== 'boolean') throw new Error('VALIDATION_ERROR: Answer every question.');
    answers[q.key] = b.answers[q.key];
  }
  const findings = typed(b?.findings, 'Write what you checked and found');
  await inTx(async (tx) => {
    if (!(await providersSchemaReady(tx))) throw new Error(NEEDS_083);
    if (!(await tx.query(`SELECT id FROM outsourced_providers WHERE id = $1 FOR UPDATE;`, [providerId])).rows.length) throw new Error('RECORD_NOT_FOUND: No such provider.');
    if ((await tx.query(`SELECT 1 FROM outsourced_provider_assessments WHERE provider_id = $1 AND assessment_year = $2 AND status <> 'REJECTED';`, [providerId, year])).rows.length) throw new Error('RECORD_CHANGED: This provider already has a self-assessment for that year.');
    const id = (await tx.query<any>(
      `INSERT INTO outsourced_provider_assessments (provider_id, assessment_year, pricing_kept_in_house, answers, findings, maker_user_id) VALUES ($1, $2, $3, $4::jsonb, $5, $6) RETURNING id;`,
      [providerId, year, b.pricingKeptInHouse, JSON.stringify(answers), findings, actor.userId])).rows[0].id;
    await recordAdminAuditEvent({ auth: actor.auth, client: tx, actionType: 'PROVIDER_ASSESSMENT_SUBMITTED', targetEntityType: 'OUTSOURCED_PROVIDER', targetEntityId: providerId, ipAddress: actor.ipAddress, userAgent: actor.userAgent, details: { assessmentId: String(id), year, pricingKeptInHouse: b.pricingKeptInHouse } });
  });
}

export async function decideAssessment(actor: StaffActor, id: string, b: any): Promise<void> {
  if (!/^\d{1,18}$/.test(id)) throw new Error('RECORD_NOT_FOUND: No such self-assessment.');
  if (typeof b?.approve !== 'boolean') throw new Error('VALIDATION_ERROR: Approve or reject it.');
  const reason = typed(b?.reason, 'Write your reason');
  await inTx(async (tx) => {
    if (!(await providersSchemaReady(tx))) throw new Error(NEEDS_083);
    const a = (await tx.query<any>(`SELECT * FROM outsourced_provider_assessments WHERE id = $1 FOR UPDATE;`, [id])).rows[0];
    if (!a) throw new Error('RECORD_NOT_FOUND: No such self-assessment.');
    if (a.status !== 'WAITING_APPROVAL') throw new Error('RECORD_CHANGED: This has already been decided. Refresh the page.');
    if (Number(a.maker_user_id) === actor.userId) throw new Error('SELF_APPROVAL_BLOCKED: A different person must decide.');
    if (b.approve && !a.pricing_kept_in_house) throw new Error("NOT_ALLOWED_NOW: Pricing decisions can't be outsourced, so this can't be approved. Reject it and fix the arrangement first.");
    await tx.query(`UPDATE outsourced_provider_assessments SET status = $2, checker_user_id = $3, checker_reason = $4, checked_at = NOW() WHERE id = $1;`, [id, b.approve ? 'APPROVED' : 'REJECTED', actor.userId, reason]);
    await recordAdminAuditEvent({ auth: actor.auth, client: tx, actionType: b.approve ? 'PROVIDER_ASSESSMENT_APPROVED' : 'PROVIDER_ASSESSMENT_REJECTED', targetEntityType: 'OUTSOURCED_PROVIDER', targetEntityId: String(a.provider_id), ipAddress: actor.ipAddress, userAgent: actor.userAgent, details: { assessmentId: id, year: a.assessment_year, reason } });
  });
}

/** Formula-safe CSV. Dates as DD-MM-YYYY text would be ambiguous in spreadsheets, so they stay YYYY-MM-DD. */
export async function providersCsv(db: Db): Promise<string> {
  const cell = (v: unknown) => { const s = v === null || v === undefined || v === '' ? 'Not recorded' : String(v); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const head = ['Provider', 'Service', 'In use', 'Data shared', 'Where data is held', 'Agreement', 'Agreement reference', 'Due diligence', 'Risk rating', 'Next review', 'Last approved self-assessment'];
  const rows = (await listProviders(db, 0)).map((p) => [p.name, p.service, p.inUse === null ? null : p.inUse ? 'Yes' : 'No', p.dataShared, p.dataLocation, AGREEMENT[p.agreementStatus as keyof typeof AGREEMENT], p.agreementReference, p.dueDiligenceDate, p.riskRating, p.nextReviewDate, p.assessments.find((a) => a.status === 'APPROVED')?.year]);
  return `\uFEFF${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
