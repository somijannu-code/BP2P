import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { getDb } from '@/db/client';
import { SANDBOX_BANNER_KEY, noticeText } from '@/lib/staff/system-settings';
import { ADMIN_ROLE_DEFINITIONS, AdminRbacService } from '@/lib/admin/admin-rbac';
import { portalForRole } from '@/lib/auth/portal-routing';

export const dynamic = 'force-dynamic';

/** Phase 92: the staff console notice (System settings). Never blocks the console. */
async function staffNotice(): Promise<string | null> {
  try {
    const row = (await (await getDb()).query<any>(`SELECT config_value FROM platform_system_config WHERE config_key = $1;`, [SANDBOX_BANNER_KEY])).rows[0];
    return row?.config_value?.enabled === false ? null : noticeText(row?.config_value) || null;
  } catch {
    return null;
  }
}

/** What a signed-in customer is told here, with a link to their own area (ownArea). */
const STAFF_ONLY: Record<string, string> = {
  BORROWER: 'This area is only for Bankscart staff. You are signed in as a borrower.',
  LENDER: 'This area is only for Bankscart staff. You are signed in as a lender.',
};

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);

    if (!AdminRbacService.isPrivilegedStaffRole(auth.role)) {
      return NextResponse.json(
        {
          success: false,
          code: 'FORBIDDEN_PORTAL_ACCESS',
          error: STAFF_ONLY[auth.role] || 'This area is only for Bankscart staff. Your account cannot open it.',
          ownArea: portalForRole(auth.role),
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
        notice: await staffNotice(),
      },
      sandboxNotice:
        'PRE-REGISTRATION SANDBOX OPERATIONS PORTAL — Live RBI CoR, Banking Escrow Rails, KYC TSPs, and KMS/WORM Storage remain NOT_INTEGRATED.',
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
