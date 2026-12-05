// =============================================================================
// Phase 57.2: DECOMMISSIONED legacy SQLite prototype route (/api/simulate/monthly-cycle).
// Fails closed with HTTP 410 for every method. See src/lib/legacy/decommissioned-route.ts
// and docs/implementation/phase-57/ for the governed /api/v1 replacement.
// =============================================================================

import { decommissionedLegacyRouteResponse } from '@/lib/legacy/decommissioned-route';

export const dynamic = 'force-dynamic';

const ROUTE_PATH = '/api/simulate/monthly-cycle';

export async function GET(req: Request) {
  return decommissionedLegacyRouteResponse(req, ROUTE_PATH);
}

export async function POST(req: Request) {
  return decommissionedLegacyRouteResponse(req, ROUTE_PATH);
}

export async function PUT(req: Request) {
  return decommissionedLegacyRouteResponse(req, ROUTE_PATH);
}

export async function PATCH(req: Request) {
  return decommissionedLegacyRouteResponse(req, ROUTE_PATH);
}

export async function DELETE(req: Request) {
  return decommissionedLegacyRouteResponse(req, ROUTE_PATH);
}
