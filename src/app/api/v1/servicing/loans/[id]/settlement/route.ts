import { NextRequest, NextResponse } from 'next/server';
import { LoanSettlementService } from '@/lib/servicing/settlement';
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

    // Verify loan existence and tenant ownership
    const db = await PostgresConnectionManager.getClient();
    const loanRes = await db.query('SELECT borrower_id FROM loans WHERE id = $1', [loanId]);
    if (loanRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Loan not found' }, { status: 404 });
    }
    const loanBorrowerId = loanRes.rows[0].borrower_id;

    if (auth.role === 'BORROWER') {
      RBACGuard.requireBorrowerOwnership(auth, loanBorrowerId);
    } else if (!auth.isOperations) {
      throw new Error(`Unauthorized: Role '${auth.role}' is not permitted to perform settlement actions.`);
    }

    const body = await request.json();
    const { action, waiverPaise = 0, quoteUuid, paymentAmountPaise, transactionId, proposalUuid, decision, decisionNotes, waiverReason } = body;

    const clientIp = request.headers.get('x-client-ip') || '127.0.0.1';
    // Phase 70: concessions and decisions carry the staff member's own reason (no canned text).
    const ownWords = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const reasonText = ownWords(waiverReason);
    const notesText = ownWords(decisionNotes);
    const tooShort = (what: string) =>
      NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: `VALIDATION_ERROR: Write ${what} in your own words (at least 10 characters).` },
        { status: 400 }
      );

    if (action === 'GENERATE_QUOTE') {
      if (!auth.isOperations && BigInt(waiverPaise || 0) > 0n) {
        throw new Error('UNAUTHORIZED_WAIVER: Borrowers cannot grant concessions or waivers on their own loans.');
      }

      if (BigInt(waiverPaise || 0) > 0n && reasonText.length < 10) return tooShort('the reason for the concession');
      const quote = await LoanSettlementService.generateSettlementQuote(
        loanId,
        BigInt(waiverPaise),
        7,
        {
          makerUserId: auth.userId,
          waiverReason: reasonText || undefined,
        }
      );
      const safeQuote = JSON.parse(
        JSON.stringify(quote, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({
        success: true,
        message: 'Settlement quote generated successfully',
        data: safeQuote,
      });
    }

    if (action === 'PROPOSE_WAIVER') {
      if (!auth.isOperations) {
        throw new Error('UNAUTHORIZED_WAIVER: Only operations personnel can propose settlement concessions or waivers.');
      }
      if (!waiverPaise || BigInt(waiverPaise) <= 0n) {
        return NextResponse.json(
          { success: false, error: 'waiverPaise must be strictly positive' },
          { status: 400 }
        );
      }

      if (reasonText.length < 10) return tooShort('the reason for the waiver');
      const result = await LoanSettlementService.proposeSettlementWaiver({
        loanId,
        waiverPaise: BigInt(waiverPaise),
        waiverReason: reasonText,
        makerUserId: auth.userId,
        validityDays: body.validityDays || 7,
      });

      // Record immutable audit event with authoritative actor identity
      await db.query(
        `INSERT INTO audit_events (actor_id, actor_role, action_type, target_entity_type, target_entity_id, ip_address, details)
         VALUES ($1, $2, 'SETTLEMENT_WAIVER_PROPOSED', 'LOAN', $3, $4, $5);`,
        [
          Number(auth.userId) || null,
          auth.role,
          loanId.toString(),
          clientIp,
          JSON.stringify({
            proposalUuid: result.proposal.proposal_uuid,
            quoteUuid: result.quote.quote_uuid,
            waiverPaise: waiverPaise.toString(),
            termsHash: result.proposal.terms_hash,
            makerUserId: auth.userId,
          }),
        ]
      );

      const safeResult = JSON.parse(
        JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({
        success: true,
        message: 'Settlement waiver proposal submitted for Checker approval',
        data: safeResult,
      });
    }

    if (action === 'DECIDE_WAIVER') {
      if (!auth.isOperations) {
        throw new Error('UNAUTHORIZED_ROLE_ACTION: Only operations personnel can review or decide settlement waiver proposals.');
      }
      if (!proposalUuid || !decision || !['APPROVE', 'REJECT'].includes(decision)) {
        return NextResponse.json(
          { success: false, error: 'proposalUuid and valid decision (APPROVE / REJECT) are required' },
          { status: 400 }
        );
      }

      if (notesText.length < 10) return tooShort('the reason for your decision');
      const proposal = await LoanSettlementService.decideSettlementWaiver({
        proposalUuid,
        decision,
        checkerUserId: auth.userId,
        decisionNotes: notesText,
      });

      // Record immutable audit event with authoritative actor identity
      await db.query(
        `INSERT INTO audit_events (actor_id, actor_role, action_type, target_entity_type, target_entity_id, ip_address, details)
         VALUES ($1, $2, $3, 'SETTLEMENT_WAIVER_PROPOSAL', $4, $5, $6);`,
        [
          Number(auth.userId) || null,
          auth.role,
          decision === 'APPROVE' ? 'SETTLEMENT_WAIVER_APPROVED' : 'SETTLEMENT_WAIVER_REJECTED',
          proposalUuid,
          clientIp,
          JSON.stringify({
            proposalUuid,
            decision,
            checkerUserId: auth.userId,
            decisionNotes: notesText,
            loanId: proposal.loan_id,
          }),
        ]
      );

      const safeProposal = JSON.parse(
        JSON.stringify(proposal, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({
        success: true,
        message: `Settlement waiver proposal ${decision}D successfully`,
        data: safeProposal,
      });
    }

    if (action === 'EXECUTE_SETTLEMENT') {
      RBACGuard.assertFinancialMutationAllowed(auth);
      if (auth.role === 'BORROWER') {
        RBACGuard.requireBorrowerOwnership(auth, loanBorrowerId);
      }

      if (!quoteUuid || !paymentAmountPaise) {
        return NextResponse.json(
          { success: false, error: 'quoteUuid and paymentAmountPaise are required' },
          { status: 400 }
        );
      }
      const txnId = transactionId || `TXN-SETTLE-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const settlement = await LoanSettlementService.executeFinalSettlement(
        loanId,
        quoteUuid,
        BigInt(paymentAmountPaise),
        txnId
      );

      // Record immutable audit event with authoritative actor identity
      await db.query(
        `INSERT INTO audit_events (actor_id, actor_role, action_type, target_entity_type, target_entity_id, ip_address, details)
         VALUES ($1, $2, 'SETTLEMENT_EXECUTED', 'LOAN', $3, $4, $5);`,
        [
          Number(auth.userId) || null,
          auth.role,
          loanId.toString(),
          clientIp,
          JSON.stringify({
            quoteUuid,
            paymentAmountPaise: paymentAmountPaise.toString(),
            transactionId: txnId,
            repaymentId: settlement.repaymentId,
            status: settlement.status,
          }),
        ]
      );

      const safeSettlement = JSON.parse(
        JSON.stringify(settlement, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({
        success: true,
        message: 'Loan successfully settled and balance cleared',
        data: safeSettlement,
      });
    }

    return NextResponse.json(
      {
        success: false,
        error: 'Invalid action. Supported: GENERATE_QUOTE, PROPOSE_WAIVER, DECIDE_WAIVER, EXECUTE_SETTLEMENT',
      },
      { status: 400 }
    );
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return RBACGuard.handleAuthError(error);
  }
}
