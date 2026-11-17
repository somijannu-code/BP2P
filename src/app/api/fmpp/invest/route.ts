import { NextResponse } from 'next/server';

/**
 * Model A Regulatory Barrier: Fractional Match Peer Portfolio (FMPP) / Auto-Invest
 * RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform
 * (Reserve Bank) Directions, 2025 (Reference: RBI/DOR/2025-26/370, dated 28 November 2025)
 * strictly prohibits automated investment pooling, algorithmic auto-diversification, and blind peer portfolios.
 * All P2P investments must occur via manual marketplace selection with individual explicit affirmative consent.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error:
        'Model A Compliance Violation: Automated investment pooling (FMPP / Auto-Invest) is deactivated in compliance with RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370). All investments require individual manual listing selection and explicit affirmative consent.',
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
