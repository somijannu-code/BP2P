import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { ConsentManagementService } from '@/lib/consent/manager';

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
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const body = await req.json();

    const participantId = RBACGuard.assertParticipantAuthority(auth, undefined, body.participantId);
    const action = body.action || 'GRANT';

    if (action === 'WITHDRAW') {
      const res = await ConsentManagementService.withdrawConsent(participantId, body.purposeCode);
      return NextResponse.json(res);
    }

    const record = await ConsentManagementService.grantConsent({
      participantId,
      purposeCode: body.purposeCode,
      consentText: body.consentText || 'Affirmative consent captured via web onboarding portal.',
      ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'Browser Client',
    });

    return NextResponse.json({
      success: true,
      message: `Consent granted for '${body.purposeCode}'.`,
      consentRecord: record,
    });
  } catch (err: any) {
    if (
      err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') ||
      err.message?.includes('BOLA_IDOR_VIOLATION') ||
      err.message?.includes('Unauthorized')
    ) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
