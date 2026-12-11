import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { MarketplaceService } from '@/lib/marketplace/service';
import { RBACGuard } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const body = await req.json();

    // Strict Server-Side Identity Derivation & BOLA/IDOR Protection
    const lenderId = RBACGuard.assertLenderInvestmentAuthority(auth, body.lenderId);

    // Phase 21 Scope Boundary Enforcement: Investment preview and schedules are strictly deferred to Phase 22.
    return NextResponse.json({
      success: false,
      error: 'INVESTMENT_PREVIEW_PROHIBITED_IN_PHASE_21',
      message: 'Investment schedule and KFS commitment previews are deferred to Phase 22. In Phase 21, the marketplace operates strictly in read-only discovery and listing inspection mode.',
    }, { status: 403 });
  } catch (err: any) {
    if (
      err.message?.includes('Unauthorized') ||
      err.message?.includes('Authentication Required') ||
      err.message?.includes('BOLA_IDOR_VIOLATION')
    ) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 400 });
  }
}
