// Phase 93: any staff member can tell compliance about something that looks wrong. They get no case number and
// can't see what happens next.
// GET  — whether the form can be used. POST — { concern, customers?, loanReference? }.
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { staffActor } from '@/lib/staff/tx';
import { submitConcern, suspiciousSchemaReady } from '@/lib/compliance/suspicious-activity';
import { NO_STORE, registerErrorResponse } from '@/lib/compliance/registers-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'KYC_OFFICER', 'UNDERWRITER', 'COMPLIANCE', 'FINANCE_OPERATOR', 'GRO', 'COLLECTIONS', 'AUDITOR']);
    return NextResponse.json({ success: true, schemaReady: await suspiciousSchemaReady(await getDb()) }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'KYC_OFFICER', 'UNDERWRITER', 'COMPLIANCE', 'FINANCE_OPERATOR', 'GRO', 'COLLECTIONS', 'AUDITOR']);
    const b = await req.json().catch(() => ({}));
    await submitConcern(staffActor(req, auth), { concern: b?.concern, customers: b?.customers, loanReference: b?.loanReference });
    return NextResponse.json({ success: true }, { status: 201, headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}
