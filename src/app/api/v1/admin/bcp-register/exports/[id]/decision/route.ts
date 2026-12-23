// POST /api/v1/admin/bcp-register/exports/[id]/decision — Phase 87 checker: { decision: APPROVE|REJECT, notes }.
// A different person from the requester. Approval builds and encrypts the register and returns its key
// ONCE: the key is not stored, so it cannot be shown again.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { BcpRegisterService } from '@/lib/bcp/register-exports';
import { actorFrom, bcpErrorResponse, exportRowJson } from '../../../http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER']);
    const b = await req.json().catch(() => ({}));
    const out = await BcpRegisterService.decide({
      actor: actorFrom(req, auth),
      exportId: String(id),
      decision: typeof b.decision === 'string' ? b.decision : '',
      notes: typeof b.notes === 'string' ? b.notes : '',
    });
    return NextResponse.json(
      {
        success: true,
        export: exportRowJson(out.export),
        key: out.key,
        keyNotice: out.key ? 'Copy this key now and give it to the register holder by a different channel from the file. It is not stored and cannot be shown again.' : null,
        reconciliation: 'reconciliation' in out ? out.reconciliation : null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return bcpErrorResponse(err);
  }
}
