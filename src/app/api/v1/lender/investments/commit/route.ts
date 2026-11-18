import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';
import { RBACGuard } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const body = await req.json();

    // 1. Strict Server-Side Identity Derivation & BOLA/IDOR Protection
    const lenderId = RBACGuard.assertLenderInvestmentAuthority(auth, body.lenderId);

    const listingId = BigInt(body.listingId);
    const amountPaise = BigInt(body.amountPaise);
    const previewUuid = body.previewUuid || body.previewId;
    if (!previewUuid) {
      return NextResponse.json(
        { success: false, error: 'Preview UUID is required. Investment must be previewed prior to commitment.' },
        { status: 400 }
      );
    }

    // 2. Canonical Affirmative Consent (Paragraph 34 Borrower Approval & Paragraph 46 Risk Declaration)
    const para34BorrowerApproval = body.para34BorrowerApproval !== undefined
      ? Boolean(body.para34BorrowerApproval)
      : (body.explicitAffirmativeConsent ? true : false);

    const para46RiskDeclarationAcknowledged = body.para46RiskDeclarationAcknowledged !== undefined
      ? Boolean(body.para46RiskDeclarationAcknowledged)
      : (body.explicitAffirmativeConsent ? true : false);

    const kfsHash = body.kfsHash;
    const ipAddress = req.headers.get('x-forwarded-for') || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'NextJS-Client';
    const idempotencyKey = req.headers.get('x-idempotency-key') || body.idempotencyKey;

    const result = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid,
      lenderId,
      listingId,
      amountPaise,
      para34BorrowerApproval,
      para46RiskDeclarationAcknowledged,
      kfsHash,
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
    if (
      err.message?.includes('Unauthorized') ||
      err.message?.includes('Authentication Required') ||
      err.message?.includes('BOLA_IDOR_VIOLATION')
    ) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
