// Phase 93: suspicious-activity register. ADMIN and COMPLIANCE only; every look is recorded.
// GET  — cases and automatic patterns to look at.
// POST — { key, outcome: CASE_OPENED | NOT_SUSPICIOUS, reason }: what a person decided about a pattern.
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { staffActor } from '@/lib/staff/tx';
import { listCases, suspiciousSchemaReady } from '@/lib/compliance/suspicious-activity';
import { openIndicators, reviewIndicator } from '@/lib/compliance/suspicious-indicators';
import { NO_STORE, registerErrorResponse } from '@/lib/compliance/registers-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    const db = await getDb();
    if (!(await suspiciousSchemaReady(db))) return NextResponse.json({ success: true, schemaReady: false }, { headers: NO_STORE });
    const [cases, indicators] = [await listCases(staffActor(req, auth)), await openIndicators(db, 100)];
    return NextResponse.json({ success: true, schemaReady: true, cases, indicators }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    const caseId = await reviewIndicator(staffActor(req, auth), await req.json().catch(() => ({})));
    return NextResponse.json({ success: true, caseId }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}
