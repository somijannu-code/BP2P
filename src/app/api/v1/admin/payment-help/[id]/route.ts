// Phase 91: one payment-help request for staff.
// GET  — the request and its messages, internal notes included.
// POST — { action: 'REPLY' | 'NOTE' | 'CONTACT_PLAN' | 'PROMISE' | 'CLOSE', body, amountPaise?, date? } (a form with files for
//        a reply). The borrower is told of everything except a note. Never changes the loan, its EMIs or its charges.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { caseErrorResponse, NO_STORE, readCaseBody } from '@/lib/cases/http';
import { notify } from '@/lib/notifications/lifecycle';
import { paymentHelpDetail, workPaymentHelp } from '@/lib/servicing/payment-help';
import { PAYMENT_HELP_WORK_ROLES } from '@/lib/servicing/payment-help-policy';
import { inTx, staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COLLECTIONS', 'COMPLIANCE', 'GRO', 'AUDITOR']);
    const detail = await paymentHelpDetail(await PostgresConnectionManager.getClient(), id, staffActor(req, auth).userId);
    return NextResponse.json({ success: true, ...detail, canWork: (PAYMENT_HELP_WORK_ROLES as readonly string[]).includes(auth.role), canOpenFiles: (PAYMENT_HELP_WORK_ROLES as readonly string[]).includes(auth.role) }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COLLECTIONS']);
    const { fields: f, files } = await readCaseBody(req);
    const r = await inTx((tx) => workPaymentHelp(tx, { id, action: String(f.action || ''), body: f.body, amountPaise: f.amountPaise, date: f.date, files, actor: staffActor(req, auth) }));
    if (r.notifyKey) await notify('PAYMENT_HELP_UPDATE', [r.borrowerId], { entityKey: r.notifyKey, reference: r.reference });
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}
