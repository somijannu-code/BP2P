// GET / PUT /api/v1/me/language — the signed-in borrower's or lender's language (Phase 75).
// PUT body: { language: 'en' | 'hi' }. Also sets the bkc_lang cookie so the portal follows at once.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';
import { getLanguageForUser, setLanguageForUser } from '@/lib/i18n/preference';
import { LANG_COOKIE } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

function errorResponse(err: unknown) {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.startsWith('INVALID_LANGUAGE')) return NextResponse.json({ success: false, code: 'INVALID_LANGUAGE', error: 'Choose English or Hindi.' }, { status: 400 });
  return NextResponse.json({ success: false, code: 'LANGUAGE_ERROR', error: 'Could not update your language.' }, { status: 500 });
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const r = await getLanguageForUser(resolveActorUserId(auth));
    return NextResponse.json({ success: true, ...r });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER', 'LENDER']);
    const body = await req.json().catch(() => ({}));
    const r = await setLanguageForUser(resolveActorUserId(auth), body?.language);
    const res = NextResponse.json({ success: true, ...r });
    res.cookies.set(LANG_COOKIE, r.language, { path: '/', maxAge: 31536000, sameSite: 'lax' });
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
