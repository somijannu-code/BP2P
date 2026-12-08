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
      `SELECT p.id as participant_id, p.status as account_status, p.mobile_number, p.email,
              p.registered_at, p.updated_at,
              i.full_legal_name, i.pan_masked, i.aadhaar_masked,
              bp.employment_type, bp.employer_name, bp.verified_monthly_income_paise,
              bp.residential_status, bp.bureau_score, bp.calculated_foir_bps
       FROM participants p
       LEFT JOIN identity_records i ON i.participant_id = p.id
       LEFT JOIN borrower_profiles bp ON bp.participant_id = p.id
       WHERE p.id = $1;`,
      [ctx.borrowerId.toString()]
    );

    const profile = profileRes.rows[0] || {};

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        profile: {
          participantId: ctx.borrowerId.toString(),
          borrowerId: ctx.borrowerId.toString(),
          fullName: profile.full_legal_name || ctx.fullName,
          email: profile.email || ctx.email,
          phone: profile.mobile_number || '',
          panMasked: profile.pan_masked || null,
          aadhaarLast4: profile.aadhaar_masked ? profile.aadhaar_masked.slice(-4) : null,
          kycStatus: ctx.kycStatus,
          accountStatus: profile.account_status || 'ACTIVE',
          employment: {
            employmentType: profile.employment_type || 'SALARIED',
            employerName: profile.employer_name || '',
            monthlyIncomePaise: profile.verified_monthly_income_paise?.toString() || '0',
            residentialStatus: profile.residential_status || 'RENTED',
            bureauScore: profile.bureau_score ?? null, // F65-28: no invented score
            calculatedFoirBps: profile.calculated_foir_bps ?? null,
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
      residentialStatus,
    } = body;

    // 1. Update Participant Details
    if (phone) {
      await db.query(
        `UPDATE participants
         SET mobile_number = COALESCE($1, mobile_number),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2;`,
        [phone, ctx.borrowerId.toString()]
      );
    }

    // 2. Update Identity Record Legal Name
    if (fullName) {
      await db.query(
        `UPDATE identity_records
         SET full_legal_name = $1
         WHERE participant_id = $2;`,
        [fullName, ctx.borrowerId.toString()]
      );
    }

    // 3. Upsert Borrower Profile
    if (employmentType || employerName || monthlyIncomePaise || residentialStatus) {
      await db.query(
        `INSERT INTO borrower_profiles (
          participant_id, employment_type, employer_name, verified_monthly_income_paise, residential_status
        ) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (participant_id) DO UPDATE SET
          employment_type = COALESCE(EXCLUDED.employment_type, borrower_profiles.employment_type),
          employer_name = COALESCE(EXCLUDED.employer_name, borrower_profiles.employer_name),
          verified_monthly_income_paise = COALESCE(EXCLUDED.verified_monthly_income_paise, borrower_profiles.verified_monthly_income_paise),
          residential_status = COALESCE(EXCLUDED.residential_status, borrower_profiles.residential_status);`,
        [
          ctx.borrowerId.toString(),
          employmentType || 'SALARIED',
          employerName || 'Organization',
          monthlyIncomePaise ? BigInt(monthlyIncomePaise).toString() : '5000000',
          residentialStatus || 'RENTED',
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
