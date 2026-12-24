// Phase 94: where a loan request really is. The request itself stops at "approved"; what happens next is recorded on the
// listing, the agreement, the payout and the closure. This reads all of them, so the borrower's tracker follows the loan.

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export type RequestStep =
  | 'DRAFT' | 'REVIEW' | 'APPROVED' | 'OPEN_TO_LENDERS' | 'FULLY_FUNDED' | 'AGREEMENT' | 'PAID_OUT' | 'REPAID'
  | 'NOT_FUNDED' | 'NOT_APPROVED' | 'WITHDRAWN';

export interface RequestProgress {
  step: RequestStep;
  /** 0 Draft, 1 Review, 2 Funding, 3 Paid out; 4 when every step is done; null when the request has ended without a loan. */
  stage: number | null;
}

const STAGE: Record<RequestStep, number | null> = {
  DRAFT: 0, REVIEW: 1, APPROVED: 2, OPEN_TO_LENDERS: 2, FULLY_FUNDED: 2, AGREEMENT: 2, PAID_OUT: 4, REPAID: 4,
  NOT_FUNDED: null, NOT_APPROVED: null, WITHDRAWN: null,
};

export function progressOf(r: { status: string; listing_status?: string | null; agreement_status?: string | null; paid_out?: boolean | null; closed?: boolean | null }): RequestProgress {
  const step = ((): RequestStep => {
    if (r.closed) return 'REPAID';
    if (r.paid_out) return 'PAID_OUT';
    if (r.status === 'DRAFT' || r.status === 'READY_FOR_SUBMISSION') return 'DRAFT';
    if (r.status === 'REJECTED') return 'NOT_APPROVED';
    if (r.status === 'WITHDRAWN' || r.status === 'CANCELLED') return 'WITHDRAWN';
    if (r.status !== 'APPROVED_FOR_NEXT_STAGE') return 'REVIEW';
    if (r.agreement_status && !['CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED'].includes(r.agreement_status)) return 'AGREEMENT';
    if (r.listing_status === 'FULLY_FUNDED') return 'FULLY_FUNDED';
    if (r.listing_status && ['ACTIVE', 'PUBLISHED', 'FUNDING_IN_PROGRESS', 'PAUSED'].includes(r.listing_status)) return 'OPEN_TO_LENDERS';
    if (r.listing_status === 'EXPIRED') return 'NOT_FUNDED';
    return 'APPROVED';
  })();
  return { step, stage: STAGE[step] };
}

/** Progress of the borrower's own requests, by request id. */
export async function requestProgress(db: Db, borrowerId: string, requestIds: string[]): Promise<Map<string, RequestProgress>> {
  if (requestIds.length === 0) return new Map();
  const rows = (await db.query(
    `SELECT r.id, r.status, l.status AS listing_status, a.status AS agreement_status,
            EXISTS (SELECT 1 FROM p2p_disbursements d WHERE d.agreement_id = a.id AND d.status = 'SETTLED') AS paid_out,
            EXISTS (SELECT 1 FROM p2p_loan_closures c WHERE c.agreement_id = a.id AND c.status = 'CLOSED') AS closed
       FROM borrower_loan_requests r
       LEFT JOIN LATERAL (SELECT ml.status FROM marketplace_listings ml WHERE ml.loan_request_id = r.id ORDER BY ml.id DESC LIMIT 1) l ON TRUE
       LEFT JOIN LATERAL (SELECT ag.id, ag.status FROM p2p_loan_agreements ag WHERE ag.loan_request_id = r.id ORDER BY ag.id DESC LIMIT 1) a ON TRUE
      WHERE r.borrower_id = $1 AND r.id::text = ANY($2::text[]);`,
    [borrowerId, requestIds]
  )).rows;
  return new Map(rows.map((r) => [String(r.id), progressOf(r)]));
}
