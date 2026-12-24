// =============================================================================
// Phase 21 Workstream N: Controlled Staff & Access Control API
// GET   /api/v1/admin/staff -> Staff directory, role matrix, active session counts & recent auth history
// POST  /api/v1/admin/staff -> ADMIN-only: ask for a new staff member to be invited (Phase 92), or email a password reset
// PATCH /api/v1/admin/staff -> ADMIN-only. Role change and turning an account back on create a request that a different
//                               person approves (Phase 92); suspend, sign out and display name are immediate.
// No admin ever sets or sees a colleague's password or authenticator key.
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { isEmailDeliveryConfigured, sendPasswordResetEmail } from '@/lib/notifications/auth-emails';
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { ADMIN_ROLE_DEFINITIONS, AdminRbacService } from '@/lib/admin/admin-rbac';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { normalizeDisplayName } from '@/lib/admin/staff-names';
import { AccessRequests, accessSchemaReady, eligibleApprovers } from '@/lib/staff/access-requests';
import { StaffSetupLinks, assertEmailUnused } from '@/lib/staff/setup-links';
import { accessErrorResponse, NO_STORE } from '@/lib/staff/http';
import { staffActor } from '@/lib/staff/tx';

function invalidName(err: unknown) {
  const msg = err instanceof Error ? err.message : '';
  return /^INVALID_DISPLAY_NAME/.test(msg) ? NextResponse.json({ success: false, code: 'INVALID_DISPLAY_NAME', error: redactInternal(msg) }, { status: 400 }) : null;
}

