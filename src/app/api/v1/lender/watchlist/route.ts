// Phase 84: the signed-in lender's saved listings ("watchlist").
// GET → saved listings with their public fields. POST { listingId } → save an open listing (max 50).
// DELETE ?listingId= → remove. Saving a listing is a bookmark only; it never commits any money.
import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { WatchlistService } from '@/lib/lender/saved-searches';
import { savedSearchError, lenderOnly } from './http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = lenderOnly(await LenderAuthHelper.resolveLender(req));
    const items = await WatchlistService.list(await PostgresConnectionManager.getClient(), ctx.lenderId);
    return NextResponse.json({ success: true, items });
  } catch (err) {
    return savedSearchError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = lenderOnly(await LenderAuthHelper.resolveLender(req));
    RBACGuard.requireCsrfForCookieMutation(req, ctx.auth);
    const body = await req.json().catch(() => ({}));
    return NextResponse.json({ success: true, ...(await WatchlistService.add(await PostgresConnectionManager.getClient(), ctx.lenderId, body?.listingId)) });
  } catch (err) {
    return savedSearchError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = lenderOnly(await LenderAuthHelper.resolveLender(req));
    RBACGuard.requireCsrfForCookieMutation(req, ctx.auth);
    const listingId = new URL(req.url).searchParams.get('listingId');
    return NextResponse.json({ success: true, ...(await WatchlistService.remove(await PostgresConnectionManager.getClient(), ctx.lenderId, listingId)) });
  } catch (err) {
    return savedSearchError(err);
  }
}
