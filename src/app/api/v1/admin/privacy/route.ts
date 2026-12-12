// =============================================================================
// Phase 24: Admin & Compliance DPDP Privacy & PMLA Retention Governance API
// GET  /api/v1/admin/privacy -> Queue, retention policies, active entries, Legal Holds
// POST /api/v1/admin/privacy -> MAKER_RECOMMEND, CHECKER_DECIDE, PLACE_LEGAL_HOLD, RELEASE_LEGAL_HOLD
// Enforces AdminRbacService permissions, CSRF, Maker-Checker dual control & audit trail.
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { PrivacyGovernanceService } from '@/lib/security/privacy-governance';

export const dynamic = 'force-dynamic';

const adminActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('MAKER_RECOMMEND'),
    requestId: z.number().int().positive(),
    recommendation: z.enum([
      'APPROVE_ERASURE',
      'APPROVE_CORRECTION',
      'DENY_STATUTORY_RETENTION',
      'DENY_ACTIVE_CONTRACT',
      'DENY_LEGAL_HOLD',
      'REJECT',
    ]),
    notes: z.string().trim().min(10, 'Write the reason for your decision in your own words (at least 10 characters).').max(1000),
  }),
  z.object({
    action: z.literal('CHECKER_DECIDE'),
    requestId: z.number().int().positive(),
    decision: z.enum([
      'APPROVE',
      'DENY_STATUTORY_RETENTION',
      'DENY_ACTIVE_CONTRACT',
      'DENY_LEGAL_HOLD',
      'REJECT',
    ]),
    notes: z.string().trim().min(10, 'Write the reason for your decision in your own words (at least 10 characters).').max(1000),
  }),
  z.object({
    action: z.literal('PLACE_LEGAL_HOLD'),
    participantId: z.number().int().positive(),
    reason: z.string().trim().min(5).max(500),
  }),
  z.object({
    action: z.literal('RELEASE_LEGAL_HOLD'),
    entryId: z.string().uuid(),
    releaseNote: z.string().trim().min(10, 'Write why the hold can be released (at least 10 characters).').max(500),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_PRIVACY_GOVERNANCE');
    const db = await PostgresConnectionManager.getClient();

    const [requestsRes, policiesRes, entriesRes, commencementRes] = await Promise.all([
      db.query<any>(
        `SELECT r.*, p.participant_type, p.status AS participant_status
         FROM dpdp_data_subject_requests r
         JOIN participants p ON p.id = r.participant_id
         ORDER BY CASE r.status WHEN 'SUBMITTED' THEN 1 WHEN 'UNDER_REVIEW' THEN 2 WHEN 'MAKER_RECOMMENDED' THEN 3 ELSE 4 END, r.created_at DESC
         LIMIT 100;`
      ),
      db.query<any>(`SELECT * FROM record_retention_policies ORDER BY record_category ASC;`),
      db.query<any>(
        `SELECT e.*, p.participant_type
         FROM record_retention_entries e
         LEFT JOIN participants p ON p.id = e.participant_id
         ORDER BY e.is_legal_hold DESC, e.retention_end_date DESC
         LIMIT 100;`
      ),
      db.query<any>(
        `SELECT provision_section, provision_title, commencement_status, scheduled_commencement_date, platform_implementation_status
         FROM dpdp_commencement_register
         ORDER BY scheduled_commencement_date ASC;`
      ),
    ]);

    return NextResponse.json({
      success: true,
      governanceBoundaryNotice:
        'PMLA 2002 §12(1) 5-year mandatory retention, active contract checks, and Legal Holds supersede DPDP erasure requests.',
      requests: requestsRes.rows,
      policies: policiesRes.rows,
      retentionEntries: entriesRes.rows,
      dpdpCommencement: commencementRes.rows,
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));
    const parsed = adminActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_INPUT',
          error: parsed.error.issues[0]?.message || 'Invalid privacy governance action payload.',
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const db = await PostgresConnectionManager.getClient();
    const ipAddress = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || undefined;

    if (data.action === 'MAKER_RECOMMEND') {
      const auth = await AdminRbacService.authorize(req, 'RECOMMEND_PRIVACY_GOVERNANCE');
      const actorId = auth.authUserId || Number(auth.userId);
      const updated = await PrivacyGovernanceService.makerReviewRequest({
        requestId: data.requestId,
        makerUserId: actorId,
        makerRole: auth.role,
        recommendation: data.recommendation,
        notes: data.notes,
        ipAddress,
        userAgent,
        dbClient: db,
      });
      return NextResponse.json({ success: true, request: updated });
    }

    if (data.action === 'CHECKER_DECIDE') {
      const auth = await AdminRbacService.authorize(req, 'MANAGE_PRIVACY_GOVERNANCE');
      const actorId = auth.authUserId || Number(auth.userId);
      const updated = await PrivacyGovernanceService.checkerDecideRequest({
        requestId: data.requestId,
        checkerUserId: actorId,
        checkerRole: auth.role,
        decision: data.decision,
        notes: data.notes,
        ipAddress,
        userAgent,
        dbClient: db,
      });
      return NextResponse.json({ success: true, request: updated });
    }

    if (data.action === 'PLACE_LEGAL_HOLD') {
      const auth = await AdminRbacService.authorize(req, 'MANAGE_PRIVACY_GOVERNANCE');
      const actorId = auth.authUserId || Number(auth.userId);
      const entry = await PrivacyGovernanceService.placeParticipantLegalHold({
        participantId: data.participantId,
        reason: data.reason,
        actorUserId: actorId,
        actorRole: auth.role,
        ipAddress,
        userAgent,
        dbClient: db,
      });
      return NextResponse.json({ success: true, retentionEntry: entry });
    }

    const auth = await AdminRbacService.authorize(req, 'MANAGE_PRIVACY_GOVERNANCE');
    const actorId = auth.authUserId || Number(auth.userId);
    const entry = await PrivacyGovernanceService.releaseParticipantLegalHold({
      entryId: data.entryId,
      releaseNote: data.releaseNote,
      actorUserId: actorId,
      actorRole: auth.role,
      ipAddress,
      userAgent,
      dbClient: db,
    });
    return NextResponse.json({ success: true, retentionEntry: entry });
  } catch (err: any) {
    if (err.message?.includes('MAKER_CHECKER_SELF_APPROVAL_PROHIBITED')) {
      return NextResponse.json(
        { success: false, code: 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED', error: redactInternal(err.message) },
        { status: 403 }
      );
    }
    if (err.message?.includes('ERASURE_BLOCKED_')) {
      return NextResponse.json({ success: false, code: 'ERASURE_BLOCKED', error: redactInternal(err.message) }, { status: 409 });
    }
    if (err.message?.includes('NOT_FOUND')) {
      return NextResponse.json({ success: false, code: 'NOT_FOUND', error: redactInternal(err.message) }, { status: 404 });
    }
    return AdminRbacService.handleError(err);
  }
}
