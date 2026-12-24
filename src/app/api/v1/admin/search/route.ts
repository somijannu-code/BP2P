// Phase 95: POST /api/v1/admin/search { q } — the staff console's search. POST, so a name, PAN or mobile number never
// lands in an address bar, a proxy log or the browser history. Every staff role may call it; each kind of result is
// returned only to roles that can open it. Limited per person, and recorded without the text.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { globalSearch, SearchInputError } from '@/lib/admin/global-search';
import { redactInternal } from '@/lib/http/safe-error';
import { throttle } from '@/lib/security/request-throttle';

export const dynamic = 'force-dynamic';

const LIMIT = { bucket: 'staff-search', max: 60, windowSeconds: 60 };
const noStore = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_EXECUTIVE_OVERVIEW');
    const limited = await throttle(req, LIMIT, `user:${auth.authUserId || auth.userId}`);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const db = await PostgresConnectionManager.getClient();
    return NextResponse.json({ success: true, ...(await globalSearch(db, auth, body?.q)) }, { headers: noStore });
  } catch (err: any) {
    if (err instanceof SearchInputError) return NextResponse.json({ success: false, code: 'INVALID_SEARCH', error: redactInternal(err.message) }, { status: 400, headers: noStore });
    return AdminRbacService.handleError(err);
  }
}
