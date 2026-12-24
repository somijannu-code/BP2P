// GET /api/v1/lender/calendar[?loan=<agreement id>] — the dates borrowers are due to pay on the signed-in lender's own
// loans, as a calendar file (Phase 94). Due dates, not promises.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireLenderParticipantId } from '@/lib/funding/lender-identity';
import { borrowerFeatureErrorResponse, json } from '@/lib/borrower/http';
import { buildCalendar, calendarHeaders } from '@/lib/calendar/ics';
import { lenderDueDates } from '@/lib/calendar/due-dates';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['LENDER']);
    const lenderId = await requireLenderParticipantId(resolveActorUserId(auth));
    const loan = req.nextUrl.searchParams.get('loan');
    const due = await lenderDueDates(await PostgresConnectionManager.getClient(), String(lenderId), loan);
    if (loan !== null && !due.loanFound) return json({ success: false, code: 'NOT_FOUND', error: 'Loan not found.' }, 404);
    if (due.events.length === 0) return json({ success: false, code: 'NO_DATES_LEFT', error: 'No repayments are due on your loans.' }, 409);
    return new NextResponse(buildCalendar('Bankscart repayments due', due.events), { status: 200, headers: calendarHeaders(loan ? `bankscart-due-dates-loan-${loan}` : 'bankscart-due-dates') });
  } catch (err) {
    return borrowerFeatureErrorResponse(err);
  }
}
