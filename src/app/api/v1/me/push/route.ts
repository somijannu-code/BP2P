// /api/v1/me/push — phone alerts on this browser for the signed-in borrower or lender (Phase 94).
//   GET                              is it set up, and the public key a browser needs
//   POST { action: 'on', subscription }    switch on for this browser
//   POST { action: 'check', endpoint }     each visit: keep it tied to this sign-in; says whether it is this login's
//   POST { action: 'off', endpoint }       switch off for this browser
// Only the caller's own browsers can be reached. Off until the keys are set and migration 081 is applied.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';
import { PostgresConnectionManager } from '@/db/client';
import { pushConfig, isPushEndpoint } from '@/lib/notifications/web-push/config';
import { addBrowser, pushSchemaReady, refreshBrowser, removeBrowser, validSubscription } from '@/lib/notifications/web-push/service';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';

export const dynamic = 'force-dynamic';

const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

function errorResponse(err: unknown) {
  return authErrorResponse(err) ?? reply({ success: false, code: 'PUSH_ERROR', error: 'We couldn’t change phone alerts. Please try again.' }, 500);
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const keys = pushConfig();
    const ready = keys !== null && (await pushSchemaReady(await PostgresConnectionManager.getClient()));
    return reply({ success: true, available: ready, publicKey: ready ? keys.publicKey : null });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const userId = resolveActorUserId(auth);
    const limited = await throttle(req, THROTTLE_RULES.phoneAlerts, String(userId));
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const db = await PostgresConnectionManager.getClient();
    if (!pushConfig() || !(await pushSchemaReady(db))) return reply({ success: false, code: 'PUSH_NOT_AVAILABLE', error: 'Phone alerts are not set up yet.' }, 409);
    const sessionId = auth.sessionId ?? null;
    if (body?.action === 'on') {
      if (!validSubscription(body.subscription)) return reply({ success: false, code: 'VALIDATION_ERROR', error: 'This browser can’t receive alerts from us.' }, 400);
      await addBrowser(db, userId, sessionId, body.subscription);
      return reply({ success: true, on: true });
    }
    if (!isPushEndpoint(body?.endpoint)) return reply({ success: false, code: 'VALIDATION_ERROR', error: 'This browser can’t receive alerts from us.' }, 400);
    if (body.action === 'check') return reply({ success: true, on: (await refreshBrowser(db, userId, sessionId, body.endpoint)) === 'KEPT' });
    if (body.action === 'off') {
      await removeBrowser(db, userId, body.endpoint);
      return reply({ success: true, on: false });
    }
    return reply({ success: false, code: 'VALIDATION_ERROR', error: 'Choose on or off.' }, 400);
  } catch (err) {
    return errorResponse(err);
  }
}
