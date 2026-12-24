// Phase 92: customer account blocks.
// GET  /api/v1/admin/account-blocks — accounts blocked now, and recent history.
// POST /api/v1/admin/account-blocks — { participantId, level, category, reason }: block now (one person). Lifting
//      needs a second person: see [participantId]/lift-request.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { blockCustomer, blocksSchemaReady } from '@/lib/compliance/account-blocks';
import { listBlocks } from '@/lib/compliance/account-block-views';
import { BLOCK_ROLES } from '@/lib/compliance/account-block-policy';
import { accessErrorResponse, NO_STORE } from '@/lib/staff/http';
import { staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'AUDITOR']);
    const schemaReady = await blocksSchemaReady();
    const blocks = schemaReady ? await listBlocks(staffActor(req, auth)) : { active: [], ended: [] };
    return NextResponse.json({ success: true, schemaReady, canBlock: BLOCK_ROLES.includes(auth.role), ...blocks }, { headers: NO_STORE });
  } catch (err) {
    return accessErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);
    const b = await req.json().catch(() => ({}));
    const block = await blockCustomer({ actor: staffActor(req, auth), participantId: String(b?.participantId ?? ''), level: b?.level, category: b?.category, reason: b?.reason });
    return NextResponse.json({ success: true, block }, { status: 201, headers: NO_STORE });
  } catch (err) {
    return accessErrorResponse(err);
  }
}
