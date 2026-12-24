// Phase 90: staff income checks.
// GET  /api/v1/admin/income-checks?participantId=... -> the borrower's income position and every check so far
// POST /api/v1/admin/income-checks -> maker step: record the income found in the borrower's documents
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { IncomeCheckService, INCOME_CHECKER_ROLES, INCOME_MAKER_ROLES, reviewDocuments } from '@/lib/income/income-check-service';
import { INCOME_CHECK_VALID_DAYS, incomeStateJson, loadIncomeState } from '@/lib/income/income-state';
import { incomeErrorResponse, staffActor } from './http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'UNDERWRITER', 'COMPLIANCE', 'KYC_OFFICER', 'AUDITOR']);
    const actor = staffActor(req, auth);
    const participantId = (req.nextUrl.searchParams.get('participantId') || '').trim();
    if (!/^\d{1,18}$/.test(participantId)) throw new Error('VALIDATION_ERROR: Choose a borrower.');
    const db = await PostgresConnectionManager.getClient();
    const state = await loadIncomeState(db, participantId);
    if (!state) throw new Error('LOAN_REQUEST_NOT_FOUND: That borrower was not found.');
    const checks = await IncomeCheckService.history(db, participantId);
    const canSeeDocuments = AdminRbacService.hasPermission(auth, 'VIEW_BORROWER_DOCUMENTS');
    const documents = canSeeDocuments ? await reviewDocuments(db, actor.userId, participantId) : [];
    await recordAdminAuditEvent({ auth, actionType: 'INCOME_CHECKS_VIEWED', targetEntityType: 'BORROWER', targetEntityId: participantId, client: db, ipAddress: actor.ipAddress, userAgent: actor.userAgent });
    return NextResponse.json(
      { success: true, income: incomeStateJson(state), checks, documents, documentsHidden: !canSeeDocuments, validDays: INCOME_CHECK_VALID_DAYS,
        viewer: { userId: actor.userId, canRecord: INCOME_MAKER_ROLES.includes(auth.role), canDecide: INCOME_CHECKER_ROLES.includes(auth.role) } },
      { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return incomeErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'UNDERWRITER']);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const body = await req.json().catch(() => ({}));
    const check = await IncomeCheckService.record(
      { loanRequestId: body.loanRequestId, participantId: body.participantId, basis: body.basis, monthlyIncomePaise: body.monthlyIncomePaise, periodFrom: body.periodFrom, periodTo: body.periodTo, documentIds: body.documentIds, note: body.note },
      staffActor(req, auth));
    return NextResponse.json({ success: true, check }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return incomeErrorResponse(err);
  }
}
