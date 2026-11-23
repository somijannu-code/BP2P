import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';
import { RBACGuard } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  // Phase 21 Scope Boundary Enforcement: Lending, investment commitment, and allocation are strictly deferred to Phase 22.
  return NextResponse.json({
    success: false,
    error: 'LENDER_COMMITMENT_PROHIBITED_IN_PHASE_21',
    message: 'Lender commitment and investment allocation functionality is deferred to Phase 22. In Phase 21, the marketplace operates strictly in read-only discovery and listing inspection mode.',
  }, { status: 403 });
}
