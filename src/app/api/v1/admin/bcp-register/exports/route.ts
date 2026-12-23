// POST /api/v1/admin/bcp-register/exports — Phase 87: ask for a servicing register.
// Body: { purpose: BCP_DRILL | REGULATOR_INSPECTION, recipient, notes }. A different person approves it.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { BcpRegisterService } from '@/lib/bcp/register-exports';
import { actorFrom, bcpErrorResponse, exportRowJson } from '../http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    const b = await req.json().catch(() => ({}));
    const row = await BcpRegisterService.request({
      actor: actorFrom(req, auth),
      purpose: typeof b.purpose === 'string' ? b.purpose : '',
      recipient: typeof b.recipient === 'string' ? b.recipient : '',
      notes: typeof b.notes === 'string' ? b.notes : '',
    });
    return NextResponse.json({ success: true, export: exportRowJson(row) }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return bcpErrorResponse(err);
  }
}
