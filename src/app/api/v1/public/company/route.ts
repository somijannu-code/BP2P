// Phase 100: GET /api/v1/public/company — public, no sign-in. The approved company name, address, support contacts and
// complaint officer, which RBI rules require on public pages. Never who entered or approved them.
import { NextResponse } from 'next/server';
import { publicCompany } from '@/lib/company/public-details';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ success: true, ...(await publicCompany()) }, { headers: { 'Cache-Control': 'public, max-age=60' } });
}
