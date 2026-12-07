// GET / PUT /api/v1/me/notification-preferences — the signed-in borrower's or lender's own notification
// preferences (Phase 65K). PUT body: { preferences: [{ category, channel, enabled }], source? }.
// Mandatory notices cannot be switched off (409). Only real changes are written and logged.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';
import { NotificationPreferenceService } from '@/lib/notifications/preferences';

export const dynamic = 'force-dynamic';

function errorResponse(err: unknown) {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || 'PREFERENCES_ERROR';
  const status = code === 'MANDATORY_NOTIFICATION_LOCKED' ? 409 : code === 'INVALID_PREFERENCES' ? 400 : 500;
  return NextResponse.json({ success: false, code, error: status === 500 ? 'Could not process notification preferences.' : msg }, { status });
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const prefs = await NotificationPreferenceService.get(resolveActorUserId(auth), auth.role as 'BORROWER' | 'LENDER');
    return NextResponse.json({ success: true, ...prefs });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const actor = resolveActorUserId(auth);
    const body = await req.json().catch(() => ({}));
    const source = body?.source === 'SETTINGS_UI' ? 'SETTINGS_UI' : 'API';
    const r = await NotificationPreferenceService.update(actor, auth.role as 'BORROWER' | 'LENDER', body?.preferences, source);
    return NextResponse.json({ success: true, changed: r.changed, ...r.preferences });
  } catch (err) {
    return errorResponse(err);
  }
}
