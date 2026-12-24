// Phase 91: one nominee claim.
// GET  — the claim, how the claimant compares with the nominee on file, and its history.
// POST — { action: 'DOCUMENTS', documents } | { action: 'NOTE' | 'SEND_FOR_REVIEW', note } | a form with
//        action ADD_FILES, `files` and an optional note (recording roles), or
//        { action: 'SEND_BACK' | 'ACCEPT' | 'REJECT', note } (a different person, deciding roles). Records only: no
//        money, loan ownership or bank account changes.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { caseErrorResponse, NO_STORE, readCaseBody } from '@/lib/cases/http';
import { nomineeClaimDetail, workNomineeClaim } from '@/lib/compliance/nominee-claims';
import { inTx, staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'GRO', 'AUDITOR']);
    return NextResponse.json({ success: true, ...(await nomineeClaimDetail(await PostgresConnectionManager.getClient(), id, staffActor(req, auth))) }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'GRO']);
    const { fields: b, files } = await readCaseBody(req);
    await inTx((tx) => workNomineeClaim(tx, staffActor(req, auth), { id, action: String(b.action || ''), documents: b.documents, note: b.note, files }));
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}
