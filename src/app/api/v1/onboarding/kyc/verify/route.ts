// Phase 79: RETIRED (410 Gone). No screen or script called this route. It let any signed-in user check an arbitrary PAN or
// bank account (and filled in a made-up name), so it is withdrawn. Identity checks run inside the onboarding and identity
// verification flows. See docs/architecture/UNUSED_ROUTES.md.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function gone() {
  return NextResponse.json(
    {
      success: false,
      code: 'ROUTE_RETIRED',
      error: 'This endpoint has been retired.',
      replacement: '/api/v1/onboarding/verification/overview',
    },
    { status: 410 }
  );
}

export async function POST() {
  return gone();
}
