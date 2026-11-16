import { NextRequest, NextResponse } from 'next/server';
import { CollectionsService } from '@/lib/servicing/collections';

export async function GET(request: NextRequest) {
  try {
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
      data: safeCases
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch collection cases' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { actionType, caseId, officerId = 'COLLECTIONS_AGENT', notes, payload } = body;

    if (!caseId) {
      return NextResponse.json({ success: false, error: 'caseId is required' }, { status: 400 });
    }

    if (actionType === 'ASSIGN_OFFICER') {
      const updatedCase = await CollectionsService.assignOfficer(caseId, officerId);
      const safeCase = JSON.parse(
        JSON.stringify(updatedCase, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({ success: true, data: safeCase });
    }

    if (actionType === 'RECORD_ACTION') {
      const action = await CollectionsService.recordAction(caseId, {
        actionType: payload.actionType || 'PHONE_CALL',
        contactChannel: payload.contactChannel,
        borrowerResponse: payload.borrowerResponse,
        notes: notes || payload.notes || 'Routine follow-up',
        officerId
      });
      return NextResponse.json({ success: true, data: action });
    }

    if (actionType === 'RECORD_PTP') {
      const ptp = await CollectionsService.recordPromiseToPay(caseId, {
        promisedAmountPaise: BigInt(payload.promisedAmountPaise),
        promisedDate: payload.promisedDate,
        notes: notes || payload.notes,
        officerId
      });
      const safePtp = JSON.parse(
        JSON.stringify(ptp, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({ success: true, data: safePtp });
    }

    if (actionType === 'RESOLVE') {
      const resolved = await CollectionsService.resolveCase(caseId, notes || 'Resolved', officerId);
      const safeResolved = JSON.parse(
        JSON.stringify(resolved, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({ success: true, data: safeResolved });
    }

    return NextResponse.json(
      { success: false, error: 'Invalid actionType. Supported: ASSIGN_OFFICER, RECORD_ACTION, RECORD_PTP, RESOLVE' },
      { status: 400 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Collection action failed' },
      { status: 500 }
    );
  }
}
