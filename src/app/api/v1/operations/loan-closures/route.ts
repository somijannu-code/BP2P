// GET  /api/v1/operations/loan-closures — disbursed loans with closure state (staff, read)
// POST /api/v1/operations/loan-closures — maker requests closure: { agreementId, notes } (notes: own words, 10+ chars)
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { P2pLoanClosureService } from '@/lib/servicing/p2p-closure';
import { closureErrorResponse } from './http';

export const dynamic = 'force-dynamic';

const READERS = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR'] as const;
const MAKERS = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER'] as const;

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, [...READERS]);
    return NextResponse.json({ success: true, loans: await P2pLoanClosureService.listForStaff() });
  } catch (err) {
    return closureErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, [...MAKERS]);
    const b = await req.json().catch(() => ({}));
    if (!/^\d+$/.test(String(b.agreementId ?? ''))) throw new Error('VALIDATION_ERROR: agreementId is required.');
    const row = await P2pLoanClosureService.requestClosure({
      agreementId: String(b.agreementId),
      makerUserId: resolveActorUserId(auth),
      notes: typeof b.notes === 'string' ? b.notes : '',
    });
    return NextResponse.json({ success: true, closure: { agreementId: String(row.agreement_id), status: row.status } }, { status: 201 });
  } catch (err) {
    return closureErrorResponse(err);
  }
}
