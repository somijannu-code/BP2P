// Phase 79: RETIRED (410 Gone). No screen or script called this route. Applications are scored when the borrower submits
// (/api/v1/borrower/applications/[id]/submit); re-running the engine outside the maker-checker review could change a
// decision without review, so this manual trigger is withdrawn. Staff review uses /api/v1/admin/underwriting.
// See docs/architecture/UNUSED_ROUTES.md.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function gone() {
  return NextResponse.json(
    {
      success: false,
      code: 'ROUTE_RETIRED',
      error: 'This endpoint has been retired.',
      replacement: '/api/v1/admin/underwriting',
    },
    { status: 410 }
  );
}

export async function POST() {
  return gone();
}
