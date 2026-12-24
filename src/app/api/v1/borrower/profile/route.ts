// =============================================================================
// Bankscart Borrower Profile API Route
// GET /api/v1/borrower/profile -> Fetch authenticated borrower's profile
// PUT /api/v1/borrower/profile -> Update personal, residential & employment profile
// Phase 19: Borrower Portal Modernization
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
import { assertContactChangeAllowed } from '@/lib/compliance/account-blocks';
import { NextRequest, NextResponse } from 'next/server';
import { BorrowerAuthHelper } from '@/lib/borrower/borrower-auth';
import { RBACGuard } from '@/lib/auth/rbac';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { PostgresConnectionManager } from '@/db/client';
import { refuseMobileChange } from '@/lib/customer/profile-mobile';
import { loadIncomeState } from '@/lib/income/income-state';
import { IncomeCheckService } from '@/lib/income/income-check-service';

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
              bp.declared_monthly_income_paise,
              bp.residential_status, bp.bureau_score, bp.calculated_foir_bps
       FROM participants p
       LEFT JOIN identity_records i ON i.participant_id = p.id
       LEFT JOIN borrower_profiles bp ON bp.participant_id = p.id
       WHERE p.id = $1;`,
      [ctx.borrowerId.toString()]
    );

    const profile = profileRes.rows[0] || {};
    const income = await loadIncomeState(db, ctx.borrowerId.toString());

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
            employmentType: profile.employment_type || null,
            employerName: profile.employer_name || '',
            // The form shows what the borrower declared; the checked figure is shown next to it, never in its place.
            monthlyIncomePaise: profile.declared_monthly_income_paise?.toString() || null,
            verifiedMonthlyIncomePaise: income?.verifiedPaise?.toString() ?? null,
            declaredMonthlyIncomePaise: profile.declared_monthly_income_paise?.toString() || null,
            incomeVerificationStatus: income?.verified
              ? 'VERIFIED'
              : profile.declared_monthly_income_paise
              ? 'SELF_DECLARED'
              : 'MISSING',
            residentialStatus: profile.residential_status || null,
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
    RBACGuard.requireCsrfForCookieMutation(req, ctx.auth);
    const limited = await throttle(req, THROTTLE_RULES.profileUpdate, String(ctx.authUserId));
    if (limited) return limited;
    const body = await req.json();
    const db = await PostgresConnectionManager.getClient();
    await assertContactChangeAllowed(db, { participantId: ctx.borrowerId });

    const {
      phone,
      employmentType,
      employerName,
      monthlyIncomePaise,
      residentialStatus,
    } = body;

    // 1. The mobile number is NOT changed here (Phase 89B): that needs the password and a code sent to the new
    //    number (/api/v1/me/contact-details). Sending the number already on file is fine; anything else is refused.
    const mobileRefusal = await refuseMobileChange(db, ctx.borrowerId, phone);
    if (mobileRefusal) return mobileRefusal;

    // 2. The legal name is NOT editable here (ADR-001): identity_records.full_legal_name comes only from
    //    verified sources (PAN issuer / Aadhaar e-document). A typed fullName is ignored.

    // 3. Save only what the borrower actually entered (Phase 71: no invented employer, income,
    //    employment type or home status, and absent fields never overwrite saved ones).
    const EMPLOYMENT = ['SALARIED', 'SELF_EMPLOYED_PROFESSIONAL', 'BUSINESS_OWNER'];
    const HOME = ['OWNED', 'RENTED', 'PARENTAL'];
    const emp = typeof employmentType === 'string' && employmentType.trim() ? employmentType.trim() : null;
    const employer = typeof employerName === 'string' && employerName.trim() ? employerName.trim().slice(0, 255) : null;
    const home = typeof residentialStatus === 'string' && residentialStatus.trim() ? residentialStatus.trim() : null;
    const incomeRaw = monthlyIncomePaise === undefined || monthlyIncomePaise === null || monthlyIncomePaise === '' ? null : String(monthlyIncomePaise).trim();
    if (emp && !EMPLOYMENT.includes(emp)) {
      return NextResponse.json({ success: false, code: 'VALIDATION_ERROR', error: 'Choose a valid employment type.' }, { status: 400 });
    }
    if (home && !HOME.includes(home)) {
      return NextResponse.json({ success: false, code: 'VALIDATION_ERROR', error: 'Choose whether you own, rent or live with family.' }, { status: 400 });
    }
    if (incomeRaw !== null && (!/^\d+$/.test(incomeRaw) || BigInt(incomeRaw) <= 0n)) {
      return NextResponse.json({ success: false, code: 'VALIDATION_ERROR', error: 'Enter your monthly income in rupees.' }, { status: 400 });
    }
    if (emp || employer || home || incomeRaw) {
      // Phase 89 (A4): Borrower-typed income is ALWAYS stored as declared_monthly_income_paise.
      // verified_monthly_income_paise is reserved for document/bank-statement verified values only.
      const existing = await db.query(`SELECT 1 FROM borrower_profiles WHERE participant_id = $1;`, [ctx.borrowerId.toString()]);
      if (existing.rows.length > 0) {
        await db.query(
          `UPDATE borrower_profiles SET
             employment_type = COALESCE($2, employment_type),
             employer_name = COALESCE($3, employer_name),
             declared_monthly_income_paise = COALESCE($4::bigint, declared_monthly_income_paise),
             residential_status = COALESCE($5, residential_status)
           WHERE participant_id = $1;`,
          [ctx.borrowerId.toString(), emp, employer, incomeRaw, home]
        );
      } else {
        if (!emp || !incomeRaw || !home) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', error: 'To save your work details, add your employment type, monthly income and whether you own or rent your home.' },
            { status: 400 }
          );
        }
        await db.query(
          `INSERT INTO borrower_profiles (participant_id, employment_type, employer_name, declared_monthly_income_paise, verified_monthly_income_paise, residential_status)
           VALUES ($1, $2, $3, $4::bigint, NULL, $5);`,
          [ctx.borrowerId.toString(), emp, employer, incomeRaw, home]
        );
      }
      // Phase 90: a changed income or employer means the staff check no longer covers it.
      await IncomeCheckService.markOutOfDateIfChanged(db, ctx.borrowerId.toString(), { authUserId: ctx.authUserId || null });
    }

    return NextResponse.json({
      success: true,
      message: 'Borrower profile updated successfully.',
    });
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    return BorrowerAuthHelper.handleError(err);
  }
}
