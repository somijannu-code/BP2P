import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(request);
    RBACGuard.requireAuthenticated(auth);

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const dpdBucket = searchParams.get('dpd_bucket');
    const requestedBorrowerId = searchParams.get('borrower_id');

    const db = await PostgresConnectionManager.getClient();
    let query = `
      SELECT 
        lsa.*,
        l.borrower_id,
        l.interest_rate_bps,
        l.tenure_months,
        l.monthly_emi_paise as emi_amount_paise,
        COALESCE(bp.employer_name, 'Salaried Individual') as borrower_name
      FROM loan_servicing_accounts lsa
      JOIN loans l ON lsa.loan_id = l.id
      LEFT JOIN borrower_profiles bp ON l.borrower_id = bp.participant_id
      WHERE 1=1
    `;
    const params: any[] = [];

    // Tenant isolation derived strictly from authenticated server session
    if (auth.role === 'BORROWER') {
      params.push(auth.userId);
      query += ` AND l.borrower_id = $${params.length}`;
    } else if (auth.role === 'LENDER') {
      params.push(auth.userId);
      query += ` AND EXISTS (
        SELECT 1 FROM loan_allocations la
        WHERE la.loan_id = l.id AND la.lender_id = $${params.length}
      )`;
    } else if (!auth.isOperations && !auth.isCompliance && !auth.isCollections) {
      return NextResponse.json({ success: false, error: 'Forbidden role for servicing loans' }, { status: 403 });
    } else if (requestedBorrowerId) {
      params.push(requestedBorrowerId);
      query += ` AND l.borrower_id = $${params.length}`;
    }

    if (status) {
      params.push(status);
      query += ` AND lsa.status = $${params.length}`;
    }
    if (dpdBucket) {
      params.push(dpdBucket);
      query += ` AND lsa.dpd_bucket = $${params.length}`;
    }

    query += ` ORDER BY lsa.current_dpd DESC, lsa.id DESC LIMIT 500`;

    const res = await db.query(query, params);
    const safeRows = JSON.parse(
      JSON.stringify(res.rows, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      count: safeRows.length,
      data: safeRows,
    });
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    if (error.message?.includes('Authentication Required') ||
      error.message?.includes('EMAIL_VERIFICATION_REQUIRED') || error.message?.includes('Unauthorized')) {
      return RBACGuard.handleAuthError(error);
    }
    return NextResponse.json(
      { success: false, error: 'Failed to fetch servicing loans' },
      { status: 500 }
    );
  }
}
