// Phase 91: nominee claims recorded by staff when a family member tells us a lender has died.
// GET  /api/v1/admin/nominee-claims — every claim. ?lookup=<lender number>: that lender's nominee on file.
//      ?lenderId=<number>: only the claims on that lender, for the mark on the lender's page.
// POST /api/v1/admin/nominee-claims — { lenderId, name, contact, relationship, dateOfDeath, documents, note }: record one.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { caseErrorResponse, NO_STORE } from '@/lib/cases/http';
import { NOMINEE_RECORD_ROLES } from '@/lib/compliance/nominee-claim-policy';
import { listNomineeClaims, lookUpLender, nomineeClaimsReady, openClaimsFor, recordNomineeClaim } from '@/lib/compliance/nominee-claims';
import { inTx, staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'GRO', 'AUDITOR']);
    const db = await PostgresConnectionManager.getClient();
    const sp = req.nextUrl.searchParams;
    if (sp.has('lookup')) return NextResponse.json({ success: true, lender: await lookUpLender(db, String(sp.get('lookup'))) }, { headers: NO_STORE });
    if (sp.has('lenderId')) return NextResponse.json({ success: true, open: await openClaimsFor(db, String(sp.get('lenderId'))) }, { headers: NO_STORE });
    const schemaReady = await nomineeClaimsReady(db);
    return NextResponse.json({
      success: true, schemaReady, canRecord: (NOMINEE_RECORD_ROLES as readonly string[]).includes(auth.role),
      claims: schemaReady ? await listNomineeClaims(db, staffActor(req, auth)) : [],
    }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'GRO']);
    const b = await req.json().catch(() => ({}));
    const id = await inTx((tx) => recordNomineeClaim(tx, staffActor(req, auth), {
      lenderId: String(b?.lenderId ?? ''), name: b?.name, contact: b?.contact, relationship: b?.relationship, dateOfDeath: b?.dateOfDeath, documents: b?.documents, note: b?.note,
    }));
    return NextResponse.json({ success: true, id }, { status: 201, headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}
