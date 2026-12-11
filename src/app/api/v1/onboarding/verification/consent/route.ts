// =============================================================================
// Bankscart Verification Consent Endpoint
// POST   /api/v1/onboarding/verification/consent -> Affirmative consent grant
// DELETE /api/v1/onboarding/verification/consent -> Consent withdrawal
// Phase 18 / 18.1: DPDP Act 2023 Explicit Affirmative Verification Consent Lifecycle
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { VerificationService } from '@/lib/kyc/verification-service';
import { ConsentManagementService } from '@/lib/consent/manager';
import { SecurityCrypto } from '@/lib/security/crypto';
import { canonicalConsentText } from '@/lib/consent/consent-texts';
import { PostgresConnectionManager } from '@/db/client';

// F65-33 (Phase 65): CSRF on cookie-authenticated mutations; the consent text is the server's
// versioned catalogue text (client text ignored); purpose must be in the catalogue; audited.
async function auditConsent(db: any, p: { actorId: number; role: string; action: string; target: string; ip: string; ua: string; details: Record<string, unknown> }) {
  await db.query(
    `INSERT INTO audit_events (actor_id, actor_role, action_type, target_entity_type, target_entity_id, ip_address, user_agent, details)
     VALUES ($1, $2, $3, 'CUSTOMER_CONSENT', $4, $5, $6, $7::jsonb);`,
    [p.actorId, p.role.slice(0, 50), p.action, p.target.slice(0, 64), p.ip.slice(0, 45), p.ua.slice(0, 500), JSON.stringify(p.details)]
  );
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    const participantId = auth.userId ? parseInt(auth.userId, 10) : authUserId;

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId) || !participantId) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to record verification consent.' },
        { status: 401 }
      );
    }
    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    SecurityCrypto.assertNoRawAadhaar(body);
    const { purposeCode, affirmative } = body;

    if (!purposeCode || typeof purposeCode !== 'string') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Missing or invalid purposeCode.' },
        { status: 400 }
      );
    }

    if (affirmative !== true) {
      return NextResponse.json(
        {
          success: false,
          code: 'AFFIRMATIVE_ACTION_REQUIRED',
          error: 'Affirmative opt-in required. Pre-checked boxes or inferred consent are prohibited under DPDP Act §6.',
        },
        { status: 400 }
      );
    }

    const ipAddress = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'Bankscart-Client';

    const db: any = await PostgresConnectionManager.getClient();
    let canonical;
    try {
      canonical = await canonicalConsentText(db, purposeCode);
    } catch (e: any) {
      return NextResponse.json({ success: false, code: 'UNKNOWN_CONSENT_PURPOSE', error: redactInternal(e.message) }, { status: 400 });
    }

    const result = await db.withTransaction(async (tx: any) => {
      const r = await VerificationService.recordConsent({
        authUserId,
        participantId,
        purposeCode: canonical.purposeCode,
        consentText: canonical.text,
        ipAddress,
        userAgent,
        clientDb: tx,
      });
      await auditConsent(tx, {
        actorId: authUserId, role: String(auth.role || 'UNKNOWN'), action: 'CONSENT_GRANTED', target: String(r.consentRecordId),
        ip: ipAddress, ua: userAgent,
        details: { participantId, purposeCode: canonical.purposeCode, consentVersion: canonical.version, clientTextIgnored: body.consentText !== undefined },
      });
      return r;
    });

    return NextResponse.json({
      success: true,
      consentRecordId: result.consentRecordId,
      message: `Consent recorded successfully for ${purposeCode}.`,
    });
  } catch (err: any) {
    const isAadhaarErr = err.message?.includes('AADHAAR_STORAGE_PROHIBITED');
    return NextResponse.json(
      {
        success: false,
        code: isAadhaarErr ? 'AADHAAR_STORAGE_PROHIBITED' : 'CONSENT_ERROR',
        error: redactInternal(err.message) || 'Failed to record consent.',
      },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    const participantId = auth.userId ? parseInt(auth.userId, 10) : authUserId;

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId) || !participantId) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to withdraw consent.' },
        { status: 401 }
      );
    }
    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    SecurityCrypto.assertNoRawAadhaar(body);
    const { purposeCode } = body;

    if (!purposeCode || typeof purposeCode !== 'string') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Missing or invalid purposeCode.' },
        { status: 400 }
      );
    }

    const ipAddress = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'Bankscart-Client';
    const db: any = await PostgresConnectionManager.getClient();
    const result = await db.withTransaction(async (tx: any) => {
      const r = await ConsentManagementService.withdrawConsent(participantId, purposeCode, tx);
      await auditConsent(tx, {
        actorId: authUserId, role: String(auth.role || 'UNKNOWN'), action: 'CONSENT_WITHDRAWN', target: String(participantId),
        ip: ipAddress, ua: userAgent,
        details: { participantId, purposeCode, idempotent: r.idempotent, listingsPaused: r.listingsPaused ?? [], listingsRetained: r.listingsRetained ?? [] },
      });
      return r;
    });

    return NextResponse.json({
      success: true,
      message: result.message,
      withdrawnAt: result.withdrawnAt,
      idempotent: result.idempotent,
      listingNotice: result.listingNotice,
    });
  } catch (err: any) {
    const isStatutoryRequired = err.message?.includes('Processing Required by Law') || err.message?.includes('Mandatory Purpose Block');
    return NextResponse.json(
      {
        success: false,
        code: isStatutoryRequired ? 'STATUTORY_OBLIGATION_NON_WITHDRAWABLE' : 'WITHDRAWAL_ERROR',
        error: redactInternal(err.message) || 'Failed to withdraw consent.',
      },
      { status: 400 }
    );
  }
}
