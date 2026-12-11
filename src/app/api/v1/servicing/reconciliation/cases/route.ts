// =============================================================================
// Chronology Reconciliation Cases API Route
// POST /api/v1/servicing/reconciliation/cases
// GET /api/v1/servicing/reconciliation/cases
// Phase 26.1.3.2: Maker-Checker Historical Chronology Governance
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { ChronologyReconciliationService } from '@/lib/servicing/chronology-reconciliation-service';
import { PostgresConnectionManager } from '@/db/client';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN']);

    const authUserId = resolveActorUserId(auth);
    const actorRole = auth.role;

    const body = await req.json();
    const { installmentId, agreementId, reconciliationReason, events, submitImmediately = true } = body;

    if (!installmentId || !agreementId || !reconciliationReason || !events || !Array.isArray(events)) {
      return NextResponse.json(
        {
          success: false,
          code: 'MISSING_REQUIRED_FIELDS',
          error: 'installmentId, agreementId, reconciliationReason, and an array of events are required.',
        },
        { status: 400 }
      );
    }

    const parsedEvents = events.map((e: any) => ({
      paymentEventId: BigInt(e.paymentEventId),
      reconstructedSequenceNumber: Number(e.reconstructedSequenceNumber),
      proposedSequenceNumber: Number(e.proposedSequenceNumber),
      evidenceReference: String(e.evidenceReference),
      evidenceSha256: String(e.evidenceSha256),
      evidenceSourceType: e.evidenceSourceType,
      evidenceNotes: e.evidenceNotes,
      isReferenceOnly: Boolean(e.isReferenceOnly),
      evidenceDocumentUri: e.evidenceDocumentUri ? String(e.evidenceDocumentUri) : undefined,
      evidenceRawBytesSha256: e.evidenceRawBytesSha256 ? String(e.evidenceRawBytesSha256) : undefined,
    }));

    let result;
    if (submitImmediately) {
      result = await ChronologyReconciliationService.createAndSubmitCase({
        installmentId: BigInt(installmentId),
        agreementId: BigInt(agreementId),
        reconciliationReason,
        events: parsedEvents,
        actorUserId: BigInt(authUserId),
        actorRole,
      });
    } else {
      result = await ChronologyReconciliationService.createDraftCase({
        installmentId: BigInt(installmentId),
        agreementId: BigInt(agreementId),
        reconciliationReason,
        events: parsedEvents,
        actorUserId: BigInt(authUserId),
        actorRole,
      });
    }

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        message: 'Reconciliation case successfully created and submitted for Checker review.',
        data: result,
      }),
      { status: 201 }
    );
  } catch (err: any) {
    {
      const denied = authErrorResponse(err);
      if (denied) return denied;
    }
    return NextResponse.json(
      {
        success: false,
        code: err.message.includes(':') ? err.message.split(':')[0] : 'CASE_CREATION_FAILED',
        error: redactInternal(err.message),
      },
      { status: 400 }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN']);

    const { searchParams } = new URL(req.url);
    const caseId = searchParams.get('caseId');
    const installmentId = searchParams.get('installmentId');

    if (caseId) {
      const caseWithEvents = await ChronologyReconciliationService.getCaseWithEvents(BigInt(caseId));
      if (!caseWithEvents) {
        return NextResponse.json({ success: false, error: 'Case not found' }, { status: 404 });
      }
      return NextResponse.json(serializeWithBigInt({ success: true, data: caseWithEvents }));
    }

    if (installmentId) {
      const client = await PostgresConnectionManager.getClient();
      const res = await client.query<any>(
        `SELECT * FROM p2p_chronology_reconciliation_cases 
         WHERE installment_id = $1 
         ORDER BY id DESC;`,
        [installmentId]
      );
      const cases = res.rows.map((r: any) => ChronologyReconciliationService.mapCaseRow(r));
      return NextResponse.json(serializeWithBigInt({ success: true, data: cases }));
    }

    return NextResponse.json(
      { success: false, error: 'Either caseId or installmentId query parameter is required.' },
      { status: 400 }
    );
  } catch (err: any) {
    {
      const denied = authErrorResponse(err);
      if (denied) return denied;
    }
    return NextResponse.json(
      { success: false, error: redactInternal(err.message) },
      { status: 400 }
    );
  }
}
