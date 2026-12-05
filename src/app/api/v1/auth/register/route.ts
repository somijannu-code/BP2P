import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';
import { UserRole } from '@/lib/auth/rbac';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const db = await getDb();
    const authService = new StagingAuthService(db);

    const result = await authService.registerCustomer({
      email: body.email,
      password: body.password,
      role: (body.role || 'BORROWER') as UserRole,
      mobileNumber: body.mobileNumber,
      // participantId is never accepted from a public request (account-takeover vector).
      enableMfa: Boolean(body.enableMfa),
    });

    return NextResponse.json(
      {
        success: true,
        user: {
          authUserId: result.user.id,
          email: result.user.email,
          role: result.user.role,
          participantId: result.user.participant_id,
          mfaEnabled: result.user.mfa_enabled,
        },
        ...(result.mfaSecret
          ? { mfaEnrollment: { secret: result.mfaSecret, otpAuthUri: result.otpAuthUri } }
          : {}),
      },
      { status: 201 }
    );
  } catch (err: any) {
    const msg = err.message || 'Registration failed';
    if (msg.includes('PRIVILEGED_SELF_REGISTRATION_FORBIDDEN')) {
      return NextResponse.json({ success: false, code: 'PRIVILEGED_SELF_REGISTRATION_FORBIDDEN', error: msg }, { status: 403 });
    }
    if (msg.includes('PARTICIPANT_ALREADY_LINKED')) {
      return NextResponse.json({ success: false, code: 'PARTICIPANT_ALREADY_LINKED', error: 'Registration failed.' }, { status: 409 });
    }
    if (msg.includes('WEAK_PASSWORD') || msg.includes('INVALID_EMAIL')) {
      return NextResponse.json({ success: false, code: 'VALIDATION_ERROR', error: msg }, { status: 400 });
    }
    if (msg.includes('duplicate key') || msg.includes('unique constraint')) {
      return NextResponse.json({ success: false, code: 'EMAIL_ALREADY_EXISTS', error: 'An account with this email or mobile already exists.' }, { status: 409 });
    }
    return NextResponse.json({ success: false, error: 'Registration failed.' }, { status: 500 });
  }
}
