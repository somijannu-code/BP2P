import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { ADMIN_ROLE_DEFINITIONS, AdminRbacService } from '@/lib/admin/admin-rbac';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);

    if (!AdminRbacService.isPrivilegedStaffRole(auth.role)) {
      return NextResponse.json(
        {
          success: false,
          code: 'FORBIDDEN_PORTAL_ACCESS',
          error: `Role '${auth.role}' is not authorized to access the institutional administration portal.`,
        },
        { status: 403 }
      );
    }

    const roleDef = ADMIN_ROLE_DEFINITIONS[auth.role];
    const permissions = AdminRbacService.getPermissionsForRole(auth.role);

    return NextResponse.json({
      success: true,
      staff: {
        authUserId: auth.authUserId || Number(auth.userId) || null,
        userId: auth.userId,
        role: auth.role,
        roleLabel: roleDef?.label || auth.role,
        readOnly: roleDef?.readOnly ?? false,
        permissions,
      },
      sandboxNotice:
        'PRE-REGISTRATION SANDBOX OPERATIONS PORTAL — Live RBI CoR, Banking Escrow Rails, KYC TSPs, and KMS/WORM Storage remain NOT_INTEGRATED.',
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
