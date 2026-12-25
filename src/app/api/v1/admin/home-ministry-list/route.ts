// Phase 97: the Home Ministry (UAPA) list. ADMIN and COMPLIANCE only.
// GET  — what is loaded, and the list waiting for approval.
// POST — { action: SUBMIT, individuals, individualsTotal, organisations, organisationsTotal } | { action: APPROVE | REJECT, id, checksum, reason }
//        (a different person) | { action: WITHDRAW, id } | { action: CONFIRM, compared: true, individualsTotal, organisationsTotal }.
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { inTx, staffActor } from '@/lib/staff/tx';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { confirmUnchanged, decideList, homeMinistrySchemaReady, homeMinistryState, NEEDS_084, submitList, withdrawList } from '@/lib/compliance/home-ministry-list';
import { NO_STORE, registerErrorResponse, typed } from '@/lib/compliance/registers-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    return NextResponse.json({ success: true, ...(await homeMinistryState(await getDb(), staffActor(req, auth).userId)) }, { headers: NO_STORE });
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
    const result = await inTx(async (tx) => {
      if (!(await homeMinistrySchemaReady(tx))) throw new Error(NEEDS_084);
      const audit = (step: string, id: string, details: Record<string, unknown> = {}) => recordAdminAuditEvent({ auth, client: tx, actionType: `HOME_MINISTRY_LIST_${step}`, targetEntityType: 'SANCTIONS_LIST', targetEntityId: id, ipAddress: actor.ipAddress, userAgent: actor.userAgent, details });
      switch (b?.action) {
        case 'SUBMIT': {
          const r = await submitList(tx, actor.userId, b);
          await audit('SENT', r.id, { individuals: r.individuals, organisations: r.organisations });
          return r;
        }
        case 'APPROVE':
        case 'REJECT': {
          const approve = b.action === 'APPROVE';
          const reason = typed(b.reason, 'Write what you checked', 10, 1000);
          const r = await decideList(tx, actor.userId, { id: b.id, approve, checksum: b.checksum, reason });
          await audit(approve ? 'APPROVED' : 'REJECTED', String(b.id), { reason, loaded: r.loaded });
          return r;
        }
        case 'WITHDRAW':
          await withdrawList(tx, actor.userId, b.id);
          return void (await audit('WITHDRAWN', String(b.id)));
        case 'CONFIRM':
          await confirmUnchanged(tx, actor.userId, b);
          return void (await audit('CONFIRMED', 'MHA_UAPA', { individuals: Number(b.individualsTotal), organisations: Number(b.organisationsTotal) }));
        default:
          throw new Error('VALIDATION_ERROR: Unknown action.');
      }
    });
    return NextResponse.json({ success: true, result: result || null }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}
