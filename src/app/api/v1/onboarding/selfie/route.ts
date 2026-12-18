// POST /api/v1/onboarding/selfie — liveness + face match against the DigiLocker Aadhaar photo (Phase 72).
// Body: { image: "data:image/jpeg;base64,..." }. The image itself is not stored.
import { NextRequest, NextResponse } from 'next/server';
import { runSelfieCheck, SELFIE_MAX_BYTES } from '@/lib/kyc/identity/digilocker-selfie-service';
import { customerContext, identityDocsError } from '../digilocker/_shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { participantId } = await customerContext(req, true);
    const body = await req.json().catch(() => ({}));
    const raw = typeof body.image === 'string' ? body.image.replace(/^data:image\/(jpeg|png);base64,/, '') : '';
    if (!raw || raw.length > Math.ceil((SELFIE_MAX_BYTES * 4) / 3) + 8 || !/^[A-Za-z0-9+/=]+$/.test(raw)) {
      return NextResponse.json({ success: false, code: 'SELFIE_INVALID', error: 'Please take the selfie again (JPEG or PNG, under 3 MB).' }, { status: 400 });
    }
    const outcome = await runSelfieCheck({ participantId, image: Buffer.from(raw, 'base64') });
    return NextResponse.json({ success: true, ...outcome });
  } catch (err) {
    return identityDocsError(err);
  }
}
