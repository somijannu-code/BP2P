// POST /api/v1/me/bank-account — the signed-in borrower's or lender's own payout and repayment account:
//      REQUEST { accountNumber, ifsc, password, twoStepCode?, consent: true } → checked by name, then a 24-hour wait
//      CANCEL                                                                → drops a waiting change
// GET is part of /api/v1/me/contact-details. The full account number is never returned.
import { NextRequest } from 'next/server';
import { getDb } from '@/db/client';
import { requireExactRole } from '@/lib/auth/route-auth';
import { RBACGuard } from '@/lib/auth/rbac';
import { assertContactChangeAllowed } from '@/lib/compliance/account-blocks';
import { cancelBankChange, requestBankChange } from '@/lib/customer/bank-change';
import { customerActor, customerError, customerJson } from '@/lib/customer/http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const actor = customerActor(auth);
    const body = await req.json().catch(() => ({}));
    const db = await getDb();
    switch (String(body?.action || '')) {
      case 'REQUEST':
        await assertContactChangeAllowed(db, { authUserId: actor.authUserId });
        return customerJson({
          waiting: await requestBankChange(db, actor, {
            accountNumber: body.accountNumber, ifsc: body.ifsc, password: body.password, twoStepCode: body.twoStepCode, consent: body.consent,
            ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0].trim(), userAgent: req.headers.get('user-agent') || undefined,
          }),
        });
      case 'CANCEL':
        return customerJson({ cancelled: await cancelBankChange(db, actor) });
      default:
        throw new Error('INVALID_ACTION: Unknown action.');
    }
  } catch (err) {
    return customerError(err, 'Could not change your bank account.');
  }
}
