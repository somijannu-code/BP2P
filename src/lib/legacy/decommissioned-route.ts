// =============================================================================
// Phase 57.2: Legacy SQLite Prototype Route Decommissioning
// The original prototype (src/lib/db.ts + lendenclub_p2p.db) exposed
// unauthenticated customer-wallet, direct-funding and simulated-KYC endpoints.
// These contradict AGENTS.md rules 3 (no customer-held wallets), 11 (no
// floating-point money), 17 (independent payment confirmation) and the Model A
// commitment controls. Every such route now fails closed with HTTP 410 Gone and
// an audit record. This module deliberately imports nothing from '@/lib/db'.
// =============================================================================

import { NextResponse } from 'next/server';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export const LEGACY_ROUTE_DECOMMISSIONED_CODE = 'LEGACY_PROTOTYPE_ROUTE_DECOMMISSIONED';

export interface DecommissionedRouteSpec {
  /** Public path of the decommissioned legacy route, e.g. '/api/escrow/deposit'. */
  path: string;
  /** Where the governed equivalent lives (or why none exists). */
  replacement: string;
}

/** Registry of every decommissioned legacy route (used by tests and the phase report). */
export const DECOMMISSIONED_LEGACY_ROUTES: Record<string, DecommissionedRouteSpec> = {
  '/api/escrow/deposit': {
    path: '/api/escrow/deposit',
    replacement:
      'None. Customer-held wallets are prohibited; lender funds move only through the trustee escrow flow (sandbox while LIVE_ESCROW_ENABLED=false).',
  },
  '/api/escrow/withdraw': {
    path: '/api/escrow/withdraw',
    replacement:
      'None. Customer-held wallets are prohibited; remittances move only through the trustee escrow flow (sandbox while LIVE_ESCROW_ENABLED=false).',
  },
  '/api/marketplace/fund': {
    path: '/api/marketplace/fund',
    replacement: '/api/v1/lender/commitments (Model A manual commitment with eligibility, exposure and consent checks)',
  },
  '/api/borrower/apply': {
    path: '/api/borrower/apply',
    replacement: '/api/v1/loan-requests (underwriting + maker-checker governed lifecycle)',
  },
  '/api/kyc/verify': {
    path: '/api/kyc/verify',
    replacement: '/api/v1/onboarding/verification/{pan,bank,ckyc} (verification cases with maker-checker review)',
  },
  '/api/simulate/monthly-cycle': {
    path: '/api/simulate/monthly-cycle',
    replacement: '/api/v1/servicing/payments/simulate (sandbox servicing simulation with ledger integrity)',
  },
  '/api/pin': {
    path: '/api/pin',
    replacement: '/api/v1/auth/session and /api/v1/auth/login (TOTP MFA)',
  },
  '/api/state': {
    path: '/api/state',
    replacement: '/api/v1/auth/session plus the /api/v1 borrower, lender and marketplace endpoints',
  },
};

export function decommissionedLegacyRouteResponse(req: Request, routePath: string): NextResponse {
  const spec = DECOMMISSIONED_LEGACY_ROUTES[routePath];
  const method = (req?.method || 'UNKNOWN').toUpperCase();
  const clientIp = req?.headers?.get?.('x-client-ip') || 'unknown';

  StructuredLogger.audit('LEGACY_PROTOTYPE_ROUTE_BLOCKED', 'anonymous', routePath, 'DENIED', {
    method,
    clientIp,
  });

  return NextResponse.json(
    {
      success: false,
      code: LEGACY_ROUTE_DECOMMISSIONED_CODE,
      error: `The legacy prototype endpoint ${routePath} has been permanently decommissioned.`,
      replacement: spec ? spec.replacement : 'See /api/v1',
    },
    { status: 410, headers: { 'Cache-Control': 'no-store' } }
  );
}
