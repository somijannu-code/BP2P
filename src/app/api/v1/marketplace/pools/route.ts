// =============================================================================
// Model A Regulatory Boundary: Automated Pooling Rejection Route
// Regulatory Citation: RBI NBFC-P2P Master Directions 2025 Paragraph 34 & Model A
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return handleForbiddenPooling();
}

export async function POST(req: NextRequest) {
  return handleForbiddenPooling();
}

function handleForbiddenPooling() {
  return NextResponse.json(
    {
      success: false,
      code: 'AUTOMATED_POOLING_PROHIBITED',
      error:
        'Model A Regulatory Mandate: Bankscart operates strictly under Model A (Manual Marketplace & Explicit Individual Lender Selection). Automated pooling, portfolio syndication, and blind pools are strictly prohibited under RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 34.',
      regulatoryAuthority: 'RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 34',
      operatingModel: 'Model A — Manual Marketplace & Explicit Individual Lender Affirmative Selection',
    },
    { status: 403 }
  );
}
