import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const lenderId = BigInt(req.headers.get('x-participant-id') || body.lenderId || '2');
    const listingId = BigInt(body.listingId);
    const amountPaise = BigInt(body.amountPaise);
    const previewUuid = body.previewUuid || body.previewId || 'direct_preview';
    const explicitAffirmativeConsent = Boolean(
      body.explicitAffirmativeConsent ?? body.consentGiven ?? body.statutoryConsentAcknowledged
    );
    const ipAddress = req.headers.get('x-forwarded-for') || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'NextJS-Client';
    const idempotencyKey = req.headers.get('x-idempotency-key') || body.idempotencyKey;

    const result = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid,
      lenderId,
      listingId,
      amountPaise,
      explicitAffirmativeConsent,
      ipAddress,
      userAgent,
      idempotencyKey,
    });

    return NextResponse.json({
      success: true,
      allocationId: result.allocationId.toString(),
      listingId: result.listingId.toString(),
      loanId: result.loanId.toString(),
      lenderId: result.lenderId.toString(),
      committedAmountPaise: result.committedAmountPaise.toString(),
      remainingListingCapacityPaise: result.remainingListingCapacityPaise.toString(),
      isListingFullyFunded: result.isListingFullyFunded,
      consentUuid: result.consentUuid,
      timestamp: result.timestamp,
    }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
