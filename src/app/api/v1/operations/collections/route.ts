// GET /api/v1/operations/collections — borrower repayments still to be paid out to lenders (Phase 70).
// Read-only list for the staff "Distribute to lenders" panel; distribution itself is the checker's
// POST /api/v1/operations/collections/[id]/distribute (sandbox escrow; live payouts stay blocked).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { PostgresConnectionManager } from '@/db/client';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';


export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN', 'COMPLIANCE', 'AUDITOR', 'COLLECTIONS', 'FINANCE_OPERATOR']);
    const db = await PostgresConnectionManager.getClient();
    const rows = (await db.query(
      `SELECT c.id, c.agreement_id, a.agreement_number, c.installment_id, c.amount_paise, c.status,
              c.received_on, c.must_clear_by, c.mode,
              COUNT(p.id)::int AS payouts_total,
              COUNT(p.id) FILTER (WHERE p.status = 'PAID')::int AS payouts_paid
         FROM p2p_borrower_collections c
         LEFT JOIN p2p_loan_agreements a ON a.id = c.agreement_id
         LEFT JOIN p2p_collection_payouts p ON p.collection_id = c.id
        WHERE c.status IN ('RECEIVED', 'DISTRIBUTING')
        GROUP BY c.id, a.agreement_number
        ORDER BY c.must_clear_by ASC, c.id ASC
        LIMIT 100;`
    )).rows.map((r: any) => ({
      ...r,
      // DATE columns: show the India calendar date (converting through UTC shifted them back a day).
      received_on: indiaDate(r.received_on),
      must_clear_by: indiaDate(r.must_clear_by),
    }));
    return NextResponse.json(serialize({ success: true, collections: rows, viewerRole: auth.role }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
