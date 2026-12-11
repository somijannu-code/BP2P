// =============================================================================
// POST /api/v1/security/device-signal — records a Deepvue Device Intelligence verdict for the
// signed-in account (Phase 67). Verdict + opaque IDs only; no personal data.
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { redactInternal } from '@/lib/http/safe-error';

export const dynamic = 'force-dynamic';

const FLOWS = new Set(['BORROWER_ONBOARDING', 'LENDER_ONBOARDING', 'LOGIN', 'SIGNUP']);
const ACTIONS = new Set(['ALLOW', 'REVIEW', 'BLOCK', 'UNAVAILABLE']);
const OPAQUE_ID = /^[A-Za-z0-9_.:-]{1,128}$/;

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const body = await req.json().catch(() => ({}));
    const flow = String(body.flow || '').toUpperCase();
    const action = String(body.action || '').toUpperCase();
    if (!FLOWS.has(flow) || !ACTIONS.has(action)) {
      return NextResponse.json({ success: false, code: 'VALIDATION_ERROR', error: 'VALIDATION_ERROR: flow or action is not recognised.' }, { status: 400 });
    }
    const visitorId = typeof body.visitorId === 'string' && OPAQUE_ID.test(body.visitorId) ? body.visitorId : null;
    const requestId = typeof body.requestId === 'string' && OPAQUE_ID.test(body.requestId) ? body.requestId : null;
    const authUserId = Number(auth.authUserId || 0);
    if (!Number.isInteger(authUserId) || authUserId <= 0) {
      return NextResponse.json({ success: false, code: 'AUTH_REQUIRED', error: 'AUTH_REQUIRED: Sign in again.' }, { status: 401 });
    }
    // For customers the verified session principal (userId) is the participant id.
    const participantId = (auth.role === 'BORROWER' || auth.role === 'LENDER') && /^\d+$/.test(String(auth.userId)) ? String(auth.userId) : null;
    const db = await PostgresConnectionManager.getClient();
    await db.query(
      `INSERT INTO device_risk_signals (auth_user_id, participant_id, flow, action, visitor_id, request_id)
       VALUES ($1, $2, $3, $4, $5, $6);`,
      [authUserId, participantId, flow, action, visitorId, requestId]
    );
    return NextResponse.json({ success: true });
  } catch (err: any) {
    const msg = err?.message || 'Could not record the device check.';
    const status = /AUTH|SESSION|TOKEN/i.test(msg) ? 401 : 500;
    return NextResponse.json({ success: false, code: status === 401 ? 'AUTH_REQUIRED' : 'INTERNAL_ERROR', error: redactInternal(msg) }, { status });
  }
}
