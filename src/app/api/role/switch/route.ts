// =============================================================================
// Persona switch — PERMANENTLY RETIRED (Phase 62).
// The prototype let a developer flag mint a session for any role. Every environment
// now uses real authentication (/api/v1/auth/login), so this route always refuses and
// records the attempt. It no longer touches the legacy SQLite prototype (src/lib/db.ts).
// =============================================================================

import { NextResponse } from 'next/server';
import { SessionManager } from '@/lib/auth/session';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export async function POST(req: Request) {
  let requestedRole: unknown = null;
  try {
    requestedRole = (await req.json())?.role ?? null;
  } catch {
    requestedRole = null;
  }
  StructuredLogger.audit('DEV_PERSONA_SWITCH_BLOCKED', 'anonymous', '/api/role/switch', 'DENIED', {
    nodeEnv: process.env.NODE_ENV,
    appEnv: SessionManager.getAppEnv(),
    requestedRole: typeof requestedRole === 'string' ? requestedRole.slice(0, 32) : null,
    reason: 'PERSONA_SWITCH_RETIRED',
  });
  return NextResponse.json(
    {
      success: false,
      code: 'PERSONA_SWITCH_DISABLED',
      error: 'Persona switching has been retired. Sign in via /api/v1/auth/login with a real account.',
    },
    { status: 403 }
  );
}
