// =============================================================================
// Phase 90 (A5): a borrower's income review, by borrower.
// GET   /api/v1/admin/borrowers/[id]/income-verification -> status & review history
// POST  -> maker submits   PATCH -> a different checker approves or rejects
// One set of rules for both addresses: this one and /api/v1/admin/income-checks use IncomeCheckService, so a review
// needs the documents (opened by both people) and the period they cover, wherever it is recorded.
// =============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { staffLabel } from '@/lib/admin/staff-names';
import { IncomeCheckService } from '@/lib/income/income-check-service';
import { loadIncomeState } from '@/lib/income/income-state';
import { incomeErrorResponse, staffActor } from '../../../income-checks/http';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const REVIEW_STATUS: Record<string, string> = { PENDING_CHECK: 'PENDING_CHECKER', CONFIRMED: 'APPROVED', RETURNED: 'REJECTED' };

async function borrowerId(ctx: Ctx): Promise<string> {
  const id = String((await ctx.params).id || '').trim();
  if (!/^\d{1,18}$/.test(id)) throw new Error('VALIDATION_ERROR: Invalid borrower ID.');
  return id;
}

/** Role refusals from the staff permission check, then the income check's own errors. */
const failed = (err: unknown) => (/ADMIN_RBAC_DENIED/.test(String((err as Error)?.message)) ? AdminRbacService.handleError(err) : incomeErrorResponse(err));

async function reviews(id: string, viewerId: number) {
  const db = await PostgresConnectionManager.getClient();
  return (await IncomeCheckService.history(db, id)).map((c) => ({
    id: c.id, version: c.version, status: REVIEW_STATUS[c.status] || c.status,
    verification_method: c.basis === 'BANK_STATEMENT' ? 'BANK_STATEMENT_VERIFIED' : 'DOCUMENT_VERIFIED',
    verified_monthly_income_paise: c.monthlyIncomePaise, basis: c.basis ?? null, period_from: c.periodFrom, period_to: c.periodTo,
    maker_label: staffLabel(c.makerUserId, c.makerRole, viewerId, c.makerName), maker_is_self: c.makerUserId === viewerId, maker_note: c.makerNote,
    checker_label: c.checkerUserId ? staffLabel(c.checkerUserId, c.checkerRole, viewerId, c.checkerName) : null, checker_note: c.checkerNote,
    created_at: c.recordedAt, decided_at: c.decidedAt, out_of_date_at: c.outOfDateAt,
  }));
}

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_UNDERWRITING_QUEUE');
    const id = await borrowerId(ctx);
    const state = await loadIncomeState(await PostgresConnectionManager.getClient(), id);
    if (!state) throw new Error('LOAN_REQUEST_NOT_FOUND: Borrower not found.');
    return NextResponse.json({
      success: true,
      income: {
        declaredMonthlyIncomePaise: state.declaredPaise?.toString() ?? null,
        verifiedMonthlyIncomePaise: state.verifiedPaise?.toString() ?? null,
        incomeVerificationStatus: state.verificationStatus,
      },
      reviews: await reviews(id, auth.authUserId || Number(auth.userId)),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return failed(err);
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await AdminRbacService.authorize(req, 'PERFORM_UNDERWRITING_REVIEW');
    const id = await borrowerId(ctx);
    const body = await req.json().catch(() => ({}));
    const actor = staffActor(req, auth);
    const check = await IncomeCheckService.record({
      participantId: id, basis: body.basis, monthlyIncomePaise: body.verifiedMonthlyIncomePaise, periodFrom: body.periodFrom, periodTo: body.periodTo,
      documentIds: Array.isArray(body.documentIds) ? body.documentIds : body.documentId ? [body.documentId] : [], note: body.note,
    }, actor);
    return NextResponse.json({ success: true, review: (await reviews(id, actor.userId)).find((r) => r.id === check.id) }, { status: 201 });
  } catch (err) {
    return failed(err);
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await AdminRbacService.authorize(req, 'DECIDE_UNDERWRITING_CHECKER');
    const id = await borrowerId(ctx);
    const body = await req.json().catch(() => ({}));
    const actor = staffActor(req, auth);
    const reviewId = String(body.reviewId || '').trim();
    if (!(await reviews(id, actor.userId)).some((r) => r.id === reviewId)) throw new Error('INCOME_CHECK_NOT_FOUND: Income review not found for this borrower.');
    const decision = String(body.decision || '').trim().toUpperCase();
    await IncomeCheckService.decide({ checkId: reviewId, decision: decision === 'APPROVE' ? 'CONFIRM' : decision === 'REJECT' ? 'RETURN' : '', note: body.note }, actor);
    return NextResponse.json({ success: true, review: (await reviews(id, actor.userId)).find((r) => r.id === reviewId) });
  } catch (err) {
    return failed(err);
  }
}
