// =============================================================================
// Disbursement desk read model (Phase 65F): one row per agreement that is ready to fund or recently
// disbursed, with its latest funding call and disbursement, and the next step operations can take.
// Read-only. Borrower shown by participant id only (no name, PAN or account number).
// Staff are shown by display name, falling back to role and staff number; emails are never exposed here.
// =============================================================================

import { PostgresConnectionManager } from '@/db/client';
import { indiaDate } from '@/lib/time/india-date';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { staffLabel } from '@/lib/admin/staff-names';

export type DeskStage =
  | 'OPEN_FUNDING_CALL'          // maker: open a funding call
  | 'AWAITING_LENDER_PAYMENTS'   // lenders must pay
  | 'REQUEST_DISBURSEMENT'       // maker: request disbursement
  | 'AWAITING_CHECKER_APPROVAL'  // checker: approve or reject
  | 'READY_TO_EXECUTE'           // checker: execute
  | 'DISBURSED'
  | 'FUNDING_CLOSED';            // call expired/cancelled — lenders refunded; agreement needs a new call

// Staff labels: display name when set (migration 051), else role + staff number. Re-exported for callers.
export { staffLabel };

const d = (v: unknown) => indiaDate(v);

/** The next step for an agreement (aliases a, f, ds), decided in one place for the rows, the filter and the order. */
export const DESK_STAGE_SQL = `CASE
  WHEN a.status = 'DISBURSED' THEN 'DISBURSED'
  WHEN f.id IS NULL THEN 'OPEN_FUNDING_CALL'
  WHEN f.status IN ('EXPIRED', 'CANCELLED') THEN 'FUNDING_CLOSED'
  WHEN f.status = 'OPEN' THEN 'AWAITING_LENDER_PAYMENTS'
  WHEN ds.status = 'REQUESTED' THEN 'AWAITING_CHECKER_APPROVAL'
  WHEN ds.status = 'APPROVED' THEN 'READY_TO_EXECUTE'
  ELSE 'REQUEST_DISBURSEMENT' END`;

export const DESK_SELECT = `a.id, a.agreement_number, a.status, a.borrower_id, a.principal_amount_paise, a.origination_fee_paise,
  a.interest_rate_bps, a.tenure_months, a.participating_lenders_count, a.updated_at, ${DESK_STAGE_SQL} AS stage,
  f.id AS call_id, f.status AS call_status, f.pay_by_date, f.total_amount_paise AS call_total_paise,
  (SELECT COUNT(*)::int FROM p2p_lender_payins p WHERE p.funding_call_id = f.id) AS payins_total,
  (SELECT COUNT(*)::int FROM p2p_lender_payins p WHERE p.funding_call_id = f.id AND p.status IN ('RECEIVED', 'ALLOCATED')) AS payins_paid,
  (SELECT MIN(p.must_clear_by) FROM p2p_lender_payins p WHERE p.funding_call_id = f.id AND p.status = 'RECEIVED') AS earliest_clear_by,
  ds.id AS disb_id, ds.status AS disb_status, ds.net_amount_paise, ds.maker_user_id, ds.checker_user_id,
  ds.value_date, ds.utr_number, ds.beneficiary_account_masked, ds.failure_reason,
  mu.role AS maker_role, cu.role AS checker_role, mu.display_name AS maker_name, cu.display_name AS checker_name`;

export const DESK_FROM = `p2p_loan_agreements a
  LEFT JOIN LATERAL (SELECT * FROM p2p_funding_calls fc WHERE fc.agreement_id = a.id ORDER BY fc.id DESC LIMIT 1) f ON TRUE
  LEFT JOIN LATERAL (SELECT * FROM p2p_disbursements x WHERE x.agreement_id = a.id ORDER BY x.id DESC LIMIT 1) ds ON TRUE
  LEFT JOIN auth_users mu ON mu.id = ds.maker_user_id
  LEFT JOIN auth_users cu ON cu.id = ds.checker_user_id`;

export const DESK_WHERE = `a.status IN ('PRE_DISBURSEMENT_READY', 'DISBURSED')`;

export async function loadDisbursementDesk(limit = 100, viewerUserId?: number) {
  const db = await PostgresConnectionManager.getClient();
  const rows = (await db.query(
    `SELECT ${DESK_SELECT} FROM ${DESK_FROM} WHERE ${DESK_WHERE} ORDER BY (a.status = 'DISBURSED'), a.updated_at DESC LIMIT $1;`,
    [Math.min(Math.max(limit, 1), 200)]
  )).rows;
  return mapDeskRows(rows, viewerUserId);
}

export function mapDeskRows(rows: any[], viewerUserId?: number) {
  const today = istBusinessDate();
  return rows.map((r: any) => {
    const stage = r.stage as DeskStage;
    const clearBy = d(r.earliest_clear_by);
    return {
      agreementId: String(r.id),
      agreementNumber: r.agreement_number,
      agreementStatus: r.status,
      borrowerId: String(r.borrower_id),
      principalPaise: String(r.principal_amount_paise),
      feePaise: String(r.origination_fee_paise || 0),
      interestRateBps: Number(r.interest_rate_bps),
      tenureMonths: Number(r.tenure_months),
      lenders: Number(r.participating_lenders_count),
      stage,
      fundingCall: r.call_id ? {
        id: String(r.call_id), status: r.call_status, payByDate: d(r.pay_by_date),
        paid: Number(r.payins_paid), total: Number(r.payins_total), mustClearBy: clearBy,
        // Funds must leave the Lenders' Escrow by this date; today means "disburse today or it is refunded".
        clearsToday: clearBy !== null && clearBy <= today,
      } : null,
      disbursement: r.disb_id ? {
        id: String(r.disb_id), status: r.disb_status, netPaise: String(r.net_amount_paise),
        makerUserId: r.maker_user_id ? String(r.maker_user_id) : null, checkerUserId: r.checker_user_id ? String(r.checker_user_id) : null,
        makerLabel: staffLabel(r.maker_user_id, r.maker_role, viewerUserId, r.maker_name), checkerLabel: staffLabel(r.checker_user_id, r.checker_role, viewerUserId, r.checker_name),
        valueDate: d(r.value_date), utr: r.utr_number || null, beneficiaryMasked: r.beneficiary_account_masked, failureReason: r.failure_reason || null,
      } : null,
    };
  });
}
