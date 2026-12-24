import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';
import { AccessRequests } from '@/lib/staff/access-requests';
import { staffActor } from '@/lib/staff/tx';
import { MIN_REVIEW_NOTE_LENGTH } from '@/lib/http/review-note';

/**
 * POST /api/v1/auth/revoke
 * Allows an authenticated user to revoke all of their own sessions,
 * OR an authenticated ADMIN to revoke any target user's sessions.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const body = await req.json().catch(() => ({}));
    const db = await getDb();
    const authService = new StagingAuthService(db);

    let targetAuthUserId = auth.authUserId;
    if (body.targetAuthUserId !== undefined) {
      if (auth.role !== 'ADMIN' && Number(body.targetAuthUserId) !== auth.authUserId) {
        return NextResponse.json(
          { success: false, code: 'UNAUTHORIZED_ROLE_ACTION', error: 'Only ADMIN may revoke another user session.' },
          { status: 403 }
        );
      }
      targetAuthUserId = Number(body.targetAuthUserId);
    }

    const why = String(body.reason || '').replace(/^ADMIN_REVOKE:\s*/, '').trim();
    // Phase 92: signing someone else out needs a reason; for a colleague it is also written to the audit log.
    const reasonNeeded = () => NextResponse.json(
      { success: false, code: 'VALIDATION_ERROR', error: `Write why you are signing this person out (at least ${MIN_REVIEW_NOTE_LENGTH} characters).` },
      { status: 400 }
    );

    if (body.sessionId && (auth.role === 'ADMIN' || body.sessionId === auth.sessionId)) {
      if (body.sessionId !== auth.sessionId && why.length < MIN_REVIEW_NOTE_LENGTH) return reasonNeeded();
      await authService.logoutSession(String(body.sessionId), body.reason || 'EXPLICIT_REVOCATION');
      return NextResponse.json({ success: true, revokedSessionId: body.sessionId });
    }

    if (!targetAuthUserId) {
      return NextResponse.json({ success: false, error: 'Missing target user id for revocation.' }, { status: 400 });
    }

    if (targetAuthUserId !== auth.authUserId) {
      if (why.length < MIN_REVIEW_NOTE_LENGTH) return reasonNeeded();
      const staff = await db.query(`SELECT 1 FROM auth_users WHERE id = $1 AND role NOT IN ('BORROWER', 'LENDER');`, [targetAuthUserId]);
      if (staff.rows.length) {
        return NextResponse.json({ success: true, targetAuthUserId, revokedCount: await AccessRequests.signOutStaff(staffActor(req, auth), { targetAuthUserId, reason: why }) });
      }
    }

    const revokedCount = await authService.revokeAllUserSessions(
      targetAuthUserId,
      body.reason || 'USER_OR_ADMIN_REVOKE_ALL'
    );

    return NextResponse.json({
      success: true,
      targetAuthUserId,
      revokedCount,
    });
  } catch (err: any) {
    return RBACGuard.handleAuthError(err);
  }
}
