// Phase 91: "I'm having trouble paying", for the signed-in borrower's own loans.
// GET  /api/v1/borrower/payment-help — running loans, and past requests with their messages.
// POST /api/v1/borrower/payment-help — { action: 'ASK', agreementId, reason, description, canPayPaise?, canPayOn? } or
//      { action: 'MESSAGE', id, message }; a form when files are attached. Changes nothing on the loan.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { caseErrorResponse, NO_STORE, ownParticipantId, readCaseBody } from '@/lib/cases/http';
import { notify } from '@/lib/notifications/lifecycle';
import { askForPaymentHelp, borrowerMessage, borrowerPaymentHelp } from '@/lib/servicing/payment-help';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { inTx } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    return NextResponse.json({ success: true, ...(await borrowerPaymentHelp(await PostgresConnectionManager.getClient(), ownParticipantId(auth))) }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = ownParticipantId(auth);
    const userId = resolveActorUserId(auth);
    const limited = await throttle(req, THROTTLE_RULES.paymentHelp, String(userId));
    if (limited) return limited;
    const { fields: f, files } = await readCaseBody(req);
    if (f.action === 'ASK') {
      const made = await inTx((tx) => askForPaymentHelp(tx, { borrowerId, userId, agreementId: String(f.agreementId || ''), reason: String(f.reason || ''), description: String(f.description || ''), canPayPaise: f.canPayPaise, canPayOn: f.canPayOn, files }));
      await notify('PAYMENT_HELP_RECEIVED', [borrowerId], { entityKey: `payment-help:${made.id}:received`, reference: made.reference });
    } else if (f.action === 'MESSAGE') await inTx((tx) => borrowerMessage(tx, { id: String(f.id || ''), borrowerId, userId, message: String(f.message || ''), files }));
    else throw new Error('VALIDATION_ERROR: Unknown action.');
    return NextResponse.json({ success: true, ...(await borrowerPaymentHelp(await PostgresConnectionManager.getClient(), borrowerId)) }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}
