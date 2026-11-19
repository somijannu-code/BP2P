// =============================================================================
// Sandbox Persona Switch Route — STRICTLY DISABLED IN STAGING & PRODUCTION
// Phase 13 Workstream A: Requires explicit dev-only flag in local development.
// Never exposes unrestricted role escalation in staging or production builds.
// =============================================================================

import { NextResponse } from 'next/server';
import { switchRole } from '@/lib/db';
import { SessionManager } from '@/lib/auth/session';
import { UserRole } from '@/lib/auth/rbac';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export async function POST(req: Request) {
  if (!SessionManager.isDevPersonaSwitchAllowed()) {
    StructuredLogger.audit('DEV_PERSONA_SWITCH_BLOCKED', 'anonymous', '/api/role/switch', 'DENIED', {
      nodeEnv: process.env.NODE_ENV,
      appEnv: SessionManager.getAppEnv(),
    });
    return NextResponse.json(
      {
        success: false,
        code: 'PERSONA_SWITCH_DISABLED',
        error:
          'Sandbox persona switching is disabled in this environment. Authenticate via /api/v1/auth/login with verified credentials.',
      },
      { status: 403 }
    );
  }

  try {
    const { role } = await req.json();
    const validRoles: UserRole[] = [
      'LENDER',
      'BORROWER',
      'ADMIN',
      'OPERATIONS',
      'COMPLIANCE',
      'GRO',
      'COLLECTIONS',
    ];

    if (!validRoles.includes(role as UserRole)) {
      return NextResponse.json({ success: false, error: 'Invalid role' }, { status: 400 });
    }

    // Prohibit unauthenticated escalation to privileged internal roles (SEC-06)
    if (role !== 'BORROWER' && role !== 'LENDER') {
      return NextResponse.json(
        {
          success: false,
          code: 'PRIVILEGED_ROLE_SWITCH_BLOCKED',
          error: `Switching to privileged role '${role}' is prohibited via persona switch. Authenticate via /api/v1/auth/login with verified credentials.`,
        },
        { status: 403 }
      );
    }

    let userId = '101';
    if (role === 'BORROWER') {
      userId = '101';
    } else if (role === 'LENDER') {
      userId = '201';
    }

    const { csrfToken, csrfTokenHash } = SessionManager.generateCsrfToken();
    const token = SessionManager.createSessionToken(userId, role as UserRole, 3600, {
      csrfTokenHash,
      authMethod: 'dev_persona',
    });
    const user =
      role === 'LENDER' || role === 'BORROWER' || role === 'ADMIN'
        ? switchRole(role as any)
        : switchRole('ADMIN');

    const res = NextResponse.json({ success: true, user, csrfToken });
    SessionManager.setSessionCookies(res, token, csrfToken, 3600);
    return res;
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
