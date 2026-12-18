// GET  /api/v1/onboarding/digilocker — is DigiLocker available for me, and my latest Aadhaar result (masked)
// POST /api/v1/onboarding/digilocker — start a DigiLocker consent session; returns the URL to open (Phase 72)
import { NextRequest, NextResponse } from 'next/server';
import { digilockerAvailability, latestRetrievedAadhaar, startDigiLocker } from '@/lib/kyc/identity/digilocker-selfie-service';
import { customerContext, identityDocsError } from './_shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { participantId } = await customerContext(req, false);
    const availability = await digilockerAvailability(participantId);
    const latest = availability.available ? await latestRetrievedAadhaar(participantId).catch(() => null) : null;
    return NextResponse.json({
      success: true,
      available: availability.available,
      aadhaar: latest ? { aadhaarMasked: `XXXX XXXX ${latest.aadhaarLast4}`, fullName: latest.fullName || null } : null,
    });
  } catch (err) {
    return identityDocsError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { participantId, authUserId } = await customerContext(req, true);
    const body = await req.json().catch(() => ({}));
    if (body?.consent !== true) {
      return NextResponse.json({ success: false, code: 'CONSENT_REQUIRED', error: 'Please agree to fetch your Aadhaar from DigiLocker first.' }, { status: 400 });
    }
    const { authorizationUrl } = await startDigiLocker({ participantId, authUserId });
    return NextResponse.json({ success: true, authorizationUrl });
  } catch (err) {
    return identityDocsError(err);
  }
}
