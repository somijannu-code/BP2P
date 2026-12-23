import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { LoanServicingService } from '@/lib/servicing/service';
import { LoanSettlementService } from '@/lib/servicing/settlement';
import { RBACGuard } from '@/lib/auth/rbac';
import { authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const loanId = parseInt(params.id, 10);
    if (isNaN(loanId)) {
      return NextResponse.json({ success: false, error: 'Invalid loan ID' }, { status: 400 });
    }

    const auth = await RBACGuard.extractAuthVerified(request);
    RBACGuard.requireAuthenticated(auth);
    const db = await PostgresConnectionManager.getClient();

    // 1. Fetch Loan Borrower Profile for Tenant Isolation Check
    const loanRes = await db.query(
      `SELECT borrower_id FROM loans WHERE id = $1;`,
      [loanId]
    );
    if (loanRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: `Loan ID ${loanId} not found` }, { status: 404 });
    }
    const loanBorrowerId = loanRes.rows[0].borrower_id;

    // Tenant Isolation Enforcement:
    // If the caller is a BORROWER, they must own this loan
    if (auth.isBorrower) {
      RBACGuard.requireBorrowerOwnership(auth, loanBorrowerId);
    } else if (!auth.isOperations && !auth.isCompliance && !auth.isCollections) {
      // Lenders and other roles have no business reading another person's loan servicing account.
      throw new Error(`Unauthorized: Role '${auth.role}' is not permitted to view this loan account.`);
    }

    // 2. Servicing Account
    const servicingAccount = await LoanServicingService.getServicingAccount(loanId, { client: db });
    if (!servicingAccount) {
      return NextResponse.json(
        { success: false, error: `Servicing account for loan ${loanId} not found` },
        { status: 404 }
      );
    }

    // 3. Repayment Schedule
    const schedRes = await db.query(
      `SELECT * FROM repayment_schedules WHERE loan_id = $1 ORDER BY installment_number ASC`,
      [loanId]
    );

    // 4. Allocation Events
    const allocRes = await db.query(
      `SELECT * FROM repayment_allocation_events WHERE loan_id = $1 ORDER BY allocated_at DESC`,
      [loanId]
    );

    // 5. Delinquency History
    const delinqRes = await db.query(
      `SELECT * FROM delinquency_history WHERE loan_id = $1 ORDER BY recalculated_date DESC`,
      [loanId]
    );

    // 6. Servicing Audit Events
    const eventsRes = await db.query(
      `SELECT * FROM loan_servicing_events WHERE loan_id = $1 ORDER BY created_at DESC`,
      [loanId]
    );

    // 7. Closure Certificate if closed
    let closureCertificate = null;
    if (servicingAccount.status === 'CLOSED') {
      closureCertificate = await LoanSettlementService.getClosureCertificate(loanId, { client: db });
    }

    const responseData = {
      servicingAccount,
      repaymentSchedule: schedRes.rows,
      allocations: allocRes.rows,
      delinquencyHistory: delinqRes.rows,
      events: eventsRes.rows,
      closureCertificate
    };

    const safeData = JSON.parse(
      JSON.stringify(responseData, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      data: safeData
    });
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return RBACGuard.handleAuthError(error);
  }
}
