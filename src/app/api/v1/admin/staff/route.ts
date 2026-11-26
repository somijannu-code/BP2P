// =============================================================================
// Phase 21 Workstream N: Controlled Staff & Access Control API
// GET   /api/v1/admin/staff -> Staff directory, role matrix, active session counts & recent auth history
// POST  /api/v1/admin/staff -> ADMIN-only provision new privileged account or trigger password recovery
// PATCH /api/v1/admin/staff -> ADMIN-only role change (delegated to StagingAuthService), activation, session revocation
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { ADMIN_ROLE_DEFINITIONS, AdminRbacService } from '@/lib/admin/admin-rbac';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';
import { UserRole } from '@/lib/auth/rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_STAFF_DIRECTORY');
    const db = await PostgresConnectionManager.getClient();

    const staffRes = await db.query<any>(
      `SELECT u.id, u.email, u.role, u.status, u.email_verified, u.mfa_enabled, u.last_login_at, u.created_at,
              (SELECT COUNT(*)::int FROM auth_sessions s WHERE s.auth_user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP) AS active_sessions_count
       FROM auth_users u
       WHERE u.role NOT IN ('BORROWER', 'LENDER')
       ORDER BY u.id ASC;`
    );

    const accessHistoryRes = await db.query<any>(
      `SELECT id, event_type, auth_user_id, actor_role, outcome, created_at
       FROM auth_audit_events
       ORDER BY created_at DESC
       LIMIT 25;`
    );

    return NextResponse.json({
      success: true,
      staff: staffRes.rows,
      roleMatrix: Object.values(ADMIN_ROLE_DEFINITIONS),
      accessHistory: accessHistoryRes.rows,
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'MANAGE_STAFF_ROLES');
    const db = await PostgresConnectionManager.getClient();
    const authService = new StagingAuthService(db);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'PROVISION').toUpperCase();

    if (action === 'REQUEST_PASSWORD_RECOVERY') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!email) {
        return NextResponse.json({ success: false, error: 'INVALID_INPUT: email is required.' }, { status: 400 });
      }
      const res = await authService.requestPasswordRecovery(email);
      await recordAdminAuditEvent({
        auth,
        actionType: 'STAFF_RECOVERY_INITIATED',
        targetEntityType: 'AUTH_USER',
        targetEntityId: email,
        client: db,
      });
      return NextResponse.json({ success: true, recoveryIssued: res.issued });
    }

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const role = String(body.role || '').toUpperCase() as UserRole;

    const created = await authService.provisionPrivilegedAccount({
      email,
      password,
      role,
      enableMfa: Boolean(body.enableMfa),
      actorAuth: auth,
    });

    await recordAdminAuditEvent({
      auth,
      actionType: 'STAFF_ACCOUNT_PROVISIONED',
      targetEntityType: 'AUTH_USER',
      targetEntityId: String(created.user.id),
      details: { role: created.user.role, mfaEnabled: created.user.mfa_enabled },
      client: db,
    });

    return NextResponse.json({ success: true, user: created.user }, { status: 201 });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'MANAGE_STAFF_ROLES');
    const db = await PostgresConnectionManager.getClient();
    const authService = new StagingAuthService(db);

    const body = await req.json().catch(() => ({}));
    const targetAuthUserId = Number(body.targetAuthUserId);
    const action = String(body.action || '').toUpperCase();

    if (!targetAuthUserId || isNaN(targetAuthUserId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'INVALID_INPUT: targetAuthUserId is required.' },
        { status: 400 }
      );
    }

    if (action === 'ASSIGN_ROLE') {
      const newRole = String(body.role || '').toUpperCase() as UserRole;
      if (!AdminRbacService.isPrivilegedStaffRole(newRole)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_ROLE', error: `INVALID_ROLE: '${newRole}' is not a valid staff role.` },
          { status: 400 }
        );
      }
      const updated = await authService.assignRoleByAdmin({
        actorAuth: auth,
        targetAuthUserId,
        newRole,
      });
      await recordAdminAuditEvent({
        auth,
        actionType: 'STAFF_ROLE_UPDATED',
        targetEntityType: 'AUTH_USER',
        targetEntityId: String(targetAuthUserId),
        details: { newRole },
        client: db,
      });
      return NextResponse.json({ success: true, user: updated });
    }

    if (action === 'UPDATE_STATUS') {
      const nextStatus = String(body.status || '').toUpperCase();
      if (!['ACTIVE', 'SUSPENDED', 'DISABLED'].includes(nextStatus)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_STATUS', error: 'INVALID_STATUS: Status must be ACTIVE, SUSPENDED, or DISABLED.' },
          { status: 400 }
        );
      }
      if (auth.authUserId && Number(auth.authUserId) === targetAuthUserId && nextStatus !== 'ACTIVE') {
        return NextResponse.json(
          { success: false, code: 'SELF_STATUS_LOCK_FORBIDDEN', error: 'SELF_ROLE_MODIFICATION_FORBIDDEN: Administrators cannot disable or suspend themselves.' },
          { status: 400 }
        );
      }
      const upd = await db.query<any>(
        `UPDATE auth_users SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND role NOT IN ('BORROWER', 'LENDER') RETURNING id, email, role, status;`,
        [nextStatus, targetAuthUserId]
      );
      if (upd.rows.length === 0) {
        return NextResponse.json({ success: false, error: 'NOT_FOUND: Staff user not found.' }, { status: 404 });
      }
      if (nextStatus !== 'ACTIVE') {
        await authService.revokeAllUserSessions(targetAuthUserId, `ADMIN_${nextStatus}`);
      }
      await recordAdminAuditEvent({
        auth,
        actionType: 'STAFF_STATUS_CHANGED',
        targetEntityType: 'AUTH_USER',
        targetEntityId: String(targetAuthUserId),
        details: { newStatus: nextStatus },
        client: db,
      });
      return NextResponse.json({ success: true, user: upd.rows[0] });
    }

    if (action === 'REVOKE_SESSIONS') {
      await authService.revokeAllUserSessions(targetAuthUserId, 'ADMIN_FORCED_REVOCATION');
      await recordAdminAuditEvent({
        auth,
        actionType: 'STAFF_SESSIONS_REVOKED',
        targetEntityType: 'AUTH_USER',
        targetEntityId: String(targetAuthUserId),
        client: db,
      });
      return NextResponse.json({ success: true, message: 'All active sessions revoked for target staff user.' });
    }

    return NextResponse.json(
      { success: false, code: 'INVALID_ACTION', error: 'INVALID_ACTION: Must be ASSIGN_ROLE, UPDATE_STATUS, or REVOKE_SESSIONS.' },
      { status: 400 }
    );
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
