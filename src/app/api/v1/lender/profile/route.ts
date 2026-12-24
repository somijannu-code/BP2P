// =============================================================================
// Bankscart Lender Profile API Route
// GET /api/v1/lender/profile -> Fetch authenticated lender's profile & verification state
// PUT /api/v1/lender/profile -> Update lender preferences, nominee & declarations
// Phase 20: Lender Portal Modernization
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
import { assertContactChangeAllowed } from '@/lib/compliance/account-blocks';
import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { LenderExposureService } from '@/lib/lender-commitment/exposure-service';
import { STATUTORY_LIMITS } from '@/lib/lender-commitment/types';
import { refuseMobileChange } from '@/lib/customer/profile-mobile';
import { resolvePayoutAccount } from '@/lib/banking/payout-account';
import { maskIndianMobile } from '@/lib/validation/indian-mobile';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

const VALID_RISK_PROFILES = ['CONSERVATIVE', 'MODERATE', 'AGGRESSIVE'] as const;

export async function GET(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const db = await PostgresConnectionManager.getClient();

    const profileRes = await db.query<any>(
      `SELECT p.id as participant_id, p.participant_type, p.status as account_status, p.mobile_number, p.email,
              p.registered_at, p.updated_at,
              i.full_legal_name, i.pan_masked, i.aadhaar_masked,
              b.account_number_masked, b.ifsc_code, b.bank_name, b.is_penny_drop_verified,
              lp.declared_outside_p2p_exposure_paise, lp.active_platform_investments_paise,
              lp.unallocated_escrow_float_paise, lp.has_valid_ca_net_worth_cert,
              lp.ca_cert_document_id, lp.ca_cert_verified_at, lp.ca_cert_verification_status,
              lp.ca_cert_expiry_date, lp.ca_udin,
              lp.nominee_name, lp.nominee_relationship, lp.nominee_contact,
              lp.risk_tolerance_profile
       FROM participants p
       LEFT JOIN identity_records i ON i.participant_id = p.id
       LEFT JOIN bank_accounts b ON b.participant_id = p.id
       LEFT JOIN lender_profiles lp ON lp.participant_id = p.id
       WHERE p.id = $1;`,
      [ctx.lenderId.toString()]
    );

    const profile = profileRes.rows[0] || {};

    // Query real verification cases & onboarding application status for truthful KYC UI
    const casesRes = await db.query<any>(
      `SELECT verification_type, provider_name, status, input_identifier_masked, is_simulated, completed_at, updated_at
       FROM verification_cases
       WHERE participant_id = $1 OR auth_user_id = $2
       ORDER BY updated_at DESC;`,
      [ctx.lenderId.toString(), ctx.authUserId]
    );

    const verificationPillars: Record<string, { status: string; provider: string | null; isSimulated: boolean; maskedRef: string | null }> = {};
    for (const c of casesRes.rows) {
      if (!verificationPillars[c.verification_type]) {
        verificationPillars[c.verification_type] = {
          status: c.status,
          provider: c.provider_name || null,
          isSimulated: Boolean(c.is_simulated),
          maskedRef: c.input_identifier_masked || null,
        };
      }
    }

    // The account payments use right now (Phase 89B: one resolver for the screens and the money). Older records
    // without a verification case fall back to the latest passed bank check that is not a waiting change.
    const inUse = await resolvePayoutAccount(db, ctx.lenderId);
    let bankFallback: { account_number_masked: string; ifsc_code: string } | null = null;
    if (!inUse && !profile.account_number_masked) {
      const bv = await db.query<any>(
        `SELECT account_number_masked, ifsc_code FROM bank_verification_requests
          WHERE participant_id = $1 AND penny_drop_status = 'SUCCESS' AND is_active IS NOT FALSE
          ORDER BY COALESCE(completed_at, created_at) DESC LIMIT 1;`,
        [ctx.lenderId.toString()]
      );
      bankFallback = bv.rows[0] || null;
    }

    // Derive Maker-Checker verified CA certification status via canonical LenderExposureService
    const exposure = await LenderExposureService.calculateLenderExposure(
      ctx.lenderId,
      BigInt(ctx.authUserId),
      0n,
      undefined,
      db
    );

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        profile: {
          participantId: ctx.lenderId.toString(),
          lenderId: ctx.lenderId.toString(),
          fullName: profile.full_legal_name || ctx.fullName,
          email: profile.email || ctx.email,
          phone: profile.mobile_number || '',
          lenderType: profile.participant_type || 'INDIVIDUAL_LENDER',
          panMasked: profile.pan_masked || null,
          aadhaarLast4: profile.aadhaar_masked ? profile.aadhaar_masked.slice(-4) : null,
          kycStatus: ctx.kycStatus,
          accountStatus: profile.account_status || 'ACTIVE',
          verificationPillars: {
            PAN: verificationPillars.PAN || { status: 'NOT_STARTED', provider: null, isSimulated: false, maskedRef: profile.pan_masked || null },
            AADHAAR_OFFLINE: verificationPillars.AADHAAR_OFFLINE || {
              status: profile.aadhaar_masked ? 'VERIFIED' : 'NOT_STARTED',
              provider: profile.aadhaar_masked ? 'UIDAI_OFFLINE_SIMULATOR' : null,
              isSimulated: Boolean(profile.aadhaar_masked),
              maskedRef: profile.aadhaar_masked || null,
            },
            BANK_ACCOUNT: verificationPillars.BANK_ACCOUNT || {
              status: profile.is_penny_drop_verified ? 'VERIFIED' : 'NOT_STARTED',
              provider: profile.is_penny_drop_verified ? 'PENNY_DROP_SIMULATOR' : null,
              isSimulated: Boolean(profile.is_penny_drop_verified),
              maskedRef: profile.account_number_masked || null,
            },
            CKYC: verificationPillars.CKYC || { status: 'NOT_STARTED', provider: null, isSimulated: false, maskedRef: null },
          },
          bankAccount: {
            bankName: (!inUse || inUse.masked.slice(-4) === String(profile.account_number_masked || '').slice(-4) ? profile.bank_name : null) || null,
            // Phase 78: fall back to the masked account on the passed bank check itself, so the profile never
            // says "not added" beside "verified".
            accountNumberMasked: inUse?.masked || profile.account_number_masked || bankFallback?.account_number_masked
              || (verificationPillars.BANK_ACCOUNT?.status === 'VERIFIED' ? verificationPillars.BANK_ACCOUNT.maskedRef : null) || null,
            ifscCode: inUse?.ifsc || profile.ifsc_code || bankFallback?.ifsc_code || null,
            isVerified: Boolean(profile.is_penny_drop_verified || bankFallback || verificationPillars.BANK_ACCOUNT?.status === 'VERIFIED'),
          },
          caCertificate: {
            hasValidCertificate: exposure.hasValidCaNetWorthCert,
            verificationStatus: profile.ca_cert_verification_status || 'UNVERIFIED',
            documentId: profile.ca_cert_document_id || null,
            verifiedAt: profile.ca_cert_verified_at || null,
            expiryDate: profile.ca_cert_expiry_date || null,
            udin: exposure.caUdin || null,
            applicableCapPaise: exposure.applicableCapPaise.toString(),
          },
          nominee: {
            name: profile.nominee_name || '',
            relationship: profile.nominee_relationship || '',
            contact: profile.nominee_contact || '',
          },
          preferences: {
            riskToleranceProfile: profile.risk_tolerance_profile || 'MODERATE',
            declaredOutsideP2pExposurePaise: profile.declared_outside_p2p_exposure_paise?.toString() || '0',
            activePlatformInvestmentsPaise: profile.active_platform_investments_paise?.toString() || '0',
          },
        },
      })
    );
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    RBACGuard.requireCsrfForCookieMutation(req, ctx.auth);
    const limited = await throttle(req, THROTTLE_RULES.profileUpdate, String(ctx.authUserId));
    if (limited) return limited;
    const body = await req.json();
    const db = await PostgresConnectionManager.getClient();
    await assertContactChangeAllowed(db, { participantId: ctx.lenderId });

    const {
      fullName,
      phone,
      nomineeName,
      nomineeRelationship,
      nomineeContact,
      riskToleranceProfile,
      declaredOutsideP2pExposurePaise,
    } = body;

    if (riskToleranceProfile && !VALID_RISK_PROFILES.includes(riskToleranceProfile)) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'Invalid riskToleranceProfile. Must be CONSERVATIVE, MODERATE, or AGGRESSIVE.' },
        { status: 400 }
      );
    }

    let parsedOutsideExposure: bigint | null = null;
    if (declaredOutsideP2pExposurePaise !== undefined && declaredOutsideP2pExposurePaise !== null && declaredOutsideP2pExposurePaise !== '') {
      try {
        parsedOutsideExposure = BigInt(declaredOutsideP2pExposurePaise);
      } catch {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', error: 'declaredOutsideP2pExposurePaise must be a valid integer paise value.' },
          { status: 400 }
        );
      }

      if (parsedOutsideExposure < 0n) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', error: 'declaredOutsideP2pExposurePaise cannot be negative.' },
          { status: 400 }
        );
      }

      const activeRes = await db.query<any>(
        `SELECT active_platform_investments_paise FROM lender_profiles WHERE participant_id = $1;`,
        [ctx.lenderId.toString()]
      );
      const activePlatform = BigInt(activeRes.rows[0]?.active_platform_investments_paise || 0);
      if (activePlatform + parsedOutsideExposure > STATUTORY_LIMITS.MAX_LENDER_AGGREGATE_PAISE) {
        return NextResponse.json(
          {
            success: false,
            code: 'STATUTORY_CAP_EXCEEDED',
            error: 'Declared aggregate P2P exposure plus active investments exceeds the statutory ₹50,00,000 ceiling under RBI NBFC-P2P Directions 2025 Paragraph 26.',
          },
          { status: 400 }
        );
      }
    }

    // 1. The mobile number is NOT changed here (Phase 89B): that needs the password and a code sent to the new
    //    number (/api/v1/me/contact-details). Sending the number already on file is fine; anything else is refused.
    const mobileRefusal = await refuseMobileChange(db, ctx.lenderId, phone);
    if (mobileRefusal) return mobileRefusal;

    // 2. Legal name is NOT editable here (ADR-001): identity_records.full_legal_name comes only from
    //    verified sources (PAN issuer / Aadhaar e-document). Any typed fullName is ignored.
    void fullName;

    // 3. Update Lender Profile
    await db.query(
      `INSERT INTO lender_profiles (
         participant_id, nominee_name, nominee_relationship, nominee_contact,
         risk_tolerance_profile, declared_outside_p2p_exposure_paise
       )
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, 0))
       ON CONFLICT (participant_id) DO UPDATE
       SET nominee_name = COALESCE(EXCLUDED.nominee_name, lender_profiles.nominee_name),
           nominee_relationship = COALESCE(EXCLUDED.nominee_relationship, lender_profiles.nominee_relationship),
           nominee_contact = COALESCE(EXCLUDED.nominee_contact, lender_profiles.nominee_contact),
           risk_tolerance_profile = COALESCE(EXCLUDED.risk_tolerance_profile, lender_profiles.risk_tolerance_profile),
           declared_outside_p2p_exposure_paise = CASE
             WHEN $7::boolean THEN EXCLUDED.declared_outside_p2p_exposure_paise
             ELSE lender_profiles.declared_outside_p2p_exposure_paise
           END;`,
      [
        ctx.lenderId.toString(),
        nomineeName || null,
        nomineeRelationship || null,
        nomineeContact || null,
        riskToleranceProfile || 'MODERATE',
        parsedOutsideExposure !== null ? parsedOutsideExposure.toString() : '0',
        parsedOutsideExposure !== null,
      ]
    );

    return NextResponse.json({
      success: true,
      message: 'Lender profile updated successfully.',
    });
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    return LenderAuthHelper.handleError(err);
  }
}
