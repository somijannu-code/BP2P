// POST /api/v1/onboarding/digilocker/complete — finish the DigiLocker session on return (Phase 72).
import { NextRequest, NextResponse } from 'next/server';
import { completeDigiLocker } from '@/lib/kyc/identity/digilocker-selfie-service';
import { customerContext, identityDocsError } from '../_shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { participantId, authUserId, role } = await customerContext(req, true);
    const body = await req.json().catch(() => ({}));
    const result = await completeDigiLocker({
      participantId,
      authUserId,
      state: typeof body.state === 'string' ? body.state.slice(0, 200) : '',
      code: typeof body.code === 'string' ? body.code : '',
    });
    return NextResponse.json({
      success: result.status === 'RETRIEVED',
      status: result.status,
      aadhaarMasked: result.aadhaarLast4 ? `XXXX XXXX ${result.aadhaarLast4}` : null,
      message: result.customerMessage,
      returnPath: role === 'LENDER' ? '/lender/onboarding' : '/borrower/onboarding',
    });
  } catch (err) {
    return identityDocsError(err);
  }
}
