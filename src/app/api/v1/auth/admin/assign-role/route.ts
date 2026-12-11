import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { getDb } from '@/db/client';
import { RBACGuard, UserRole } from '@/lib/auth/rbac';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';

/**
 * POST /api/v1/auth/admin/assign-role
 * Server-side trusted role assignment. Strictly restricted to authenticated ADMIN principals.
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

    const body = await req.json();
    const targetAuthUserId = Number(body.targetAuthUserId);
    const newRole = String(body.role || '').toUpperCase() as UserRole;

    if (!targetAuthUserId || !newRole) {
      return NextResponse.json(
        { success: false, error: 'targetAuthUserId and role are required.' },
        { status: 400 }
      );
    }

    const db = await getDb();
    const authService = new StagingAuthService(db);
    const updatedUser = await authService.assignRoleByAdmin({
      actorAuth: auth,
      targetAuthUserId,
      newRole,
    });

    return NextResponse.json({
      success: true,
      user: {
        authUserId: updatedUser.id,
        email: updatedUser.email,
        role: updatedUser.role,
      },
      message: 'Role updated and all previous sessions for target user revoked.',
    });
  } catch (err: any) {
    if (err.message?.includes('USER_NOT_FOUND')) {
      return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 404 });
    }
    return RBACGuard.handleAuthError(err);
  }
}
