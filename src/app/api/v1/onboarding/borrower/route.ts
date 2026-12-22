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

    // The customer's own details are required; the server never fills in placeholder data
    // (no default address, income or gender).
    const missing: string[] = [];
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    if (!text(body.addressLine1)) missing.push('address');
    if (!text(body.city)) missing.push('city');
    if (!text(body.state)) missing.push('state');
    if (!/^\d{6}$/.test(text(body.pincode))) missing.push('a 6-digit pincode');
    if (!['MALE', 'FEMALE', 'TRANSGENDER', 'OTHER'].includes(text(body.gender))) missing.push('gender');
    if (!text(body.occupationType)) missing.push('occupation');
    if (!text(body.sourceOfFunds)) missing.push('source of income');
    if (!/^\d+$/.test(String(body.annualIncomePaise ?? '')) || BigInt(String(body.annualIncomePaise)) <= 0n) missing.push('annual income');
    if (missing.length) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: `Please enter your ${missing.join(', ')}.` },
        { status: 400 }
      );
    }

    const input: BorrowerOnboardingInput = {
      participantId,
      firstName: body.firstName,
      lastName: body.lastName,
      dateOfBirth: body.dateOfBirth,
      gender: text(body.gender) as BorrowerOnboardingInput['gender'],
      occupationType: text(body.occupationType),
      sourceOfFunds: text(body.sourceOfFunds),
      annualIncomePaise: BigInt(String(body.annualIncomePaise)),
      pan: body.pan,
      bankAccountNumber: body.bankAccountNumber,
      bankIfsc: body.bankIfsc,
      addressLine1: text(body.addressLine1),
      city: text(body.city),
      state: text(body.state),
      pincode: text(body.pincode),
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
    // Phase 82: identity workflow still running, or needs a retry → the customer goes back to the identity step.
    const journeyCode = /^(IDENTITY_IN_PROGRESS|IDENTITY_RETRY_REQUIRED)\b/.exec(String(err.message || ''))?.[1];
    if (journeyCode) {
      return NextResponse.json({ success: false, code: journeyCode, error: redactInternal(err.message), retryPath: '/borrower/kyc' }, { status: 409 });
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
