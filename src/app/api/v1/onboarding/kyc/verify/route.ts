import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { RBACGuard } from '@/lib/auth/rbac';
import { PanVerificationAdapter } from '@/lib/kyc/adapters/pan-adapter';
import { BankAccountVerificationAdapter } from '@/lib/kyc/adapters/bank-adapter';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const body = await req.json();

    const verificationType = (body.type || 'PAN').toUpperCase();

    if (verificationType === 'PAN') {
      const pan = body.pan;
      const declaredName = body.declaredName || 'TEST USER';
      const result = await PanVerificationAdapter.verifyPan(pan, declaredName);

      return NextResponse.json({
        success: result.status === 'SUCCESS',
        verificationType: 'PAN',
        result,
      });
    }

    if (verificationType === 'BANK') {
      const accountNumber = body.accountNumber;
      const ifsc = body.ifsc;
      const declaredName = body.declaredName || 'TEST USER';
      const result = await BankAccountVerificationAdapter.verifyAccount(accountNumber, ifsc, declaredName);

      return NextResponse.json({
        success: result.status === 'SUCCESS',
        verificationType: 'BANK',
        result,
      });
    }

    return NextResponse.json(
      { success: false, error: `Unsupported verification type: ${verificationType}` },
      { status: 400 }
    );
  } catch (err: any) {
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 400 });
  }
}
