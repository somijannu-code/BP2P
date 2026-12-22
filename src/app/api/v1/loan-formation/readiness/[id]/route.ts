// Phase 79: RETIRED (410 Gone). Superseded by /api/v1/operations/loan-formation/evaluations/[id], which the loan-formation
// screen uses. No screen, script or test called this route. See docs/architecture/UNUSED_ROUTES.md.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function gone() {
  return NextResponse.json(
    {
      success: false,
      code: 'ROUTE_RETIRED',
      error: 'This endpoint has been retired.',
      replacement: '/api/v1/operations/loan-formation/evaluations/[id]',
    },
    { status: 410 }
  );
}

export async function GET() {
  return gone();
}
