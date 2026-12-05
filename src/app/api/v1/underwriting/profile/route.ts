// =============================================================================
// Bankscart Borrower Financial Profile API Route
// GET  /api/v1/underwriting/profile -> Retrieve borrower financial profile
// POST /api/v1/underwriting/profile -> Create / update financial profile
// Phase 19: Borrower Underwriting, Credit Assessment & Rule Engine Foundation
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { UnderwritingService } from '@/lib/underwriting/service';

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
      { success: false, code: 'INTERNAL_ERROR', error: err.message || 'Failed to retrieve profile.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to save financial profile.' },
        { status: 401 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));

    // Convert numeric inputs to BigInt Paise
    const toPaise = (val: any): bigint => {
      if (val === undefined || val === null || val === '') return 0n;
      try {
        return BigInt(Math.round(Number(val)));
      } catch {
        return 0n;
      }
    };

    const savedProfile = await UnderwritingService.saveFinancialProfile({
      authUserId,
      employmentType: body.employmentType || 'SALARIED',
      employerName: body.employerName,
      employmentDurationMonths: parseInt(body.employmentDurationMonths || '0', 10),
      occupationCategory: body.occupationCategory,
      incomeFrequency: body.incomeFrequency || 'MONTHLY',
      grossMonthlyIncomePaise: toPaise(body.grossMonthlyIncomePaise),
      netMonthlyIncomePaise: toPaise(body.netMonthlyIncomePaise),
      otherMonthlyIncomePaise: toPaise(body.otherMonthlyIncomePaise),
      monthlyHouseholdExpensesPaise: toPaise(body.monthlyHouseholdExpensesPaise),
      monthlyRentOrMortgagePaise: toPaise(body.monthlyRentOrMortgagePaise),
      monthlyOtherExpensesPaise: toPaise(body.monthlyOtherExpensesPaise),
      dependentsCount: parseInt(body.dependentsCount || '0', 10),
      declaredOtherP2pOutstandingPaise: toPaise(body.declaredOtherP2pOutstandingPaise),
      p2pBorrowingDeclarationStatus: body.p2pBorrowingDeclarationStatus,
      p2pBorrowingDeclarationText: body.p2pBorrowingDeclarationText,
      incomeSources: Array.isArray(body.incomeSources)
        ? body.incomeSources.map((s: any) => ({
            sourceName: String(s.sourceName || 'Primary'),
            incomeType: String(s.incomeType || 'SALARY'),
            monthlyAmountPaise: toPaise(s.monthlyAmountPaise),
          }))
        : undefined,
      liabilities: Array.isArray(body.liabilities)
        ? body.liabilities.map((l: any) => ({
            lenderName: String(l.lenderName || 'Unknown'),
            liabilityType: String(l.liabilityType || 'PERSONAL_LOAN'),
            outstandingPrincipalPaise: toPaise(l.outstandingPrincipalPaise),
            monthlyEmiPaise: toPaise(l.monthlyEmiPaise),
            remainingTenureMonths: parseInt(l.remainingTenureMonths || '0', 10),
          }))
        : undefined,
    });

    return NextResponse.json({
      success: true,
      message: 'Borrower financial profile saved successfully.',
      profile: serializeWithBigInt(savedProfile),
    });
  } catch (err: any) {
    const msg = err.message || 'Failed to save financial profile';
    const status = msg.includes('Validation Error') || msg.includes('Monetary Error') ? 400 : 500;
    return NextResponse.json({ success: false, code: 'PROFILE_ERROR', error: msg }, { status });
  }
}
