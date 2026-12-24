import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { AccessRequests } from '@/lib/staff/access-requests';
import { accessErrorResponse, NO_STORE } from '@/lib/staff/http';
import { staffActor } from '@/lib/staff/tx';

/**
 * POST /api/v1/auth/admin/assign-role
 * Asks for a staff member's role to be changed (ADMIN only). Customer accounts can never be given a staff role.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    if (auth.role !== 'ADMIN') {
      return NextResponse.json(
        {
          success: false,
          code: 'UNAUTHORIZED_ROLE_ACTION',
          error: `Role '${auth.role}' is prohibited from assigning user roles. Only ADMIN may assign privileged roles.`,
        },
        { status: 403 }
      );
    }

    // Phase 92: no one changes a role alone. This records the request; a different person approves it.
    const body = await req.json().catch(() => ({}));
    const request = await AccessRequests.changeRole(staffActor(req, auth), { targetAuthUserId: body.targetAuthUserId, role: body.role, reason: body.reason });
    return NextResponse.json(
      { success: true, pendingApproval: true, request, message: 'Asked for. A different person must approve the change before it takes effect.' },
      { status: 202, headers: NO_STORE }
    );
  } catch (err: any) {
    return accessErrorResponse(err);
  }
}
