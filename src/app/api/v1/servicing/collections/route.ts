import { NextRequest, NextResponse } from 'next/server';
import { reviewNoteText, missingReviewNoteResponse } from '@/lib/http/review-note';
import { CollectionsService } from '@/lib/servicing/collections';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(request);
    // Collections cases only accessible to Collections staff, Operations, or Admin
    requireExactRole(auth, ['OPERATIONS', 'ADMIN', 'COLLECTIONS', 'SYSTEM']);

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') || undefined;
    const priority = searchParams.get('priority') || undefined;
    const officerId = searchParams.get('officer_id') || undefined;
    const caseId = searchParams.get('case_id');

    if (caseId) {
      const details = await CollectionsService.getCaseDetails(parseInt(caseId, 10));
      if (!details) {
        return NextResponse.json({ success: false, error: 'Case not found' }, { status: 404 });
      }
      const safeDetails = JSON.parse(
        JSON.stringify(details, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({ success: true, data: safeDetails });
    }

    const cases = await CollectionsService.listCases({ status, priority, officerId });
    const safeCases = JSON.parse(
      JSON.stringify(cases, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      count: safeCases.length,
      data: safeCases,
    });
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return RBACGuard.handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(request);
    RBACGuard.requireCsrfForCookieMutation(request, auth);
    requireExactRole(auth, ['OPERATIONS', 'ADMIN', 'COLLECTIONS', 'SYSTEM']);

    const body = await request.json();
    const { actionType, caseId, notes, payload } = body;

    if (!caseId) {
      return NextResponse.json({ success: false, error: 'caseId is required' }, { status: 400 });
    }

    // The acting officer is always the signed-in user (a body-supplied officerId is ignored).
    const actor = String(auth.userId);

    if (actionType === 'ASSIGN_OFFICER') {
      const updatedCase = await CollectionsService.assignOfficer(caseId, actor);
      const safeCase = JSON.parse(
        JSON.stringify(updatedCase, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({ success: true, data: safeCase });
    }

    if (actionType === 'RECORD_ACTION') {
      const actionNote = reviewNoteText(notes || payload?.notes);
      const actionNoteError = missingReviewNoteResponse(actionNote, 'what happened on this contact');
      if (actionNoteError) return actionNoteError;
      const action = await CollectionsService.recordAction(caseId, {
        actionType: payload.actionType || 'PHONE_CALL',
        contactChannel: payload.contactChannel,
        borrowerResponse: payload.borrowerResponse,
        notes: actionNote,
        officerId: actor,
      });
      return NextResponse.json({ success: true, data: action });
    }

    if (actionType === 'RECORD_PTP') {
      const ptp = await CollectionsService.registerPromiseToPay(caseId, {
        promisedAmountPaise: BigInt(payload.promisedAmountPaise),
        promisedDate: payload.promisedDate,
        notes: notes || payload.notes,
        officerId: actor,
      });
      const safePtp = JSON.parse(
        JSON.stringify(ptp, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({ success: true, data: safePtp });
    }

    if (actionType === 'RESOLVE') {
      const resolveNote = reviewNoteText(notes);
      const resolveNoteError = missingReviewNoteResponse(resolveNote, 'how this case was resolved');
      if (resolveNoteError) return resolveNoteError;
      const resolved = await CollectionsService.resolveCase(caseId, resolveNote, actor);
      const safeResolved = JSON.parse(
        JSON.stringify(resolved, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({ success: true, data: safeResolved });
    }

    return NextResponse.json(
      {
        success: false,
        error: 'Invalid actionType. Supported: ASSIGN_OFFICER, RECORD_ACTION, RECORD_PTP, RESOLVE',
      },
      { status: 400 }
    );
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return RBACGuard.handleAuthError(error);
  }
}
