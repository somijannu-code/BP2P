// GET  /api/v1/operations/cooling-off-exits — borrowers' cooling-off exit requests (staff, read)
// POST /api/v1/operations/cooling-off-exits — { id, stage, decision, notes, reference? } (Phase 73)
//   stage MAKER:   decision RECOMMEND | REJECT   (ADMIN, OPERATIONS, OPERATIONS_MAKER)
//   stage CHECKER: decision APPROVE | REJECT     (ADMIN, OPERATIONS_CHECKER; never the maker)
//   stage PAYMENT: record the borrower's sandbox repayment with its reference (ADMIN, OPERATIONS, FINANCE_OPERATOR)
//   stage SETTLE_PROPOSE: propose paying the lenders back and closing the loan (ADMIN, OPERATIONS, OPERATIONS_MAKER)
//   stage SETTLE_DECIDE:  decision APPROVE | REJECT (ADMIN, OPERATIONS_CHECKER; never the settlement maker).
//                         Approval pays each lender on the sandbox rail and closes the loan, in one transaction.
// Every step needs the reviewer's own note (10+ characters). Sandbox only; no real money moves.
import { NextRequest } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import {
  checkerDecideCoolingOff, decideCoolingOffSettlement, listCoolingOffExitsForStaff, makerReviewCoolingOff, proposeCoolingOffSettlement,
  recordCoolingOffPayment,
} from '@/lib/borrower/cooling-off';
import { borrowerFeatureErrorResponse, json } from '@/lib/borrower/http';

export const dynamic = 'force-dynamic';

const READERS = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR'] as const;

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, [...READERS]);
    return json({ success: true, requests: await listCoolingOffExitsForStaff() });
  } catch (err) {
    return borrowerFeatureErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    // Staff only, before anything in the body is looked at; each stage narrows the roles further below.
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'FINANCE_OPERATOR']);
    const b = await req.json().catch(() => ({}));
    const id = String(b.id ?? '');
    const notes = typeof b.notes === 'string' ? b.notes : '';
    let row: any;
    if (b.stage === 'MAKER') {
      requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER']);
      row = await makerReviewCoolingOff({ id, makerUserId: resolveActorUserId(auth), decision: b.decision, notes });
    } else if (b.stage === 'CHECKER') {
      requireExactRole(auth, ['ADMIN', 'OPERATIONS_CHECKER']);
      row = await checkerDecideCoolingOff({ id, checkerUserId: resolveActorUserId(auth), decision: b.decision, notes });
    } else if (b.stage === 'PAYMENT') {
      requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'FINANCE_OPERATOR']);
      row = await recordCoolingOffPayment({ id, userId: resolveActorUserId(auth), reference: String(b.reference ?? ''), notes });
    } else if (b.stage === 'SETTLE_PROPOSE') {
      requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER']);
      row = await proposeCoolingOffSettlement({ id, makerUserId: resolveActorUserId(auth), notes });
    } else if (b.stage === 'SETTLE_DECIDE') {
      requireExactRole(auth, ['ADMIN', 'OPERATIONS_CHECKER']);
      row = await decideCoolingOffSettlement({ id, checkerUserId: resolveActorUserId(auth), decision: b.decision, notes });
    } else {
      throw new Error('VALIDATION_ERROR: stage must be MAKER, CHECKER, PAYMENT, SETTLE_PROPOSE or SETTLE_DECIDE.');
    }
    return json({ success: true, request: { id: String(row.id), status: row.status, nocNumber: row.noc_number || null } });
  } catch (err) {
    return borrowerFeatureErrorResponse(err);
  }
}
