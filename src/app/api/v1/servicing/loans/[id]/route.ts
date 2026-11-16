import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { LoanServicingService } from '@/lib/servicing/service';
import { LoanSettlementService } from '@/lib/servicing/settlement';

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const loanId = parseInt(params.id, 10);
    if (isNaN(loanId)) {
      return NextResponse.json({ success: false, error: 'Invalid loan ID' }, { status: 400 });
    }

    const db = await PostgresConnectionManager.getClient();

    // 1. Servicing Account
    const servicingAccount = await LoanServicingService.getServicingAccount(loanId, { client: db });
    if (!servicingAccount) {
      return NextResponse.json(
        { success: false, error: `Servicing account for loan ${loanId} not found` },
        { status: 404 }
      );
    }

    // 2. Repayment Schedule
    const schedRes = await db.query(
      `SELECT * FROM repayment_schedules WHERE loan_id = $1 ORDER BY installment_number ASC`,
      [loanId]
    );

    // 3. Allocation Events
    const allocRes = await db.query(
      `SELECT * FROM repayment_allocation_events WHERE loan_id = $1 ORDER BY allocated_at DESC`,
      [loanId]
    );

    // 4. Delinquency History
    const delinqRes = await db.query(
      `SELECT * FROM delinquency_history WHERE loan_id = $1 ORDER BY recalculated_date DESC`,
      [loanId]
    );

    // 5. Servicing Audit Events
    const eventsRes = await db.query(
      `SELECT * FROM loan_servicing_events WHERE loan_id = $1 ORDER BY created_at DESC`,
      [loanId]
    );

    // 6. Closure Certificate if closed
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
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch loan servicing details' },
      { status: 500 }
    );
  }
}
