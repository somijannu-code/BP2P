import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { BorrowerOnboardingService, BorrowerOnboardingInput } from '@/lib/onboarding/borrower';

export async function POST(req: NextRequest) {
  try {
    const auth = RBACGuard.extractAuth(req);
    const body = await req.json();

    const participantId = Number(body.participantId) || Number(auth.userId) || 1;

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
    };

    const result = await BorrowerOnboardingService.completeBorrowerOnboarding(input);

    return NextResponse.json({
      success: true,
      message: `Borrower onboarding completed with status: ${result.status}`,
      result,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error: err.message,
        code: 'BORROWER_ONBOARDING_ERROR',
      },
      { status: 400 }
    );
  }
}
