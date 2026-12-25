// Phase 93: GET ?status=&risk=&q=&page= — verified customers and when their KYC refresh is due. Counts and dates; no documents.
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { seesSanctionsCases } from '@/lib/compliance/maker-checker';
import { requireExactRole } from '@/lib/auth/route-auth';
import { KYC_REFRESH_PERIOD_NOTE, kycRefreshSchemaReady, refreshRows } from '@/lib/compliance/kyc-refresh';
import { NO_STORE, registerErrorResponse } from '@/lib/compliance/registers-http';

export const dynamic = 'force-dynamic';
const PAGE = 50;

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'KYC_OFFICER', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'AUDITOR']);
    const db = await getDb();
    if (!(await kycRefreshSchemaReady(db))) return NextResponse.json({ success: true, schemaReady: false }, { headers: NO_STORE });
    const sp = req.nextUrl.searchParams;
    const status = sp.get('status') || '';
    const risk = sp.get('risk') || '';
    const q = (sp.get('q') || '').trim().toLowerCase().slice(0, 100);
    const all = await refreshRows(db, { withoutMatches: !seesSanctionsCases(auth.role) });
    const count = (s: string) => all.filter((r) => r.status === s).length;
    const found = all
      .filter((r) => (!status || (status === 'CHANGE_REPORTED' ? r.changeReported : r.status === status)) && (!risk || r.risk === risk) && (!q || r.participantId === q || r.name.toLowerCase().includes(q)))
      .sort((a, b) => a.daysToDue - b.daysToDue || Number(a.participantId) - Number(b.participantId));
    const page = Math.min(Math.max(1, Number.parseInt(sp.get('page') || '1', 10) || 1), Math.max(1, Math.ceil(found.length / PAGE)));
    return NextResponse.json({
      success: true, schemaReady: true, periodNote: KYC_REFRESH_PERIOD_NOTE,
      counts: { overdue: count('OVERDUE'), dueSoon: count('DUE_SOON'), upToDate: count('UP_TO_DATE'), changeReported: all.filter((r) => r.changeReported).length },
      total: found.length, page, pageSize: PAGE,
      rows: found.slice((page - 1) * PAGE, page * PAGE).map((r) => ({
        participantId: r.participantId, name: r.name, kind: r.kind, risk: r.risk, riskKnown: r.riskKnown, verifiedOn: r.verifiedOn, confirmedOn: r.confirmedOn, dueDate: r.dueDate, status: r.status, daysToDue: r.daysToDue, changeReported: r.changeReported,
      })),
    }, { headers: NO_STORE });
  } catch (err) {
    return registerErrorResponse(err);
  }
}
