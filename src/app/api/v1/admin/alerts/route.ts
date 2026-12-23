// =============================================================================
// Phase 93: Permission-scoped staff alerts & SLA badge summary.
// GET /api/v1/admin/alerts -> counts & direct links ONLY for queues the signed-in
// staff member's role is permitted to view (no data leakage across staff roles).
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';

export const dynamic = 'force-dynamic';

export interface StaffAlertItem {
  key: string;
  label: string;
  count: number;
  href: string;
  urgent: boolean;
  note: string;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_EXECUTIVE_OVERVIEW');
    const db = await PostgresConnectionManager.getClient();
    const items: StaffAlertItem[] = [];

    const tasks: Promise<void>[] = [];

    if (AdminRbacService.hasPermission(auth, 'VIEW_GRIEVANCES')) {
      tasks.push(
        db
          .query<any>(
            `SELECT
               COUNT(*) FILTER (WHERE status NOT IN ('RESOLVED', 'CLOSED'))::int AS open_count,
               COUNT(*) FILTER (WHERE status = 'SUBMITTED' AND acknowledgment_due_at < CURRENT_TIMESTAMP)::int AS overdue_ack_count
             FROM grievance_tickets;`
          )
          .then((r) => {
            const openCount = Number(r.rows[0]?.open_count || 0);
            const overdueAck = Number(r.rows[0]?.overdue_ack_count || 0);
            if (overdueAck > 0) {
              items.push({
                key: 'grievances_ack_overdue',
                label: 'Complaints past 48-hour acknowledgement target',
                count: overdueAck,
                href: '/admin/grievances',
                urgent: true,
                note: 'Acknowledge promptly to meet the internal 48-hour target and 30-day RBI resolution limit.',
              });
            }
            if (openCount > 0) {
              items.push({
                key: 'grievances_open',
                label: 'Open customer complaints',
                count: openCount,
                href: '/admin/grievances',
                urgent: false,
                note: 'Includes submitted, acknowledged, investigation, reopened, and escalated tickets.',
              });
            }
          })
      );
    }

    if (AdminRbacService.hasPermission(auth, 'VIEW_UNDERWRITING_QUEUE')) {
      tasks.push(
        db
          .query<any>(
            `SELECT COUNT(*)::int AS n FROM income_verification_reviews WHERE status = 'PENDING_CHECKER';`
          )
          .then((r) => {
            const n = Number(r.rows[0]?.n || 0);
            if (n > 0) {
              items.push({
                key: 'income_verifications_pending',
                label: 'Income verification reviews awaiting checker',
                count: n,
                href: '/admin/borrowers',
                urgent: true,
                note: 'Requires an independent checker (different from the maker) to approve or reject.',
              });
            }
          })
          .catch(() => {})
      );
      tasks.push(
        db
          .query<any>(
            `SELECT COUNT(*)::int AS n FROM borrower_loan_requests WHERE status IN ('SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED');`
          )
          .then((r) => {
            const n = Number(r.rows[0]?.n || 0);
            if (n > 0) {
              items.push({
                key: 'underwriting_pending',
                label: 'Loan requests waiting in underwriting',
                count: n,
                href: '/admin/underwriting',
                urgent: false,
                note: 'Review verified income, repayment burden, and policy checks.',
              });
            }
          })
      );
    }

    if (AdminRbacService.hasPermission(auth, 'VIEW_KYC_QUEUE')) {
      tasks.push(
        db
          .query<any>(
            `SELECT COUNT(*)::int AS n FROM verification_cases WHERE status IN ('PENDING', 'SUBMITTED', 'PROCESSING', 'MANUAL_REVIEW', 'FAILED');`
          )
          .then((r) => {
            const n = Number(r.rows[0]?.n || 0);
            if (n > 0) {
              items.push({
                key: 'kyc_pending',
                label: 'Identity checks (KYC) needing review',
                count: n,
                href: '/admin/kyc',
                urgent: false,
                note: 'Open the KYC queue to assign, review, or decide cases.',
              });
            }
          })
      );
    }

    if (AdminRbacService.hasPermission(auth, 'VIEW_LENDERS')) {
      tasks.push(
        db
          .query<any>(
            `SELECT COUNT(*)::int AS n FROM ca_certification_verification_cases WHERE status IN ('PENDING_MAKER', 'PENDING_CHECKER');`
          )
          .then((r) => {
            const n = Number(r.rows[0]?.n || 0);
            if (n > 0) {
              items.push({
                key: 'ca_certs_pending',
                label: 'CA net-worth certificates awaiting review',
                count: n,
                href: '/admin/lenders',
                urgent: false,
                note: 'Maker-checker verification for higher lender exposure limits.',
              });
            }
          })
          .catch(() => {})
      );
    }

    await Promise.all(tasks);

    // Sort urgent items first
    items.sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.count - a.count);

    // Badge count counts urgent alerts plus distinct pending queues without double-counting overdue grievances inside open complaints.
    const urgentCount = items.filter((i) => i.urgent).reduce((s, i) => s + i.count, 0);
    const totalActionable = items
      .filter((i) => !(i.key === 'grievances_open' && items.some((x) => x.key === 'grievances_ack_overdue')))
      .reduce((s, i) => s + i.count, 0);

    return NextResponse.json({
      success: true,
      urgentCount,
      totalActionable,
      items,
      checkedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
