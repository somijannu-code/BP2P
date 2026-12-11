import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { RBACGuard } from '@/lib/auth/rbac';
import { BorrowerOnboardingService, BorrowerOnboardingInput } from '@/lib/onboarding/borrower';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const body = await req.json();

    const participantId = RBACGuard.assertParticipantAuthority(auth, 'BORROWER', body.participantId);
    // Phase 58.6 (DPDP Act 2023): onboarding records purpose consents, so it requires the customer's
    // explicit affirmative acceptance in this request. No pre-ticked or implied consent.
    if (body.consentsAccepted !== true) {
      return NextResponse.json(
        { success: false, code: 'CONSENT_REQUIRED', error: 'Please accept all required consents to continue.' },
        { status: 400 }
      );
    }

    const input: BorrowerOnboardingInput = {
      participantId,
      firstName: body.firstName,
      lastName: body.lastName,
      dateOfBirth: body.dateOfBirth,
      gender: body.gender || 'MALE',
      occupationType: body.occupationType || 'SALARIED',
      sourceOfFunds: body.sourceOfFunds || 'SALARY',
      annualIncomePaise: BigInt(body.annualIncomePaise || 60000000n), // Default ₹6L
      pan: body.pan,
      bankAccountNumber: body.bankAccountNumber,
      bankIfsc: body.bankIfsc,
      addressLine1: body.addressLine1 || 'Flat 101, Residency Towers',
      city: body.city || 'Mumbai',
      state: body.state || 'Maharashtra',
      pincode: body.pincode || '400001',
      isPoliticallyExposed: Boolean(body.isPoliticallyExposed),
      aadhaarConsent: body.aadhaarConsent === true,
      livePhotoCaptureRef: typeof body.livePhotoCaptureRef === 'string' ? body.livePhotoCaptureRef.slice(0, 128) : undefined,
    };

    const result = await BorrowerOnboardingService.completeBorrowerOnboarding(input);
    const safeResult = JSON.parse(
      JSON.stringify({ ...result, participantId }, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      message: `Borrower onboarding completed with status: ${result.status}`,
      result: safeResult,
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
    return NextResponse.json(
      {
        success: false,
        error: redactInternal(err.message),
        code: 'BORROWER_ONBOARDING_ERROR',
      },
      { status: 400 }
    );
  }
}
