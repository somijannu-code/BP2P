// Phase 84: the signed-in lender's saved marketplace searches.
// GET → list. POST { name, criteria, alertsEnabled? } → save (max 10). PATCH { id, alertsEnabled } →
// alerts on/off. DELETE ?id= → remove. Own data only (lender id from the session, never the request).
// Saving a search or getting an alert never invests: each loan is still chosen and confirmed by hand.
import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { SavedSearchService } from '@/lib/lender/saved-searches';
import { savedSearchError, lenderOnly } from '../watchlist/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = lenderOnly(await LenderAuthHelper.resolveLender(req));
    const searches = await SavedSearchService.list(await PostgresConnectionManager.getClient(), ctx.lenderId);
    return NextResponse.json({ success: true, searches });
  } catch (err) {
    return savedSearchError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = lenderOnly(await LenderAuthHelper.resolveLender(req));
    RBACGuard.requireCsrfForCookieMutation(req, ctx.auth);
    const body = await req.json().catch(() => ({}));
    const search = await SavedSearchService.create(await PostgresConnectionManager.getClient(), ctx.lenderId, body || {});
    return NextResponse.json({ success: true, search }, { status: 201 });
  } catch (err) {
    return savedSearchError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = lenderOnly(await LenderAuthHelper.resolveLender(req));
    RBACGuard.requireCsrfForCookieMutation(req, ctx.auth);
    const body = await req.json().catch(() => ({}));
    const search = await SavedSearchService.setAlerts(await PostgresConnectionManager.getClient(), ctx.lenderId, String(body?.id ?? ''), Boolean(body?.alertsEnabled));
    return NextResponse.json({ success: true, search });
  } catch (err) {
    return savedSearchError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = lenderOnly(await LenderAuthHelper.resolveLender(req));
    RBACGuard.requireCsrfForCookieMutation(req, ctx.auth);
    const id = new URL(req.url).searchParams.get('id') || '';
    return NextResponse.json({ success: true, ...(await SavedSearchService.remove(await PostgresConnectionManager.getClient(), ctx.lenderId, id)) });
  } catch (err) {
    return savedSearchError(err);
  }
}
