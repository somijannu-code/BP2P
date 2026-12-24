// =============================================================================
// Bankscart Borrower Financial Profile API Route
// GET  /api/v1/underwriting/profile -> Retrieve borrower financial profile
// POST /api/v1/underwriting/profile -> Create / update financial profile
// Phase 19: Borrower Underwriting, Credit Assessment & Rule Engine Foundation
// =============================================================================

import { internalErrorMessage } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { UnderwritingService } from '@/lib/underwriting/service';
import { getDb } from '@/db/client';
import { participantIdForUser } from '@/lib/income/income-state';
import { IncomeCheckService } from '@/lib/income/income-check-service';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to retrieve financial profile.' },
        { status: 401 }
      );
    }

    // Role verification: Borrower can view own profile; Operations/Admin can view requested authUserId via query param
    const { searchParams } = new URL(req.url);
    const queryUserId = searchParams.get('userId');
    let targetUserId = authUserId;

    if (queryUserId) {
      const parsedQueryId = parseInt(queryUserId, 10);
      if (!isNaN(parsedQueryId) && parsedQueryId !== authUserId) {
        if (!auth.isOperations && auth.role !== 'ADMIN') {
          return NextResponse.json(
            { success: false, code: 'FORBIDDEN', error: 'Forbidden: Cannot access another applicant’s profile.' },
            { status: 403 }
          );
        }
        targetUserId = parsedQueryId;
      }
    }

    const profile = await UnderwritingService.getFinancialProfile(targetUserId);

    return NextResponse.json({
      success: true,
      profile: profile ? serializeWithBigInt(profile) : null,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err, 'Failed to retrieve profile.') },
      { status: 500 }
    );
  }
}

// POST: the signed-in BORROWER saves their own self-declared financial profile (Phase 65T hardening):
//  - borrower role only (lenders/staff cannot create borrower profiles for themselves);
//  - amounts must be whole, non-negative paise (no silent rounding or "invalid → 0");
//  - the cross-platform P2P declaration is NOT accepted from this route — it is certified only at
//    loan-request submission, against the versioned declaration text (Phase 65R).
const PAISE_RE = /^\d{1,15}$/;
const INCOME_TYPES = new Set(['PRIMARY_SALARY', 'SECONDARY_JOB', 'BUSINESS_PROFIT', 'RENTAL_INCOME', 'PENSION', 'INVESTMENT_RETURNS', 'OTHER']);
const LIABILITY_TYPES = new Set(['PERSONAL_LOAN', 'HOME_LOAN', 'AUTO_LOAN', 'EDUCATION_LOAN', 'CREDIT_CARD_EMI', 'OTHER_EMI']);

function paise(field: string, val: unknown, required = false): bigint {
  if (val === undefined || val === null || val === '') {
    if (required) throw new Error(`Validation Error: ${field} is required.`);
    return 0n;
  }
  const s = typeof val === 'number' ? String(val) : String(val).trim();
  if (!PAISE_RE.test(s)) throw new Error(`Validation Error: ${field} must be a whole number of paise (0 or more).`);
  return BigInt(s);
}

function wholeNumber(field: string, val: unknown, max: number): number {
  if (val === undefined || val === null || val === '') return 0;
  const s = String(val).trim();
  if (!/^\d{1,4}$/.test(s) || Number(s) > max) throw new Error(`Validation Error: ${field} must be a whole number between 0 and ${max}.`);
  return Number(s);
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER']);
    const authUserId = resolveActorUserId(auth);
    const body = await req.json().catch(() => ({}));

    const net = paise('netMonthlyIncomePaise', body.netMonthlyIncomePaise, true);
    if (net <= 0n) throw new Error('Validation Error: netMonthlyIncomePaise must be greater than zero.');

    const savedProfile = await UnderwritingService.saveFinancialProfile({
      authUserId,
      employmentType: String(body.employmentType || ''),
      employerName: typeof body.employerName === 'string' ? body.employerName.trim().slice(0, 255) || undefined : undefined,
      employmentDurationMonths: wholeNumber('employmentDurationMonths', body.employmentDurationMonths, 720),
      occupationCategory: typeof body.occupationCategory === 'string' ? body.occupationCategory.slice(0, 64) : undefined,
      incomeFrequency: body.incomeFrequency || 'MONTHLY',
      grossMonthlyIncomePaise: paise('grossMonthlyIncomePaise', body.grossMonthlyIncomePaise),
      netMonthlyIncomePaise: net,
      otherMonthlyIncomePaise: paise('otherMonthlyIncomePaise', body.otherMonthlyIncomePaise),
      monthlyHouseholdExpensesPaise: paise('monthlyHouseholdExpensesPaise', body.monthlyHouseholdExpensesPaise),
      monthlyRentOrMortgagePaise: paise('monthlyRentOrMortgagePaise', body.monthlyRentOrMortgagePaise),
      monthlyOtherExpensesPaise: paise('monthlyOtherExpensesPaise', body.monthlyOtherExpensesPaise),
      dependentsCount: wholeNumber('dependentsCount', body.dependentsCount, 30),
      incomeSources: Array.isArray(body.incomeSources)
        ? body.incomeSources.slice(0, 10).map((s: any, i: number) => {
            const type = String(s?.incomeType || 'PRIMARY_SALARY');
            if (!INCOME_TYPES.has(type)) throw new Error(`Validation Error: incomeSources[${i}].incomeType is not permitted.`);
            return { sourceName: String(s?.sourceName || 'Primary').slice(0, 128), incomeType: type, monthlyAmountPaise: paise(`incomeSources[${i}].monthlyAmountPaise`, s?.monthlyAmountPaise) };
          })
        : undefined,
      liabilities: Array.isArray(body.liabilities)
        ? body.liabilities.slice(0, 20).map((l: any, i: number) => {
            const type = String(l?.liabilityType || 'OTHER_EMI');
            if (!LIABILITY_TYPES.has(type)) throw new Error(`Validation Error: liabilities[${i}].liabilityType is not permitted.`);
            return {
              lenderName: String(l?.lenderName || 'Self-declared').slice(0, 128),
              liabilityType: type,
              outstandingPrincipalPaise: paise(`liabilities[${i}].outstandingPrincipalPaise`, l?.outstandingPrincipalPaise),
              monthlyEmiPaise: paise(`liabilities[${i}].monthlyEmiPaise`, l?.monthlyEmiPaise),
              remainingTenureMonths: wholeNumber(`liabilities[${i}].remainingTenureMonths`, l?.remainingTenureMonths, 480),
            };
          })
        : undefined,
    });
    // Phase 90: a changed income or employer means the staff check no longer covers it.
    const db = await getDb();
    if (await IncomeCheckService.markOutOfDateIfChanged(db, await participantIdForUser(db, authUserId), { authUserId })) {
      savedProfile.incomeVerificationStatus = 'SELF_DECLARED';
      savedProfile.verifiedNetMonthlyIncomePaise = undefined;
    }

    return NextResponse.json({
      success: true,
      message: 'Your self-declared financial details were saved.',
      profile: serializeWithBigInt(savedProfile),
    });
  } catch (err: any) {
    const denied = authErrorResponse(err);
    if (denied) return denied;
    const msg = err?.message || 'Failed to save financial profile';
    const invalid = /Validation Error|Monetary Error|Invalid employmentType/.test(msg);
    return NextResponse.json(
      { success: false, code: invalid ? 'INVALID_FINANCIAL_PROFILE' : 'PROFILE_ERROR', error: invalid ? msg : 'Failed to save financial profile.' },
      { status: invalid ? 400 : 500 }
    );
  }
}
