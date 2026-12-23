// =============================================================================
// Phase 24: Customer DPDP Privacy Governance API (Borrower & Lender Self-Service)
// GET  /api/v1/privacy/requests -> Own DPDP DSAR/Erasure tickets, retention & live eligibility
// POST /api/v1/privacy/requests -> Submit DSAR_EXPORT, DATA_CORRECTION, or ERASURE_REQUEST
// Strict IDOR/BOLA prevention: participantId resolved solely from verified session.
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager, DatabaseClient } from '@/db/client';
import { PrivacyGovernanceService } from '@/lib/security/privacy-governance';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';

export const dynamic = 'force-dynamic';

const submitSchema = z.object({
  requestType: z.enum(['DSAR_EXPORT', 'DATA_CORRECTION', 'ERASURE_REQUEST']),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters.').max(1000),
  requestedFields: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
});

type ResolvedSession =
  | { ok: false; error: NextResponse }
  | { ok: true; auth: Awaited<ReturnType<typeof RBACGuard.extractAuthVerified>>; authUserId: number; participantId: number; db: DatabaseClient };

async function resolveParticipantForSession(req: NextRequest): Promise<ResolvedSession> {
  const auth = await RBACGuard.extractAuthVerified(req);
  if (!auth.isAuthenticated) {
    return { ok: false, error: NextResponse.json({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' }, { status: 401 }) };
  }

  if (auth.role !== 'BORROWER' && auth.role !== 'LENDER') {
    return {
      ok: false,
      error: NextResponse.json(
        { success: false, code: 'FORBIDDEN_ROLE', error: 'Self-service DPDP requests are scoped to Borrower and Lender accounts.' },
        { status: 403 }
      ),
    };
  }

  const authUserId = auth.authUserId || Number(auth.userId);
  if (!authUserId || isNaN(authUserId)) {
    return { ok: false, error: NextResponse.json({ success: false, code: 'INVALID_SESSION', error: 'Invalid session identity.' }, { status: 401 }) };
  }

  const db = await PostgresConnectionManager.getClient();
  const userRes = await db.query<{ participant_id: string | null }>(
    `SELECT participant_id FROM auth_users WHERE id = $1 LIMIT 1;`,
    [authUserId.toString()]
  );

  const participantId = userRes.rows[0]?.participant_id ? Number(userRes.rows[0].participant_id) : null;
  if (!participantId || isNaN(participantId)) {
    return {
      ok: false,
      error: NextResponse.json(
        {
          success: false,
          code: 'PARTICIPANT_NOT_ONBOARDED',
          error: 'Complete participant onboarding before submitting DPDP privacy or erasure requests.',
        },
        { status: 409 }
      ),
    };
  }

  return { ok: true, auth, authUserId, participantId, db };
}

export async function GET(req: NextRequest) {
  try {
    const resolved = await resolveParticipantForSession(req);
    if (!resolved.ok) return resolved.error;
    const { participantId, db } = resolved;

    const [requestsRes, retentionRes, erasureEligibility] = await Promise.all([
      db.query<any>(
        `SELECT id, request_uuid, participant_id, request_type, status, reason,
                requested_fields, evaluation_snapshot, export_sha256,
                maker_recommendation, checker_decision, checker_notes,
                created_at, updated_at
         FROM dpdp_data_subject_requests
         WHERE participant_id = $1
         ORDER BY created_at DESC
         LIMIT 50;`,
        [participantId]
      ),
      db.query<any>(
        `SELECT id, record_category, entity_type, trigger_type, trigger_date,
                retention_start_date, retention_end_date, retention_status,
                is_legal_hold, legal_hold_reason, created_at
         FROM record_retention_entries
         WHERE participant_id = $1
         ORDER BY retention_end_date DESC
         LIMIT 25;`,
        [participantId]
      ),
      PrivacyGovernanceService.evaluateErasureRequest(participantId, db),
    ]);

    return NextResponse.json({
      success: true,
      participantId,
      erasureEligibility,
      retentionEntries: retentionRes.rows,
      requests: requestsRes.rows,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'PRIVACY_FETCH_ERROR', error: redactInternal(err.message) || 'Unable to load privacy governance records.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const resolved = await resolveParticipantForSession(req);
    if (!resolved.ok) return resolved.error;
    const { auth, authUserId, participantId, db } = resolved;

    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const limited = await throttle(req, THROTTLE_RULES.privacyRequest, String(authUserId));
    if (limited) return limited;

    const rawBody = await req.json().catch(() => ({}));
    const parsed = submitSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_INPUT',
          error: parsed.error.issues[0]?.message || 'Invalid DPDP privacy request payload.',
        },
        { status: 400 }
      );
    }

    const result = await PrivacyGovernanceService.submitDataSubjectRequest({
      participantId,
      authUserId,
      actorRole: auth.role,
      requestType: parsed.data.requestType,
      reason: parsed.data.reason,
      requestedFields: parsed.data.requestedFields,
      ipAddress: req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || undefined,
      dbClient: db,
    });

    return NextResponse.json(
      {
        success: true,
        request: result.request,
        exportPayload: result.exportPayload || null,
        erasureEvaluation: result.erasureEvaluation || null,
      },
      { status: 201 }
    );
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.includes('CSRF_') || msg.includes('FORBIDDEN') || msg.includes('Unauthorized')) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json(
      { success: false, code: 'PRIVACY_SUBMIT_ERROR', error: redactInternal(msg) || 'Failed to submit privacy request.' },
      { status: 500 }
    );
  }
}
