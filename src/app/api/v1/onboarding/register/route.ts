// =============================================================================
// Bankscart Customer Onboarding Registration Endpoint
// POST /api/v1/onboarding/register
// Phase 17: Explicit Role Selection, Account Creation, Scrypt Password Hashing,
// Terms Consent & Email Verification Initiation
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { getDb } from '@/db/client';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';
import { SessionManager } from '@/lib/auth/session';
import { UserRole } from '@/lib/auth/rbac';
import { EmailVerificationService } from '@/lib/onboarding/email-verification';
import { OnboardingService } from '@/lib/onboarding/onboarding-service';
import { isDevVerificationSimulationAllowed } from '@/config/environment';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export async function POST(req: NextRequest) {
  try {
    const limited = await throttle(req, THROTTLE_RULES.signup);
    if (limited) return limited;
    const body = await req.json();
    const email = (body.email || '').trim().toLowerCase();
    const password = body.password;
    const role = (body.role || '').toUpperCase() as UserRole;
    const termsAccepted = Boolean(body.termsAccepted);
    const privacyAccepted = Boolean(body.privacyAccepted);

    // 1. Mandatory Consent Verification (No pre-checked boxes allowed)
    // Phase 64: the single public registration path. Staff roles can never be self-assigned; the
    // attempt is refused before any other validation and recorded for audit.
    const PRIVILEGED_ROLES = new Set(['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COMPLIANCE', 'COLLECTIONS', 'GRO', 'KYC_OFFICER', 'UNDERWRITER', 'FINANCE_OPERATOR', 'AUDITOR', 'SYSTEM']);
    if (PRIVILEGED_ROLES.has(role)) {
      StructuredLogger.audit('SELF_REGISTER_PRIVILEGED_BLOCKED', 'anonymous', '/api/v1/onboarding/register', 'DENIED', { attemptedRole: role });
      return NextResponse.json(
        {
          success: false,
          code: 'PRIVILEGED_SELF_REGISTRATION_FORBIDDEN',
          error: 'Staff roles cannot be self-assigned. Only BORROWER or LENDER may register.',
        },
        { status: 403 }
      );
    }

    if (!termsAccepted || !privacyAccepted) {
      return NextResponse.json(
        {
          success: false,
          code: 'CONSENT_REQUIRED',
          error: 'You must affirmatively accept the Platform Terms of Service and Privacy Notice to register.',
        },
        { status: 400 }
      );
    }

    // 2. Explicit Role Selection Guard (Only retail roles permitted)
    if (role !== 'BORROWER' && role !== 'LENDER') {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_ROLE',
          error: "Explicit role selection is required. Only 'BORROWER' or 'LENDER' may self-register.",
        },
        { status: 400 }
      );
    }

    const db = await getDb();
    const authService = new StagingAuthService(db);

    // 3. Register user in auth_users table with scrypt password hash
    const registration = await authService.registerCustomer({
      email,
      password,
      role,
      mobileNumber: body.mobileNumber,
    });

    const authUserId = registration.user.id;
    const participantId = registration.user.participant_id;

    // Ensure email_verified is FALSE initially pending explicit token verification
    await db.query(`UPDATE auth_users SET email_verified = FALSE WHERE id = $1;`, [authUserId]);

    // Record structured audit event for customer registration
    try {
      await db.query(
        `INSERT INTO auth_audit_events (event_type, auth_user_id, outcome, details_json)
         VALUES ('USER_REGISTERED', $1, 'SUCCESS', $2::jsonb);`,
        [authUserId, JSON.stringify({ email, role, participantId })]
      );
    } catch {
      // Non-blocking
    }

    // 4. Initialize Onboarding State Machine & Progress
    const progress = await OnboardingService.initializeProgress(authUserId, role, 'EMAIL_VERIFICATION', db);

    // 5. Generate CSPRNG Email Verification Token
    const ipAddress = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'BrowserClient';

    const tokenResult = await EmailVerificationService.generateVerificationToken(
      authUserId,
      email,
      { ipAddress, userAgent },
      db
    );

    // 6. Record Explicit Terms & Privacy Consents
    if (participantId) {
      try {
        await db.query(
          `INSERT INTO customer_consent_records
            (participant_id, purpose_code, consent_version, consent_text_sha256, status, ip_address, user_agent)
           VALUES
            ($1, 'TERMS_OF_SERVICE', 'v1.0', 'terms_v1_hash', 'GRANTED', $2, $3),
            ($1, 'PRIVACY_POLICY', 'v1.0', 'privacy_v1_hash', 'GRANTED', $2, $3);`,
          [participantId, ipAddress, userAgent]
        );
      } catch {
        // Non-blocking consent record insertion
      }
    }

    // 7. Establish a server-tracked (revocable) session — same model as login (Phase 63).
    const session = await authService.issueTrackedSession({
      authUserId,
      ttlSeconds: 3600,
      ipAddress,
      userAgent,
      reason: 'SELF_REGISTRATION',
    });

    const res = NextResponse.json(
      {
        success: true,
        // Phase 71: say what actually happened to the verification email.
        message:
          tokenResult.emailDelivery === 'SENT'
            ? `Account created. We've emailed a verification link to ${email}.`
            : tokenResult.emailDelivery === 'NOT_CONFIGURED'
            ? "Account created. We couldn't send the verification email because email isn't set up yet."
            : "Account created, but we couldn't send the verification email right now. Please use \"Resend\" in a few minutes.",
        emailDelivery: tokenResult.emailDelivery || 'NOT_CONFIGURED',
        ...(tokenResult.sandboxVerificationLink
          ? {
              sandboxVerificationLink: tokenResult.sandboxVerificationLink,
              sandboxNotice: 'Sandbox only: email is not set up, so you can confirm your address with this link.',
            }
          : {}),
        user: {
          id: String(authUserId),
          authUserId,
          email,
          role,
          participantId,
          emailVerified: false,
        },
        onboarding: {
          state: progress.state,
          currentStep: progress.currentStep,
          completedSteps: progress.completedSteps,
        },
        ...(tokenResult.devVerificationLink && isDevVerificationSimulationAllowed()
          ? {
              devNotice: 'DEVELOPMENT SIMULATION: Real email delivery is disabled in sandbox mode.',
              devVerificationLink: tokenResult.devVerificationLink,
              verificationLink: tokenResult.devVerificationLink,
              devToken: tokenResult.rawToken,
            }
          : {}),
      },
      { status: 201 }
    );

    SessionManager.setSessionCookies(res, session.token, session.csrfToken, session.ttlSeconds);
    return res;
  } catch (err: any) {
    const msg = err.message || 'Registration failed';
    if (msg.includes('PRIVILEGED_SELF_REGISTRATION_FORBIDDEN')) {
      return NextResponse.json(
        { success: false, code: 'PRIVILEGED_SELF_REGISTRATION_FORBIDDEN', error: redactInternal(msg) },
        { status: 403 }
      );
    }
    if (msg.includes('WEAK_PASSWORD') || msg.includes('INVALID_EMAIL')) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: redactInternal(msg) },
        { status: 400 }
      );
    }
    if (msg.includes('duplicate key') || msg.includes('unique constraint')) {
      return NextResponse.json(
        {
          success: false,
          code: 'EMAIL_ALREADY_EXISTS',
          error: 'An account with this email address already exists. Please sign in.',
        },
        { status: 409 }
      );
    }
    return NextResponse.json({ success: false, error: 'Registration failed.' }, { status: 500 });
  }
}
