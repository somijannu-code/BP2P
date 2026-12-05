import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  const ipAddress = req.headers.get('x-forwarded-for') || '127.0.0.1';
  const userAgent = req.headers.get('user-agent') || 'NextJS-Client';
  let auth: any = null;
  let actor = 'unauthenticated';

  try {
    try {
      auth = await RBACGuard.extractAuthVerified(req);
      actor = `${auth.role}:${auth.userId}`;
    } catch {
      actor = 'unauthenticated';
    }

    const listingId = BigInt(params.id);

    if (!auth || auth.role !== 'LENDER') {
      try {
        const client = await PostgresConnectionManager.getClient();
        const listingRes = await client.query(
          `SELECT loan_id, borrower_id FROM marketplace_listings m JOIN loans l ON l.id = m.loan_id WHERE m.id = $1;`,
          [listingId.toString()]
        );
        const loanId = listingRes.rows.length > 0 ? listingRes.rows[0].loan_id : null;
        const borrowerId = listingRes.rows.length > 0 ? listingRes.rows[0].borrower_id : null;

        await client.query(
          `INSERT INTO borrower_identity_access_logs (
            lender_id, borrower_id, loan_id, authenticated_actor, access_type, access_status, rejection_reason, purpose, consent_reference, ip_address, user_agent
          ) VALUES ($1, $2, $3, $4, 'COMMITTED_LENDER_DISCLOSURE', 'REJECTED_UNAUTHORIZED', $5, 'BORROWER_IDENTITY_DISCLOSURE', NULL, $6, $7);`,
          [
            auth?.userId && !isNaN(Number(auth.userId)) ? auth.userId : null,
            borrowerId,
            loanId,
            actor,
            `Access Denied: Requester role '${auth?.role || 'NONE'}' is not an authorized LENDER session.`,
            ipAddress,
            userAgent,
          ]
        );
      } catch {
        // fail-safe logging
      }

      return NextResponse.json(
        {
          success: false,
          error: 'Access Denied (RBI Paragraph 40(1)(i)): Borrower identity is only accessible by authenticated lenders holding active allocations.',
          code: 'IDENTITY_ACCESS_DENIED',
        },
        { status: 403 }
      );
    }

    const lenderId = RBACGuard.assertLenderInvestmentAuthority(auth);

    const identity = await MarketplaceService.getDisclosedBorrowerIdentity(
      listingId,
      lenderId,
      { ipAddress, userAgent, authenticatedActor: actor }
    );

    return NextResponse.json({
      success: true,
      borrowerIdentity: identity,
    });
  } catch (err: any) {
    if (
      err.message?.includes('Unauthorized') ||
      err.message?.includes('Authentication Required') ||
      err.message?.includes('Access Denied') ||
      err.message?.includes('BOLA_IDOR_VIOLATION')
    ) {
      return NextResponse.json(
        { success: false, error: err.message, code: 'IDENTITY_ACCESS_DENIED' },
        { status: 403 }
      );
    }
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
