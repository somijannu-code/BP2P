import { NextRequest, NextResponse } from 'next/server';
import { BorrowerApplicationService } from '@/lib/borrower/application';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const borrowerId = BigInt(req.headers.get('x-participant-id') || body.borrowerId || body.borrowerProfileId || '1');
    const requestedAmountPaise = BigInt(body.requestedAmountPaise);
    const requestedTenureMonths = Number(body.requestedTenureMonths);
    const productId = (!body.productId || body.productId === 'PRIME_PERSONAL_V1') ? 'PERSONAL_P2P' : body.productId;
    const loanPurpose = body.loanPurpose || body.purpose || 'Personal Use';

    const draft = await BorrowerApplicationService.createDraftApplication({
      borrowerId,
      productId,
      requestedAmountPaise,
      requestedTenureMonths,
      loanPurpose,
    });

    return NextResponse.json({
      success: true,
      application: {
        ...draft,
        id: draft.id.toString(),
        borrowerId: draft.borrowerId.toString(),
        requestedAmountPaise: draft.requestedAmountPaise.toString(),
      },
    }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const borrowerId = BigInt(req.headers.get('x-participant-id') || '1');
    const apps = await BorrowerApplicationService.getBorrowerApplications(borrowerId);

    return NextResponse.json({
      success: true,
      applications: apps.map(a => ({
        ...a,
        id: a.id.toString(),
        borrowerId: a.borrowerId.toString(),
        requestedAmountPaise: a.requestedAmountPaise.toString(),
      })),
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