/** Refused permissions keep the admin portal's usual answer; everything else uses the staff-access mapping. */
function staffError(err: any) {
  return /^(ADMIN_RBAC_DENIED|CSRF_)/.test(String(err?.message || '')) ? AdminRbacService.handleError(err) : accessErrorResponse(err);
}

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_STAFF_DIRECTORY');
    const db = await PostgresConnectionManager.getClient();

    const staffRes = await db.query<any>(
      `SELECT u.id, u.email, u.display_name, u.role, u.status, u.email_verified, u.mfa_enabled, u.last_login_at, u.created_at,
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

    const viewer = staffActor(req, auth);
    const schemaReady = await accessSchemaReady(db);
    return NextResponse.json({
      success: true,
      staff: staffRes.rows,
      roleMatrix: Object.values(ADMIN_ROLE_DEFINITIONS),
      accessHistory: accessHistoryRes.rows,
      schemaReady,
      viewerId: String(viewer.userId),
      emailConfigured: isEmailDeliveryConfigured(),
      setupLinks: schemaReady ? await StaffSetupLinks.listOpen(db) : [],
      // Who could approve a request made by this viewer, so the screen can say when nobody can.
      approvers: await eligibleApprovers(db, 'STAFF_ROLE_CHANGE', [viewer.userId], false, viewer.userId),
    }, { headers: NO_STORE });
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
      const known = await db.query(`SELECT 1 FROM auth_users WHERE LOWER(email) = $1 AND role NOT IN ('BORROWER', 'LENDER');`, [email]);
      const res = known.rows.length ? await authService.requestPasswordRecovery(email) : { issued: false };
      await recordAdminAuditEvent({
        auth,
        actionType: 'STAFF_RECOVERY_INITIATED',
        targetEntityType: 'AUTH_USER',
        targetEntityId: email,
        client: db,
      });
      // Phase 71: the reset link goes to the staff member by email; never returned here.
      const emailDelivery = !isEmailDeliveryConfigured()
        ? 'NOT_CONFIGURED'
        : res.issued && res.recoveryToken
        ? await sendPasswordResetEmail(db, { email, rawToken: res.recoveryToken })
        : 'NOT_SENT';
      return NextResponse.json({
        success: true,
        recoveryIssued: res.issued,
        emailDelivery,
        message:
          emailDelivery === 'SENT'
            ? 'A password reset link was emailed to this staff member.'
            : emailDelivery === 'NOT_CONFIGURED'
            ? "Email isn't set up yet, so no reset link could be sent."
            : emailDelivery === 'NOT_SENT'
            ? 'No account matches that email.'
            : "We couldn't send the reset email right now. Please try again.",
      });
    }

    if (action !== 'INVITE' && action !== 'PROVISION') {
      return NextResponse.json({ success: false, code: 'INVALID_ACTION', error: 'Unknown action.' }, { status: 400 });
    }
    await assertEmailUnused(db, String(body.email || ''));
    if (body.password !== undefined) {
      throw new Error("PASSWORD_NOT_ACCEPTED: Staff choose their own password from the link they receive. Don't send one here.");
    }
    const request = await AccessRequests.inviteStaff(staffActor(req, auth), body);
    return NextResponse.json({ success: true, pendingApproval: true, request }, { status: 202, headers: NO_STORE });
  } catch (err: any) {
    return staffError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'MANAGE_STAFF_ROLES');
    const db = await PostgresConnectionManager.getClient();

    const body = await req.json().catch(() => ({}));
    const targetAuthUserId = Number(body.targetAuthUserId);
    const action = String(body.action || '').toUpperCase();

    if (!targetAuthUserId || isNaN(targetAuthUserId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'INVALID_INPUT: targetAuthUserId is required.' },
        { status: 400 }
      );
    }

    const actor = staffActor(req, auth);
    const byRequest = (request: unknown) => NextResponse.json({ success: true, pendingApproval: true, request }, { status: 202, headers: NO_STORE });

    if (action === 'ASSIGN_ROLE') {
      return byRequest(await AccessRequests.changeRole(actor, { targetAuthUserId, role: body.role, reason: body.reason }));
    }

    if (action === 'UPDATE_STATUS') {
      if (String(body.status || '').toUpperCase() === 'ACTIVE') {
        return byRequest(await AccessRequests.reactivate(actor, { targetAuthUserId, reason: body.reason }));
      }
      const user = await AccessRequests.suspendStaff(actor, { targetAuthUserId, status: body.status, reason: body.reason });
      return NextResponse.json({ success: true, user });
    }

    if (action === 'SET_DISPLAY_NAME') {
      let displayName: string | null;
      try { displayName = normalizeDisplayName(body.displayName); } catch (e) { return invalidName(e)!; }
      const before = await db.query<any>(`SELECT display_name FROM auth_users WHERE id = $1 AND role NOT IN ('BORROWER', 'LENDER');`, [targetAuthUserId]);
      if (before.rows.length === 0) {
        return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'NOT_FOUND: Staff user not found.' }, { status: 404 });
      }
      const upd = await db.query<any>(
        `UPDATE auth_users SET display_name = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND role NOT IN ('BORROWER', 'LENDER') RETURNING id, display_name, role, status;`,
        [displayName, targetAuthUserId]
      );
      await recordAdminAuditEvent({
        auth,
        actionType: 'STAFF_DISPLAY_NAME_UPDATED',
        targetEntityType: 'AUTH_USER',
        targetEntityId: String(targetAuthUserId),
        details: { previousDisplayName: before.rows[0].display_name ?? null, displayName },
        client: db,
      });
      return NextResponse.json({ success: true, user: upd.rows[0] });
    }

    if (action === 'REVOKE_SESSIONS') {
      const revokedCount = await AccessRequests.signOutStaff(actor, { targetAuthUserId, reason: body.reason });
      return NextResponse.json({ success: true, revokedCount });
    }

    return NextResponse.json(
      { success: false, code: 'INVALID_ACTION', error: 'INVALID_ACTION: Must be ASSIGN_ROLE, UPDATE_STATUS, SET_DISPLAY_NAME, or REVOKE_SESSIONS.' },
      { status: 400 }
    );
  } catch (err: any) {
    return staffError(err);
  }
}
