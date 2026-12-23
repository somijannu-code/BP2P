// =============================================================================
// Bankscart Borrower Profile API Route
// GET /api/v1/borrower/profile -> Fetch authenticated borrower's profile
// PUT /api/v1/borrower/profile -> Update personal, residential & employment profile
// Phase 19: Borrower Portal Modernization
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { BorrowerAuthHelper } from '@/lib/borrower/borrower-auth';
import { RBACGuard } from '@/lib/auth/rbac';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { PostgresConnectionManager } from '@/db/client';
import { normalizeIndianMobile, maskIndianMobile } from '@/lib/validation/indian-mobile';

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
            monthlyIncomePaise:
              profile.verified_monthly_income_paise?.toString() ||
              profile.declared_monthly_income_paise?.toString() ||
              null,
            verifiedMonthlyIncomePaise: profile.verified_monthly_income_paise?.toString() || null,
            declaredMonthlyIncomePaise: profile.declared_monthly_income_paise?.toString() || null,
            incomeVerificationStatus: profile.verified_monthly_income_paise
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

    const {
      phone,
      employmentType,
      employerName,
      monthlyIncomePaise,
      residentialStatus,
    } = body;

    // 1. Validate and update participant mobile number (Phase 89 A3).
    //    Rejects malformed values, handles uniqueness collisions, and records an audit event on change.
    if (phone !== undefined && phone !== null && String(phone).trim() !== '') {
      const normalizedPhone = normalizeIndianMobile(String(phone));
      if (!normalizedPhone) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', error: 'Enter a valid 10-digit Indian mobile number.' },
          { status: 400 }
        );
      }
      const prevRes = await db.query<{ mobile_number: string | null }>(
        `SELECT mobile_number FROM participants WHERE id = $1;`,
        [ctx.borrowerId.toString()]
      );
      const prevPhone = prevRes.rows[0]?.mobile_number || null;
      if (prevPhone !== normalizedPhone) {
        try {
          await db.query(
            `UPDATE participants
             SET mobile_number = $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $2;`,
            [normalizedPhone, ctx.borrowerId.toString()]
          );
        } catch (err: any) {
          if (err?.code === '23505' || String(err?.message || '').includes('participants_mobile_number_key')) {
            return NextResponse.json(
              { success: false, code: 'MOBILE_ALREADY_IN_USE', error: 'This mobile number is already registered with another account.' },
              { status: 409 }
            );
          }
          throw err;
        }
        await db.query(
          `INSERT INTO auth_audit_events (event_type, auth_user_id, session_id, actor_role, ip_address, outcome, details_json)
           VALUES ('MOBILE_NUMBER_CHANGED', $1, $2, 'BORROWER', NULL, 'SUCCESS', $3);`,
          [
            ctx.authUserId || null,
            ctx.auth.sessionId || null,
            JSON.stringify({ previousMasked: maskIndianMobile(prevPhone), nextMasked: maskIndianMobile(normalizedPhone), verified: false }),
          ]
        ).catch(() => {});
      }
    }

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
    }

    return NextResponse.json({
      success: true,
      message: 'Borrower profile updated successfully.',
    });
  } catch (err: any) {
    return BorrowerAuthHelper.handleError(err);
  }
}
