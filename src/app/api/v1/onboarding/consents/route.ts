import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import crypto from 'crypto';
import { RBACGuard } from '@/lib/auth/rbac';
import { ConsentManagementService } from '@/lib/consent/manager';
import { canonicalConsentText } from '@/lib/consent/consent-texts';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const party = (searchParams.get('party') || 'BORROWER').toUpperCase() as 'BORROWER' | 'LENDER';

    const purposes = await ConsentManagementService.getApplicablePurposes(party);

    return NextResponse.json({
      success: true,
      purposes,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 500 });
  }
}

// F65-33 (Phase 65): cookie-authenticated mutations require CSRF; the server records its own
// versioned consent text for the purpose (any client-supplied text is ignored); the client sends
// only { purposeCode, action, affirmative: true }; the purpose must be an active catalogue entry;
// the participant can only act on their own record; every grant/withdrawal is audited.
export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const body = await req.json().catch(() => ({}));

    const participantId = RBACGuard.assertParticipantAuthority(auth, undefined, body.participantId);
    const action = body.action === undefined ? 'GRANT' : body.action;
    if (action !== 'GRANT' && action !== 'WITHDRAW') {
      return NextResponse.json({ success: false, code: 'INVALID_ACTION', error: "action must be 'GRANT' or 'WITHDRAW'." }, { status: 400 });
    }

    const db: any = await PostgresConnectionManager.getClient();
    let canonical;
    try {
      canonical = await canonicalConsentText(db, body.purposeCode, { allowInactive: action === 'WITHDRAW' });
    } catch (e: any) {
      return NextResponse.json({ success: false, code: 'UNKNOWN_CONSENT_PURPOSE', error: redactInternal(e.message) }, { status: 400 });
    }

    const ipAddress = (req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1').slice(0, 45);
    const userAgent = (req.headers.get('user-agent') || 'Browser Client').slice(0, 500);
    const actorId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : null);
    const clientTextIgnored = body.consentText !== undefined;

    const audit = async (c: any, actionType: string, target: string, details: Record<string, unknown>) =>
      c.query(
        `INSERT INTO audit_events (actor_id, actor_role, action_type, target_entity_type, target_entity_id, ip_address, user_agent, details)
         VALUES ($1, $2, $3, 'CUSTOMER_CONSENT', $4, $5, $6, $7::jsonb);`,
        [actorId && !isNaN(actorId) ? actorId : null, String(auth.role || 'UNKNOWN').slice(0, 50), actionType, target.slice(0, 64), ipAddress, userAgent,
         JSON.stringify({ participantId, purposeCode: canonical.purposeCode, consentVersion: canonical.version, clientTextIgnored, ...details })]
      );

    if (action === 'WITHDRAW') {
      const res = await db.withTransaction(async (tx: any) => {
        const r = await ConsentManagementService.withdrawConsent(participantId, canonical.purposeCode, tx);
        await audit(tx, 'CONSENT_WITHDRAWN', String(participantId), {
          idempotent: r.idempotent,
          listingsPaused: r.listingsPaused ?? [],
          listingsRetained: r.listingsRetained ?? [],
        });
        return r;
      });
      return NextResponse.json(res);
    }

    if (body.affirmative !== true) {
      return NextResponse.json(
        {
          success: false,
          code: 'AFFIRMATIVE_ACTION_REQUIRED',
          error: 'Explicit affirmative opt-in (affirmative: true) is required. Pre-selected or inferred consent is not accepted.',
        },
        { status: 400 }
      );
    }

    const record = await db.withTransaction(async (tx: any) => {
      const rec = await ConsentManagementService.grantConsent(
        {
          participantId,
          purposeCode: canonical.purposeCode,
          consentText: canonical.text,
          ipAddress,
          userAgent,
          isAffirmativeOptIn: true,
        },
        tx
      );
      await audit(tx, 'CONSENT_GRANTED', String(rec.id), {
        consentTextSha256: crypto.createHash('sha256').update(canonical.text).digest('hex'),
      });
      return rec;
    });

    return NextResponse.json({
      success: true,
      message: `Consent granted for '${canonical.purposeCode}'.`,
      consentRecord: record,
      consentVersion: canonical.version,
      consentText: canonical.text,
    });
  } catch (err: any) {
    if (
      err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') ||
      err.message?.includes('BOLA_IDOR_VIOLATION') ||
      err.message?.includes('CSRF_') ||
      err.message?.includes('Unauthorized')
    ) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 400 });
  }
}
