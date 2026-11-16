import { NextRequest, NextResponse } from 'next/server';
import { BorrowerApplicationService } from '@/lib/borrower/application';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const applicationId = BigInt(params.id);
    const app = await BorrowerApplicationService.getApplicationById(applicationId);
    if (!app) {
      return NextResponse.json({ success: false, error: 'Application not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      application: {
        ...app,
        id: app.id.toString(),
        borrowerId: app.borrowerId.toString(),
        requestedAmountPaise: app.requestedAmountPaise.toString(),
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const applicationId = BigInt(params.id);
    const body = await req.json();
    const borrowerId = BigInt(req.headers.get('x-participant-id') || body.borrowerId || '1');

    const updates: any = {};
    if (body.requestedAmountPaise) updates.requestedAmountPaise = BigInt(body.requestedAmountPaise);
    if (body.requestedTenureMonths) updates.requestedTenureMonths = Number(body.requestedTenureMonths);
    if (body.loanPurpose) updates.loanPurpose = body.loanPurpose;

    const updated = await BorrowerApplicationService.updateApplicationDraft(
      applicationId,
      borrowerId,
      updates
    );

    return NextResponse.json({
      success: true,
      application: {
        ...updated,
        id: updated.id.toString(),
        borrowerId: updated.borrowerId.toString(),
        requestedAmountPaise: updated.requestedAmountPaise.toString(),
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
