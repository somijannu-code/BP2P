import { NextRequest, NextResponse } from 'next/server';
import { RepaymentAllocationService } from '@/lib/servicing/allocation';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import crypto from 'crypto';
import { authErrorResponse } from '@/lib/auth/route-auth';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const loanId = parseInt(params.id, 10);
    if (isNaN(loanId)) {
      return NextResponse.json({ success: false, error: 'Invalid loan ID' }, { status: 400 });
    }

    const auth = await RBACGuard.extractAuthVerified(request);
    RBACGuard.requireCsrfForCookieMutation(request, auth);
    RBACGuard.requireAuthenticated(auth);
    // Strict RBAC Separation: Collections officers and Lenders cannot alter allocations or mutate ledger balances
    RBACGuard.assertFinancialMutationAllowed(auth);

    // Verify loan existence and tenant ownership (SEC-05)
    const db = await PostgresConnectionManager.getClient();
    const loanRes = await db.query('SELECT borrower_id FROM loans WHERE id = $1', [loanId]);
    if (loanRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Loan not found' }, { status: 404 });
    }
    const loanBorrowerId = loanRes.rows[0].borrower_id;
    if (auth.role === 'BORROWER') {
      RBACGuard.requireBorrowerOwnership(auth, loanBorrowerId);
    } else if (!auth.isOperations) {
      // Only the borrower (own loan) or operations staff may record a repayment.
      throw new Error(`Unauthorized: Role '${auth.role}' is not permitted to record repayments.`);
    }

    const body = await request.json();
    const { amountPaise, chargesPaise = 0, transactionId } = body;

    if (!amountPaise || BigInt(amountPaise) <= 0n) {
      return NextResponse.json({ success: false, error: 'Valid amountPaise is required' }, { status: 400 });
    }

    // Authoritatively derive actor from session; never trust client-supplied actorId (SEC-09)
    const assignedActor =
      auth.role === 'BORROWER'
        ? `USER_BORROWER_${auth.userId}`
        : auth.isOperations
        ? `OPS_${auth.role}_${auth.userId}`
        : `USER_${auth.role}_${auth.userId}`;

    const txnId = transactionId || `TXN-REPAY-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const result = await RepaymentAllocationService.allocateRepayment({
      loanId: BigInt(loanId),
      paymentAmountPaise: BigInt(amountPaise),
      chargesDuePaise: BigInt(chargesPaise),
      providerTransactionId: txnId,
      allocatedBy: assignedActor,
    });

    // Record immutable audit event with authoritative actor identity
    await db.query(
      `INSERT INTO audit_events (actor_id, actor_role, action_type, target_entity_type, target_entity_id, ip_address, details)
       VALUES ($1, $2, 'REPAYMENT_ALLOCATED', 'LOAN', $3, $4, $5);`,
      [
        Number(auth.userId) || null,
        auth.role,
        loanId.toString(),
        request.headers.get('x-client-ip') || '127.0.0.1',
        JSON.stringify({
          allocatedBy: assignedActor,
          providerTransactionId: txnId,
          amountPaise: amountPaise.toString(),
          allocationUuid: result.allocationUuid,
        }),
      ]
    );

    const safeResult = JSON.parse(
      JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      message: 'Repayment successfully allocated according to waterfall rules',
      data: {
        ...safeResult,
        allocatedBy: assignedActor,
      },
    });
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return RBACGuard.handleAuthError(error);
  }
}
