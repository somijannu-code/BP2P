// =============================================================================
// Bankscart Borrower Profile API Route
// GET /api/v1/borrower/profile -> Fetch authenticated borrower's profile
// PUT /api/v1/borrower/profile -> Update personal, residential & employment profile
// Phase 19: Borrower Portal Modernization
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { BorrowerAuthHelper } from '@/lib/borrower/borrower-auth';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);
    const db = await PostgresConnectionManager.getClient();

    const profileRes = await db.query<any>(
      `SELECT p.id, p.full_name, p.kyc_status, p.status, p.phone, p.pan, p.aadhaar_last_four,
              p.created_at, p.updated_at,
              u.email,
              fp.monthly_income_paise, fp.employment_type, fp.employer_name, fp.city_tier,
              fp.existing_p2p_outstanding_paise, fp.declared_other_p2p_outstanding_paise,
              fp.total_projected_p2p_exposure_paise, fp.p2p_cross_platform_verified,
              fp.p2p_declaration_status
       FROM participants p
       JOIN auth_users u ON u.id = $1
       LEFT JOIN borrower_financial_profiles fp ON fp.participant_id = p.id
       WHERE p.id = $2;`,
      [ctx.authUserId.toString(), ctx.borrowerId.toString()]
    );

    const profile = profileRes.rows[0] || {};

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        profile: {
          borrowerId: ctx.borrowerId.toString(),
          fullName: profile.full_name || ctx.fullName,
          email: profile.email || ctx.email,
          phone: profile.phone || '',
          panMasked: profile.pan ? `${profile.pan.slice(0, 5)}XXXX${profile.pan.slice(-1)}` : 'ABCDE****F',
          aadhaarLast4: profile.aadhaar_last_four || '****',
          kycStatus: profile.kyc_status || 'NOT_STARTED',
          accountStatus: profile.status || 'ACTIVE',
          employment: {
            employmentType: profile.employment_type || 'SALARIED',
            employerName: profile.employer_name || '',
            monthlyIncomePaise: profile.monthly_income_paise?.toString() || '0',
            cityTier: profile.city_tier || 'TIER_1',
          },
          exposure: {
            existingP2pOutstandingPaise: profile.existing_p2p_outstanding_paise?.toString() || '0',
            declaredOtherP2pOutstandingPaise: profile.declared_other_p2p_outstanding_paise?.toString() || '0',
            totalProjectedExposurePaise: profile.total_projected_p2p_exposure_paise?.toString() || '0',
            crossPlatformVerified: Boolean(profile.p2p_cross_platform_verified),
            declarationStatus: profile.p2p_declaration_status || 'NOT_DECLARED',
          },
        },
      })
    );
  } catch (err: any) {
    return BorrowerAuthHelper.handleError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);
    const body = await req.json();
    const db = await PostgresConnectionManager.getClient();

    const {
      fullName,
      phone,
      employmentType,
      employerName,
      monthlyIncomePaise,
      cityTier,
    } = body;

    // 1. Update Participant Details
    if (fullName || phone) {
      await db.query(
        `UPDATE participants
         SET full_name = COALESCE($1, full_name),
             phone = COALESCE($2, phone),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3;`,
        [fullName || null, phone || null, ctx.borrowerId.toString()]
      );
    }

    // 2. Upsert Borrower Financial Profile
    if (employmentType || employerName || monthlyIncomePaise || cityTier) {
      await db.query(
        `INSERT INTO borrower_financial_profiles (
          participant_id, employment_type, employer_name, monthly_income_paise, city_tier, updated_at
        ) VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
        ON CONFLICT (participant_id) DO UPDATE SET
          employment_type = COALESCE(EXCLUDED.employment_type, borrower_financial_profiles.employment_type),
          employer_name = COALESCE(EXCLUDED.employer_name, borrower_financial_profiles.employer_name),
          monthly_income_paise = COALESCE(EXCLUDED.monthly_income_paise, borrower_financial_profiles.monthly_income_paise),
          city_tier = COALESCE(EXCLUDED.city_tier, borrower_financial_profiles.city_tier),
          updated_at = CURRENT_TIMESTAMP;`,
        [
          ctx.borrowerId.toString(),
          employmentType || 'SALARIED',
          employerName || 'Organization',
          monthlyIncomePaise ? BigInt(monthlyIncomePaise).toString() : '5000000',
          cityTier || 'TIER_1',
        ]
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Borrower profile updated successfully.',
    });
  } catch (err: any) {
    return BorrowerAuthHelper.handleError(err);
  }
}
