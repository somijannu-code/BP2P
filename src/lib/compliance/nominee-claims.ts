// =============================================================================
// Phase 91: a family member tells us a lender has died and claims as nominee. Staff record it, compare the person
// with the nominee on file, tick off documents and send it for review; a different person accepts or rejects it.
// It records facts and a decision. Nothing here moves money, changes who owns a loan, or touches a bank account,
// and it never blocks the lender's account by itself (staff are pointed to Account blocks for that).
// =============================================================================
import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { staffLabel } from '@/lib/admin/staff-names';
import { attachCaseFiles, caseFilesFor } from '@/lib/cases/files';
import { NEEDS_080, text, type CaseFile } from '@/lib/cases/http';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import type { StaffActor } from '@/lib/staff/tx';
import { indiaDate } from '@/lib/time/india-date';
import { activeBlock, blocksSchemaReady } from './account-blocks';
import { compareNominee, NOMINEE_DECIDE_ROLES, NOMINEE_DOCUMENTS, NOMINEE_FILE_ROLES, NOMINEE_RECORD_ROLES, type NomineeDetails } from './nominee-claim-policy';

type Db = Pick<DatabaseClient, 'query'>;
const has = (roles: readonly string[], role: string) => roles.includes(role);

export async function nomineeClaimsReady(db: Db): Promise<boolean> {
  return Boolean((await db.query<any>(`SELECT to_regclass('public.nominee_claims') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

async function lenderWithNominee(db: Db, lenderId: string): Promise<{ id: string; name: string | null; nominee: NomineeDetails }> {
  const r = /^\d{1,18}$/.test(lenderId)
    ? (await db.query<any>(
        `SELECT p.id, i.full_legal_name, lp.nominee_name, lp.nominee_relationship, lp.nominee_contact FROM participants p
           LEFT JOIN lender_profiles lp ON lp.participant_id = p.id
           LEFT JOIN LATERAL (SELECT full_legal_name FROM identity_records WHERE participant_id = p.id ORDER BY id DESC LIMIT 1) i ON TRUE
          WHERE p.id = $1 AND p.participant_type LIKE '%LENDER';`, [lenderId])).rows[0]
    : null;
  if (!r) throw new Error('NOT_FOUND: No lender has that number.');
  return { id: String(r.id), name: r.full_legal_name || null, nominee: { name: r.nominee_name || null, relationship: r.nominee_relationship || null, contact: r.nominee_contact || null } };
}

/** What staff see before recording: who the lender is and the nominee they named. */
export async function lookUpLender(db: Db, lenderId: string) {
  const l = await lenderWithNominee(db, lenderId);
  const open = (await nomineeClaimsReady(db)) ? Number((await db.query<any>(`SELECT COUNT(*)::int AS n FROM nominee_claims WHERE lender_id = $1 AND status IN ('RECEIVED', 'UNDER_REVIEW');`, [l.id])).rows[0].n) : 0;
  return { ...l, openClaims: open };
}

async function audit(tx: Db, actor: StaffActor, actionType: string, id: string, details: Record<string, unknown>) {
  await recordAdminAuditEvent({ auth: actor.auth, client: tx as DatabaseClient, actionType, targetEntityType: 'NOMINEE_CLAIM', targetEntityId: id, ipAddress: actor.ipAddress, userAgent: actor.userAgent, details });
}
async function addEvent(tx: Db, actor: StaffActor, claimId: string, kind: string, body: string | null): Promise<string> {
  return String((await tx.query<any>(`INSERT INTO nominee_claim_events (claim_id, kind, body, author_user_id, author_role) VALUES ($1, $2, $3, $4, $5) RETURNING id;`, [claimId, kind, body, actor.userId, actor.auth.role])).rows[0].id);
}
const documents = (v: unknown): string[] => [...new Set((Array.isArray(v) ? v : []).map(String))].filter((d) => Object.hasOwn(NOMINEE_DOCUMENTS, d)).sort();

export async function recordNomineeClaim(tx: Db, actor: StaffActor, p: { lenderId: string; name: unknown; contact: unknown; relationship: unknown; dateOfDeath: unknown; documents?: unknown; note?: unknown }): Promise<string> {
  if (!has(NOMINEE_RECORD_ROLES, actor.auth.role)) throw new Error('Unauthorized: Your role cannot record a nominee claim.');
  if (!(await nomineeClaimsReady(tx))) throw new Error(NEEDS_080);
  const lender = await lenderWithNominee(tx, p.lenderId);
  const name = text(p.name, 2, 150, "Enter the claimant's full name.");
  const contact = text(p.contact, 5, 150, "Enter the claimant's phone number or email.");
  const relationship = text(p.relationship, 2, 60, 'Enter how the claimant is related to the lender.');
  const died = String(p.dateOfDeath || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(died) || Number.isNaN(Date.parse(`${died}T00:00:00Z`)) || !new Date(`${died}T00:00:00Z`).toISOString().startsWith(died) || died > istBusinessDate() || died < '1900-01-01') {
    throw new Error('VALIDATION_ERROR: Enter the date of death. It cannot be in the future.');
  }
  const docs = documents(p.documents);
  const note = String(p.note || '').trim().slice(0, 4000) || null;
  const reference = `NC-${istBusinessDate().replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const id = String((await tx.query<any>(
    `INSERT INTO nominee_claims (reference, lender_id, claimant_name, claimant_contact, claimant_relationship, date_of_death,
        nominee_name_on_file, nominee_relationship_on_file, nominee_contact_on_file, documents_received, recorded_by_user_id, recorded_by_role)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[], $11, $12) RETURNING id;`,
    [reference, lender.id, name, contact, relationship, died, lender.nominee.name, lender.nominee.relationship, lender.nominee.contact, docs, actor.userId, actor.auth.role])).rows[0].id);
  await addEvent(tx, actor, id, 'RECORDED', note);
  await audit(tx, actor, 'NOMINEE_CLAIM_RECORDED', id, { reference, lenderId: lender.id, documents: docs, match: compareNominee({ name, relationship, contact }, lender.nominee) });
  return id;
}

/** Entries that make someone part of preparing a claim. */
const PREPARED = ['RECORDED', 'DOCUMENTS', 'FILES', 'SENT_FOR_REVIEW'];

export async function workNomineeClaim(tx: Db, actor: StaffActor, p: { id: string; action: string; documents?: unknown; note?: unknown; files?: CaseFile[] }): Promise<void> {
  if (!(await nomineeClaimsReady(tx))) throw new Error(NEEDS_080);
  const c = /^\d{1,18}$/.test(p.id) ? (await tx.query<any>(`SELECT * FROM nominee_claims WHERE id = $1 FOR UPDATE;`, [p.id])).rows[0] : null;
  if (!c) throw new Error('NOT_FOUND: Claim not found.');
  if (['ACCEPTED', 'REJECTED'].includes(c.status)) throw new Error('CASE_CLOSED: This claim has already been decided.');
  const id = String(c.id);
  const canRecord = has(NOMINEE_RECORD_ROLES, actor.auth.role);
  const reason = (what: string) => text(p.note, 10, 4000, `${what} (at least 10 characters).`);

  if (p.action === 'ADD_FILES' || p.action === 'DOCUMENTS' || p.action === 'NOTE' || p.action === 'SEND_FOR_REVIEW') {
    if (!canRecord) throw new Error('Unauthorized: Your role cannot change a nominee claim.');
    if (p.action === 'DOCUMENTS') {
      if (c.status !== 'RECEIVED') throw new Error('OUT_OF_DATE: The claim is under review. The reviewer can send it back for more documents.');
      const docs = documents(p.documents);
      await tx.query(`UPDATE nominee_claims SET documents_received = $2::text[], updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [id, docs]);
      await addEvent(tx, actor, id, 'DOCUMENTS', docs.map((d) => (NOMINEE_DOCUMENTS as Record<string, string>)[d]).join('; ') || 'None received');
      await audit(tx, actor, 'NOMINEE_CLAIM_DOCUMENTS', id, { documents: docs });
    } else if (p.action === 'ADD_FILES') {
      if (c.status !== 'RECEIVED') throw new Error('OUT_OF_DATE: The claim is under review. The reviewer can send it back for more documents.');
      const files = p.files || [];
      if (files.length === 0) throw new Error('VALIDATION_ERROR: Choose a file to add.');
      const eventId = await addEvent(tx, actor, id, 'FILES', String(p.note || '').trim().slice(0, 4000) || null);
      await attachCaseFiles(tx, 'CLAIM', { caseId: id, entryId: eventId, files });
      await tx.query(`UPDATE nominee_claims SET updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [id]);
      await audit(tx, actor, 'NOMINEE_CLAIM_FILES_ADDED', id, { eventId, files: files.length });
    } else if (p.action === 'NOTE') {
      await addEvent(tx, actor, id, 'NOTE', text(p.note, 2, 4000, 'Write the note.'));
      await audit(tx, actor, 'NOMINEE_CLAIM_NOTE', id, {});
    } else {
      if (c.status !== 'RECEIVED') throw new Error('OUT_OF_DATE: This claim is already under review.');
      const why = reason('Say what you checked');
      await tx.query(`UPDATE nominee_claims SET status = 'UNDER_REVIEW', sent_for_review_by_user_id = $2, sent_for_review_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [id, actor.userId]);
      await addEvent(tx, actor, id, 'SENT_FOR_REVIEW', why);
      await audit(tx, actor, 'NOMINEE_CLAIM_SENT_FOR_REVIEW', id, {});
    }
    return;
  }

  if (!['SEND_BACK', 'ACCEPT', 'REJECT'].includes(p.action)) throw new Error('VALIDATION_ERROR: Unknown action.');
  if (!has(NOMINEE_DECIDE_ROLES, actor.auth.role)) throw new Error('Unauthorized: Your role cannot decide a nominee claim.');
  if (c.status !== 'UNDER_REVIEW') throw new Error('OUT_OF_DATE: The claim has not been sent for review yet.');
  if ([String(c.recorded_by_user_id), String(c.sent_for_review_by_user_id)].includes(String(actor.userId))) {
    throw new Error('SAME_PERSON: Someone else must decide: you recorded this claim or sent it for review.');
  }
  // Also anyone who ticked documents, added files or sent an earlier round: they would be judging their own evidence.
  if ((await tx.query(`SELECT 1 FROM nominee_claim_events WHERE claim_id = $1 AND author_user_id = $2 AND kind = ANY($3::text[]) LIMIT 1;`, [id, actor.userId, PREPARED])).rows.length) {
    throw new Error('SAME_PERSON: Someone else must decide: you worked on the documents of this claim.');
  }
  const why = reason('Write your reason');
  if (p.action === 'SEND_BACK') {
    await tx.query(`UPDATE nominee_claims SET status = 'RECEIVED', sent_for_review_by_user_id = NULL, sent_for_review_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [id]);
    await addEvent(tx, actor, id, 'SENT_BACK', why);
    await audit(tx, actor, 'NOMINEE_CLAIM_SENT_BACK', id, { reason: why });
    return;
  }
  const accepted = p.action === 'ACCEPT';
  if (accepted && !(c.documents_received || []).includes('DEATH_CERTIFICATE')) throw new Error('VALIDATION_ERROR: The death certificate has not been marked as received. Send the claim back first.');
  await tx.query(
    `UPDATE nominee_claims SET status = $2, decided_by_user_id = $3, decided_by_role = $4, decision_reason = $5, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
    [id, accepted ? 'ACCEPTED' : 'REJECTED', actor.userId, actor.auth.role, why]);
  await addEvent(tx, actor, id, accepted ? 'ACCEPTED' : 'REJECTED', why);
  await audit(tx, actor, accepted ? 'NOMINEE_CLAIM_ACCEPTED' : 'NOMINEE_CLAIM_REJECTED', id, { reference: c.reference, lenderId: String(c.lender_id), reason: why });
}

const LIST_SQL = `SELECT c.*, i.full_legal_name, a.display_name AS recorder_name, d.display_name AS decider_name FROM nominee_claims c
   LEFT JOIN auth_users a ON a.id = c.recorded_by_user_id LEFT JOIN auth_users d ON d.id = c.decided_by_user_id
   LEFT JOIN LATERAL (SELECT full_legal_name FROM identity_records WHERE participant_id = c.lender_id ORDER BY id DESC LIMIT 1) i ON TRUE`;
function claimJson(c: any, viewer: StaffActor) {
  const onFile: NomineeDetails = { name: c.nominee_name_on_file, relationship: c.nominee_relationship_on_file, contact: c.nominee_contact_on_file };
  return {
    id: String(c.id), reference: c.reference, lenderId: String(c.lender_id), lenderName: c.full_legal_name || null, status: c.status,
    claimant: { name: c.claimant_name, relationship: c.claimant_relationship, contact: c.claimant_contact }, onFile,
    match: compareNominee({ name: c.claimant_name, relationship: c.claimant_relationship, contact: c.claimant_contact }, onFile),
    dateOfDeath: indiaDate(c.date_of_death), documents: (c.documents_received || []) as string[],
    recordedBy: staffLabel(c.recorded_by_user_id, c.recorded_by_role, viewer.userId, c.recorder_name), createdAt: new Date(c.created_at).toISOString(),
    decidedBy: staffLabel(c.decided_by_user_id, c.decided_by_role, viewer.userId, c.decider_name), decidedAt: c.decided_at ? new Date(c.decided_at).toISOString() : null, decisionReason: c.decision_reason as string | null,
    canDecide: c.status === 'UNDER_REVIEW' && has(NOMINEE_DECIDE_ROLES, viewer.auth.role) && ![String(c.recorded_by_user_id), String(c.sent_for_review_by_user_id)].includes(String(viewer.userId)),
    canEdit: ['RECEIVED', 'UNDER_REVIEW'].includes(c.status) && has(NOMINEE_RECORD_ROLES, viewer.auth.role),
  };
}

export async function listNomineeClaims(db: Db, viewer: StaffActor) {
  return (await db.query<any>(`${LIST_SQL} ORDER BY (c.status IN ('RECEIVED', 'UNDER_REVIEW')) DESC, c.id DESC LIMIT 200;`)).rows.map((c) => claimJson(c, viewer));
}

export async function nomineeClaimDetail(db: Db, id: string, viewer: StaffActor) {
  const c = /^\d{1,18}$/.test(id) && (await nomineeClaimsReady(db)) ? (await db.query<any>(`${LIST_SQL} WHERE c.id = $1;`, [id])).rows[0] : null;
  if (!c) throw new Error('NOT_FOUND: Claim not found.');
  const [events, now, block] = await Promise.all([
    db.query<any>(`SELECT e.*, a.display_name FROM nominee_claim_events e LEFT JOIN auth_users a ON a.id = e.author_user_id WHERE e.claim_id = $1 ORDER BY e.id;`, [id]),
    lenderWithNominee(db, String(c.lender_id)),
    blocksSchemaReady(db).then((ok) => (ok ? activeBlock(db as DatabaseClient, String(c.lender_id)) : null)),
  ]);
  const view = claimJson(c, viewer);
  if (events.rows.some((e) => PREPARED.includes(e.kind) && String(e.author_user_id) === String(viewer.userId))) view.canDecide = false;
  const files = await caseFilesFor(db, 'CLAIM', events.rows.map((e) => String(e.id)));
  return {
    claim: view,
    nomineeChangedSince: view.onFile.name !== now.nominee.name || view.onFile.relationship !== now.nominee.relationship || view.onFile.contact !== now.nominee.contact,
    accountBlocked: Boolean(block),
    canOpenFiles: has(NOMINEE_FILE_ROLES, viewer.auth.role),
    events: events.rows.map((e) => ({ id: String(e.id), kind: e.kind, body: e.body as string | null, author: staffLabel(e.author_user_id, e.author_role, viewer.userId, e.display_name), at: new Date(e.created_at).toISOString(), files: files.get(String(e.id)) || [] })),
  };
}

/** Claims this person could decide: under review, and neither recorded nor sent by them. */
export async function nomineeClaimsToDecide(db: Db, userId: number): Promise<number> {
  if (!(await nomineeClaimsReady(db))) return 0;
  return Number((await db.query<any>(`SELECT COUNT(*)::int AS n FROM nominee_claims WHERE status = 'UNDER_REVIEW' AND recorded_by_user_id <> $1 AND sent_for_review_by_user_id IS DISTINCT FROM $1
      AND NOT EXISTS (SELECT 1 FROM nominee_claim_events e WHERE e.claim_id = nominee_claims.id AND e.author_user_id = $1 AND e.kind = ANY($2::text[]));`, [userId, PREPARED])).rows[0].n);
}

/** Open claims on one lender, for the mark on their staff page. */
export async function openClaimsFor(db: Db, lenderId: string) {
  if (!/^\d{1,18}$/.test(lenderId) || !(await nomineeClaimsReady(db))) return [];
  return (await db.query<any>(`SELECT reference, status FROM nominee_claims WHERE lender_id = $1 AND status <> 'REJECTED' ORDER BY id DESC;`, [lenderId])).rows
    .map((r) => ({ reference: String(r.reference), status: String(r.status) }));
}
