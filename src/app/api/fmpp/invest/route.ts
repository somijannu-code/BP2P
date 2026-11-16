import { NextResponse } from 'next/server';

/**
 * Model A Regulatory Barrier: Fractional Match Peer Portfolio (FMPP) / Auto-Invest
 * RBI Master Directions (NBFC-P2P Directions, updated August 2024) strictly prohibit
 * automated investment pooling, algorithmic auto-diversification, and blind peer portfolios.
 * All P2P investments must occur via manual marketplace selection with individual explicit affirmative consent.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error:
        'Model A Compliance Violation: Automated investment pooling (FMPP / Auto-Invest) is deactivated in compliance with RBI NBFC-P2P Directions (August 2024 amendments). All investments require individual manual listing selection and explicit affirmative consent.',
      code: 'FMPP_AUTO_INVEST_PROHIBITED',
    },
    { status: 403 }
  );
}

export async function GET() {
  return NextResponse.json(
    {
      success: false,
      error: 'FMPP is decommissioned under Model A regulatory architecture.',
      code: 'FMPP_DECOMMISSIONED',
    },
    { status: 403 }
  );
}
