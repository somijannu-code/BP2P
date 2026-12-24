// Phase 93: register of outside providers.
// GET  — the register (ADMIN, COMPLIANCE, AUDITOR); ?format=csv downloads it.
// POST — add or change a provider (ADMIN, COMPLIANCE).
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { staffActor } from '@/lib/staff/tx';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { listProviders, providersCsv, providersSchemaReady, saveProvider } from '@/lib/compliance/provider-register';
import { NEEDS_083, NO_STORE, registerErrorResponse } from '@/lib/compliance/registers-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'AUDITOR']);
    const actor = staffActor(req, auth);
    const db = await getDb();
    const ready = await providersSchemaReady(db);
    if (req.nextUrl.searchParams.get('format') === 'csv') {
      if (!ready) throw new Error(NEEDS_083);
      const csv = await providersCsv(db);
      await recordAdminAuditEvent({ auth, client: db, actionType: 'PROVIDER_REGISTER_EXPORTED', targetEntityType: 'OUTSOURCED_PROVIDER', targetEntityId: 'register', ipAddress: actor.ipAddress, userAgent: actor.userAgent });
      return new NextResponse(csv, { headers: { ...NO_STORE, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="bankscart-providers-${istBusinessDate(new Date())}.csv"` } });
    }
    return NextResponse.json({ success: true, schemaReady: ready, canEdit: auth.role !== 'AUDITOR', providers: ready ? await listProviders(db, actor.userId) : [] }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    const id = await saveProvider(staffActor(req, auth), await req.json().catch(() => ({})));
    return NextResponse.json({ success: true, id }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}
