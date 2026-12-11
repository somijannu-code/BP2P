import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { RBACGuard } from '@/lib/auth/rbac';
import { LenderOnboardingService, LenderOnboardingInput } from '@/lib/onboarding/lender';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const body = await req.json();

    const participantId = RBACGuard.assertParticipantAuthority(auth, 'LENDER', body.participantId);
    // Phase 58.6 (DPDP Act 2023): onboarding records purpose consents, so it requires the customer's
    // explicit affirmative acceptance in this request. No pre-ticked or implied consent.
    if (body.consentsAccepted !== true) {
      return NextResponse.json(
        { success: false, code: 'CONSENT_REQUIRED', error: 'Please accept all required consents to continue.' },
        { status: 400 }
      );
    }

    const input: LenderOnboardingInput = {
      participantId,
      firstName: body.firstName,
      lastName: body.lastName,
      dateOfBirth: body.dateOfBirth,
      occupationType: body.occupationType || 'BUSINESS',
      sourceOfFunds: body.sourceOfFunds || 'BUSINESS_PROFITS',
      pan: body.pan,
      bankAccountNumber: body.bankAccountNumber,
      bankIfsc: body.bankIfsc,
      plannedP2pExposurePaise: BigInt(body.plannedP2pExposurePaise || 50000000n), // Default ₹5L
      declaredOutsideP2pExposurePaise: BigInt(body.declaredOutsideP2pExposurePaise || 0n),
      hasCaNetWorthCert: Boolean(body.hasCaNetWorthCert),
      caCertificate: body.caCertificate ? {
        caMembershipNumber: body.caCertificate.caMembershipNumber,
        caFirmRegistrationNumber: body.caCertificate.caFirmRegistrationNumber,
        caUdin: body.caCertificate.caUdin,
        certifiedNetWorthPaise: BigInt(body.caCertificate.certifiedNetWorthPaise || 500000000n),
        issueDate: body.caCertificate.issueDate,
        documentId: body.caCertificate.documentId,
      } : undefined,
      caCertDocumentId: body.caCertDocumentId,
      nomineeName: body.nomineeName,
      nomineeRelationship: body.nomineeRelationship,
      nomineeContact: body.nomineeContact,
      isPoliticallyExposed: Boolean(body.isPoliticallyExposed),
      aadhaarConsent: body.aadhaarConsent === true,
      livePhotoCaptureRef: typeof body.livePhotoCaptureRef === 'string' ? body.livePhotoCaptureRef.slice(0, 128) : undefined,
    };

    const result = await LenderOnboardingService.completeLenderOnboarding(input);
    const safeResult = JSON.parse(
      JSON.stringify({ ...result, participantId }, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      message: `Lender onboarding completed with status: ${result.status}`,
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
        code: 'LENDER_ONBOARDING_ERROR',
      },
      { status: 400 }
    );
  }
}
