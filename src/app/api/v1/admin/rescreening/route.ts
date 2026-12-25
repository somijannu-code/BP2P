// Phase 93: customers checked again against the sanctions lists. ADMIN and COMPLIANCE only.
// GET  — list freshness, past runs, and open possible matches.
// POST — { caseId, step: RECOMMEND, samePerson, seenKey, notes } or { caseId, step: DECIDE, agree, seen: { outcome, at }, seenKey, notes } (a different person).
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { inTx, staffActor } from '@/lib/staff/tx';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { actOnMatch, listRuns, listState, openMatchCases, rescreeningSchemaReady, rescreeningSummary, RESCREENING_MAX_DAYS } from '@/lib/compliance/rescreening';
import { NEEDS_083, NO_STORE, registerErrorResponse, typed } from '@/lib/compliance/registers-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    const actor = staffActor(req, auth);
    const db = await getDb();
    if (!(await rescreeningSchemaReady(db))) return NextResponse.json({ success: true, schemaReady: false }, { headers: NO_STORE });
    const [lists, runs, matches, summary] = await Promise.all([listState(db), listRuns(db), openMatchCases(db), rescreeningSummary(db)]);
    return NextResponse.json({
      success: true, schemaReady: true, maxDays: RESCREENING_MAX_DAYS, lists: { problem: lists.problem, sources: lists.sources }, runs, summary,
      matches: matches.map((m) => ({ ...m, recommendation: m.recommendation ? { outcome: m.recommendation.outcome, at: m.recommendation.at, notes: m.recommendation.notes, byMe: m.recommendation.by === String(actor.userId) } : null })),
    }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    const actor = staffActor(req, auth);
    const b = await req.json().catch(() => ({}));
    if (b?.step !== 'RECOMMEND' && b?.step !== 'DECIDE') throw new Error('VALIDATION_ERROR: Unknown step.');
    const notes = typed(b.notes, 'Write what you checked');
    const result = await inTx(async (tx) => {
      if (!(await rescreeningSchemaReady(tx))) throw new Error(NEEDS_083);
      const r = await actOnMatch({ caseId: String(b.caseId || ''), userId: actor.userId, step: b.step, samePerson: b.samePerson, agree: b.agree, seen: b.seen, seenKey: b.seenKey, notes }, tx);
      // The outcome stays on the case: the audit log is read by more roles than the case is.
      await recordAdminAuditEvent({ auth, client: tx, actionType: b.step === 'RECOMMEND' ? 'SANCTIONS_MATCH_RECOMMENDED' : 'SANCTIONS_MATCH_DECIDED', targetEntityType: 'COMPLIANCE_CASE', targetEntityId: String(b.caseId), ipAddress: actor.ipAddress, userAgent: actor.userAgent });
      return r;
    });
    return NextResponse.json({ success: true, result }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}
