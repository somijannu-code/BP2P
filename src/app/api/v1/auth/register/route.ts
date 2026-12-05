// =============================================================================
// POST /api/v1/auth/register — RETIRED (Phase 64)
// Registration has a single public path: POST /api/v1/onboarding/register, which records
// explicit Terms/Privacy consent (DPDP), starts email verification and issues a tracked,
// revocable session. This legacy route created accounts without consent capture.
// =============================================================================

import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    {
      success: false,
      code: 'ENDPOINT_RETIRED',
      error: 'This endpoint has been retired. Register via POST /api/v1/onboarding/register.',
      replacement: '/api/v1/onboarding/register',
    },
    { status: 410 }
  );
}
