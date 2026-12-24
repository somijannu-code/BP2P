// GET  /api/v1/me/contact-details — the signed-in borrower's or lender's own mobile, email and bank account:
//      confirmed or not, any change in progress, and what can be changed now.
// POST /api/v1/me/contact-details — { action, ... }:
//      START { kind: MOBILE | EMAIL, newValue, password, twoStepCode? } → a code goes to the new contact
//      RESEND                                                            → another code
//      CONFIRM { code }                                                  → makes the change
//      CANCEL                                                            → drops it
// The code itself is never returned or logged. In the sandbox `delivery` says it went to the staff outbox.
import { NextRequest } from 'next/server';
import { getDb } from '@/db/client';
import { assertContactChangeAllowed } from '@/lib/compliance/account-blocks';
import { requireExactRole } from '@/lib/auth/route-auth';
import { RBACGuard } from '@/lib/auth/rbac';
import { cancelContactChange, confirmContactChange, contactOverview, resendContactCode, startContactChange } from '@/lib/customer/contact-change';
import { bankOverview } from '@/lib/customer/bank-change';
import { customerActor, customerError, customerJson } from '@/lib/customer/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const actor = customerActor(auth);
    const db = await getDb();
    const { login, ...contact } = await contactOverview(db, actor.authUserId);
    return customerJson({ ...contact, bank: await bankOverview(db, login.participantId) });
  } catch (err) {
    return customerError(err, 'Could not load your contact and bank details.');
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const actor = customerActor(auth);
    const body = await req.json().catch(() => ({}));
    const db = await getDb();
    // A blocked account cannot start or finish a change; it can still cancel one.
    if (['START', 'RESEND', 'CONFIRM'].includes(String(body?.action || ''))) await assertContactChangeAllowed(db, { authUserId: actor.authUserId });
    switch (String(body?.action || '')) {
      case 'START':
        return customerJson(await startContactChange(db, actor, { kind: body.kind, newValue: body.newValue, password: body.password, twoStepCode: body.twoStepCode }));
      case 'RESEND':
        return customerJson(await resendContactCode(db, actor));
      case 'CONFIRM':
        return customerJson(await confirmContactChange(db, actor, body.code));
      case 'CANCEL':
        await cancelContactChange(db, actor);
        return customerJson({ cancelled: true });
      default:
        throw new Error('INVALID_ACTION: Unknown action.');
    }
  } catch (err) {
    return customerError(err, 'Could not change your contact details.');
  }
}
