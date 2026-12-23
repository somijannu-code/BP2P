// GET /api/v1/admin/bcp-register — Phase 87 business-continuity servicing register (RBI P2P Directions 2025
// paras 56 and 58): what a register would contain now (counts and totals only), past exports, and who may act.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { BcpRegisterService, BCP_MAKER_ROLES, BCP_CHECKER_ROLES, BCP_EXPORT_TTL_DAYS, HANDOVER_BLOCK_REASON } from '@/lib/bcp/register-exports';
import { REGISTER_LIMITATIONS } from '@/lib/bcp/servicing-register';
import { actorFrom, bcpErrorResponse, exportRowJson } from './http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER', 'AUDITOR']);
    const actor = actorFrom(req, auth);
    const schemaReady = await BcpRegisterService.schemaReady();
    const [preview, exports, lastApprovedAt] = await Promise.all([
      BcpRegisterService.preview(),
      schemaReady ? BcpRegisterService.list() : Promise.resolve([] as any[]),
      schemaReady ? BcpRegisterService.lastApproved() : Promise.resolve(null),
    ]);
    return NextResponse.json(
      {
        success: true,
        schemaReady,
        preview,
        lastApprovedAt,
        exports: exports.map(exportRowJson),
        policy: {
          makerRoles: BCP_MAKER_ROLES,
          checkerRoles: BCP_CHECKER_ROLES,
          fileKeptDays: BCP_EXPORT_TTL_DAYS,
          handoverBlockedReason: HANDOVER_BLOCK_REASON,
          limitations: REGISTER_LIMITATIONS,
        },
        viewer: {
          userId: String(actor.userId),
          canRequest: (BCP_MAKER_ROLES as readonly string[]).includes(auth.role),
          canApprove: (BCP_CHECKER_ROLES as readonly string[]).includes(auth.role),
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return bcpErrorResponse(err);
  }
}
