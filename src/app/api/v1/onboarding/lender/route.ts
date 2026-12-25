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

    // Phase 71: the lender's own details are required; the server never fills in placeholder
    // values (no default occupation, source of funds, planned amount or certified net worth).
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const positivePaise = (v: unknown) => /^\d+$/.test(String(v ?? '').trim()) && BigInt(String(v).trim()) > 0n;
    const wholePaise = (v: unknown) => /^\d+$/.test(String(v ?? '').trim());
    const missing: string[] = [];
    if (!text(body.occupationType)) missing.push('occupation');
    if (!text(body.sourceOfFunds)) missing.push('source of the money you will lend');
    if (typeof body.isPoliticallyExposed !== 'boolean') missing.push('whether you or a close relative holds a prominent public office');
    if (!positivePaise(body.plannedP2pExposurePaise)) missing.push('how much you plan to lend');
    if (body.declaredOutsideP2pExposurePaise !== undefined && body.declaredOutsideP2pExposurePaise !== null && !wholePaise(body.declaredOutsideP2pExposurePaise)) {
      missing.push('how much you lend on other P2P platforms');
    }
    if (body.caCertificate && !positivePaise(body.caCertificate.certifiedNetWorthPaise)) {
      missing.push('the net worth shown on your CA certificate');
    }
    if (body.hasCaNetWorthCert === true && !body.caCertificate) missing.push('your CA certificate details');
    if (missing.length) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: `Please enter ${missing.join(', ')}.` },
        { status: 400 }
      );
    }

    const input: LenderOnboardingInput = {
      participantId,
      firstName: body.firstName,
      lastName: body.lastName,
      dateOfBirth: body.dateOfBirth,
      occupationType: text(body.occupationType),
      sourceOfFunds: text(body.sourceOfFunds),
      pan: body.pan,
      bankAccountNumber: body.bankAccountNumber,
      bankIfsc: body.bankIfsc,
      plannedP2pExposurePaise: BigInt(String(body.plannedP2pExposurePaise).trim()),
      declaredOutsideP2pExposurePaise: BigInt(String(body.declaredOutsideP2pExposurePaise ?? '0').trim() || '0'),
      hasCaNetWorthCert: Boolean(body.hasCaNetWorthCert),
      caCertificate: body.caCertificate ? {
        caMembershipNumber: body.caCertificate.caMembershipNumber,
        caFirmRegistrationNumber: body.caCertificate.caFirmRegistrationNumber,
        caUdin: body.caCertificate.caUdin,
        certifiedNetWorthPaise: BigInt(String(body.caCertificate.certifiedNetWorthPaise).trim()),
        issueDate: body.caCertificate.issueDate,
        documentId: body.caCertificate.documentId,
      } : undefined,
      caCertDocumentId: body.caCertDocumentId,
      nomineeName: body.nomineeName,
      nomineeRelationship: body.nomineeRelationship,
      nomineeContact: body.nomineeContact,
      isPoliticallyExposed: body.isPoliticallyExposed,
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
    // Phase 82: identity workflow still running, or needs a retry → the customer goes back to the identity step.
    const journeyCode = /^(IDENTITY_IN_PROGRESS|IDENTITY_RETRY_REQUIRED)\b/.exec(String(err.message || ''))?.[1];
    if (journeyCode) {
      return NextResponse.json({ success: false, code: journeyCode, error: redactInternal(err.message), retryPath: '/lender/kyc' }, { status: 409 });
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
