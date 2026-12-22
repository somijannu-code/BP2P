// Phase 79: RETIRED (410 Gone). No screen or script called this route. It took the login id as the participant id
// (falling back to participant 1) and saved drafts for any application id sent in the body, so it is withdrawn.
// Onboarding runs through /api/v1/onboarding/borrower, /api/v1/onboarding/lender and /api/v1/onboarding/progress. See docs/architecture/UNUSED_ROUTES.md.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function gone() {
  return NextResponse.json(
    {
      success: false,
      code: 'ROUTE_RETIRED',
      error: 'This endpoint has been retired.',
      replacement: '/api/v1/onboarding/progress',
    },
    { status: 410 }
  );
}

export async function GET() {
  return gone();
}

export async function POST() {
  return gone();
}
