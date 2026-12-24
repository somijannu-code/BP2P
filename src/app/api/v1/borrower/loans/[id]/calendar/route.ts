// GET /api/v1/borrower/loans/[id]/calendar — the EMI dates still to come on one of the signed-in borrower's own loans,
// as a calendar file with reminders (Phase 94).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { borrowerFeatureErrorResponse, json } from '@/lib/borrower/http';
import { buildCalendar, calendarHeaders } from '@/lib/calendar/ics';
import { borrowerDueDates } from '@/lib/calendar/due-dates';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    const due = await borrowerDueDates(await PostgresConnectionManager.getClient(), String(borrowerId), String(id));
    if (!due) return json({ success: false, code: 'NOT_FOUND', error: 'Loan not found.' }, 404);
    if (due.events.length === 0) return json({ success: false, code: 'NO_DATES_LEFT', error: 'There are no EMI dates left on this loan.' }, 409);
    return new NextResponse(buildCalendar(`Bankscart EMIs ${due.loan}`, due.events), { status: 200, headers: calendarHeaders(`bankscart-emi-dates-${due.loan}`) });
  } catch (err) {
    return borrowerFeatureErrorResponse(err);
  }
}
