// =============================================================================
// POST /api/v1/admin/marketplace/[id] — RETIRED (Phase 96)
// It let one member of staff put a loan in front of lenders alone. Publishing needs two people:
// POST /api/v1/admin/marketplace/listings/[id]/review. Pausing and resuming a live listing:
// POST /api/v1/marketplace/listings/[id]/pause and /resume.
// =============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_CHECKER']);
  } catch (err) {
    return RBACGuard.handleAuthError(err);
  }
  return NextResponse.json(
    {
      success: false,
      code: 'ENDPOINT_RETIRED',
      error: 'This way of publishing has been retired. A listing is recommended by one person and published by another on the Marketplace screen.',
      replacement: '/api/v1/admin/marketplace/listings/[id]/review',
    },
    { status: 410 }
  );
}
