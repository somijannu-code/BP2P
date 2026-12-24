// =============================================================================
// Phase 87: business-continuity servicing register.
// RBI NBFC-P2P Directions 2025: para 9(4) and para 56 (a Board-approved Business Continuity Plan for
// safekeeping of information and documents and servicing of loans for their full tenure if the platform
// closes) and para 58 (arrangements for a third party to keep administering the loan agreements).
//
// One self-contained record of everything a successor needs to keep servicing every loan:
//   - each live loan's terms, the agreement text and hash, and the full repayment schedule;
//   - each lender's share, what they have received and been paid, and what is still owed to them;
//   - money in transit (lender pay-ins held, collections not yet paid out) and escrow balances;
//   - contact details for every borrower and lender involved (lenders' nominees too);
//   - closed loans with their no-dues certificate numbers, for later queries.
// Built read-only from the database and reconciled before it is encrypted. The platform keeps only masked
// bank account numbers, so only masked numbers appear here.
// =============================================================================

import crypto from 'crypto';
import zlib from 'zlib';
import { indiaDate } from '@/lib/time/india-date';
import { istBusinessDate } from '@/lib/servicing/date-utils';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export const REGISTER_SCHEMA = 'bankscart.servicing-register/v1';
export const REGISTER_FILE_MAGIC = Buffer.from('BKSREG01', 'ascii');

export type RegisterPurpose = 'BCP_DRILL' | 'REGULATOR_INSPECTION' | 'SUCCESSOR_SERVICER_HANDOVER';
export type LoanServicingStatus = 'ACTIVE' | 'OVERDUE' | 'WRITTEN_OFF_IN_RECOVERY';

const big = (v: unknown) => BigInt((v as any) ?? 0);
const s = (v: bigint) => v.toString();
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
const ts = (v: unknown) => (v ? new Date(v as any).toISOString() : null);

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

export interface RegisterParticipant {
  participantId: string;
  type: string;
  name: string | null;
  mobile: string | null;
  /** True only when the customer confirmed this number with a code (Phase 89B). */
  mobileConfirmed: boolean;
  email: string | null;
  status: string | null;
  preferredLanguage: string | null;
  panMasked: string | null;
  address: { type: string; line1: string | null; line2: string | null; landmark: string | null; city: string | null; state: string | null; pincode: string | null; country: string | null } | null;
  bankAccount: { accountMasked: string | null; ifsc: string | null; holderName: string | null; verifiedBy: string | null } | null;
  nominee: { name: string; relationship: string | null; contact: string | null } | null;
}

export interface RegisterInstallment {
  number: number;
  dueDate: string | null;
  openingPrincipalPaise: string;
  principalPaise: string;
  interestPaise: string;
  totalPaise: string;
  paidPrincipalPaise: string;
  paidInterestPaise: string;
  paidTotalPaise: string;
  outstandingPrincipalPaise: string;
  outstandingInterestPaise: string;
  outstandingTotalPaise: string;
  status: string;
  dpd: number;
  lastPaymentDate: string | null;
}

export interface RegisterLenderShare {
  lenderParticipantId: string;
  commitmentId: string | null;
  shareBps: number;
  principalLentPaise: string;
  monthlyEmiSharePaise: string;
  principalReceivedPaise: string;
  interestReceivedPaise: string;
  paidToLenderPaise: string;
  awaitingPayoutPaise: string;
  outstandingPrincipalPaise: string;
  writtenOffPrincipalPaise: string;
  writtenOffInterestPaise: string;
  recoveredAfterWriteOffPaise: string;
}

export interface RegisterLoan {
  agreementId: string;
  agreementUuid: string | null;
  agreementNumber: string | null;
  servicingStatus: LoanServicingStatus;
  borrowerParticipantId: string;
  disbursedOn: string | null;
  disbursedNetPaise: string;
  principalPaise: string;
  interestRateBps: number;
  aprBps: number | null;
  tenureMonths: number;
  monthlyEmiPaise: string;
  totalRepaymentPaise: string;
  originationFeePaise: string;
  emiDay: number | null;
  maturityDate: string | null;
  schedule: {
    status: string | null;
    totalPrincipalPaise: string;
    totalInterestPaise: string;
    paidPrincipalPaise: string;
    paidInterestPaise: string;
    outstandingPrincipalPaise: string;
    outstandingInterestPaise: string;
    outstandingTotalPaise: string;
    installments: RegisterInstallment[];
  };
  overdue: { oldestUnpaidDueDate: string | null; dpd: number; overduePaise: string };
  nextDue: { dueDate: string | null; amountPaise: string };
  writeOff: { writtenOffOn: string | null; principalPaise: string; interestPaise: string } | null;
  lenders: RegisterLenderShare[];
  agreement: { versionNumber: number | null; contentHash: string | null; text: string | null; terms: unknown };
  kfs: { version: string | null; hash: string | null; acknowledgedAt: string | null } | null;
  acceptances: Array<{ participantId: string | null; role: string | null; acceptedAt: string | null; termsHash: string | null }>;
}

export interface RegisterClosedLoan {
  agreementId: string;
  agreementNumber: string | null;
  borrowerParticipantId: string;
  principalPaise: string;
  disbursedOn: string | null;
  closedOn: string | null;
  closureType: string;
  nocNumber: string | null;
}

export interface ServicingRegister {
  header: {
    schema: typeof REGISTER_SCHEMA;
    generatedAt: string;
    asOfDate: string;
    environment: string;
    purpose: RegisterPurpose;
    exportId: string | null;
    counts: { liveLoans: number; closedLoans: number; participants: number; installments: number; lenderShares: number };
    totals: {
      outstandingPrincipalPaise: string;
      outstandingInterestPaise: string;
      outstandingTotalPaise: string;
      overduePaise: string;
      awaitingPayoutToLendersPaise: string;
      moneyInTransitPaise: string;
      escrowReconciledBalancePaise: string;
    };
    reconciliation: { ok: boolean; issues: string[]; notes: string[] };
    limitations: string[];
  };
  participants: RegisterParticipant[];
  loans: RegisterLoan[];
  closedLoans: RegisterClosedLoan[];
  moneyInTransit: {
    lenderPayinsHeld: Array<{ payinId: string; agreementId: string | null; lenderParticipantId: string; amountPaise: string; receivedOn: string | null }>;
    collectionsNotDistributed: Array<{ collectionId: string; agreementId: string; borrowerParticipantId: string; amountPaise: string; receivedOn: string | null; status: string }>;
    lenderPayoutsPending: Array<{ payoutId: string; agreementId: string | null; lenderParticipantId: string; amountPaise: string; status: string }>;
    coolingOffPayoutsPlanned: Array<{ payoutId: string; agreementId: string; lenderParticipantId: string; amountPaise: string }>;
  };
  escrowAccounts: Array<{ id: string; accountMasked: string | null; bankName: string | null; trusteeName: string | null; poolType: string | null; reconciledBalancePaise: string; active: boolean }>;
}

export const REGISTER_LIMITATIONS = [
  'The platform stores only masked bank account numbers. Confirm full payout and repayment account details with the escrow trustee bank or the participant before paying.',
  'Repayment mandates (eNACH) are not active, so no mandate references are included.',
  'Identity documents and evidence files stay in the encrypted document vault and the database backups; this register carries what is needed to keep servicing the loans.',
  'Participant details may be shared with a third party only as the participants have agreed (para 48) and under a signed servicing agreement (para 33).',
];

const ids = (rows: any[], k: string) => [...new Set(rows.map((r) => String(r[k])))];

/** Builds the register from the database (reads only). */
export async function buildServicingRegister(
  db: Db,
  opts: { purpose: RegisterPurpose; exportId?: string | null; asOfDate?: string; environment?: string } = { purpose: 'BCP_DRILL' }
): Promise<ServicingRegister> {
  const asOf = opts.asOfDate || istBusinessDate();
  const agreements = (await db.query(
    `SELECT a.id, a.agreement_uuid, a.agreement_number, a.borrower_id, a.principal_amount_paise, a.interest_rate_bps,
            a.tenure_months, a.monthly_emi_paise, a.total_repayment_paise, a.origination_fee_paise, a.current_version_number,
            ml.apr_bps, d.value_date AS disbursed_on, d.net_amount_paise AS disbursed_net_paise,
            sch.id AS schedule_id, sch.status AS schedule_status, sch.total_principal_paise, sch.total_interest_paise,
            sch.paid_principal_paise, sch.paid_interest_paise, sch.outstanding_principal_paise, sch.outstanding_interest_paise,
            sch.outstanding_total_paise, sch.preferred_emi_day,
            cl.closure_type, cl.noc_number, cl.noc_issued_at, cl.decided_at AS closed_at,
            wo.written_off_on, wo.principal_paise AS written_off_principal_paise, wo.interest_paise AS written_off_interest_paise,
            co.settled_at AS cooling_off_settled_at, co.noc_number AS cooling_off_noc_number
       FROM p2p_loan_agreements a
       JOIN LATERAL (SELECT dx.value_date, dx.net_amount_paise FROM p2p_disbursements dx
                      WHERE dx.agreement_id = a.id AND dx.status = 'SETTLED' ORDER BY dx.id DESC LIMIT 1) d ON TRUE
       LEFT JOIN marketplace_listings ml ON ml.id = a.marketplace_listing_id
       LEFT JOIN LATERAL (SELECT * FROM p2p_repayment_schedules sx WHERE sx.agreement_id = a.id ORDER BY sx.id DESC LIMIT 1) sch ON TRUE
       LEFT JOIN LATERAL (SELECT * FROM p2p_loan_closures cx WHERE cx.agreement_id = a.id AND cx.status = 'CLOSED' ORDER BY cx.id DESC LIMIT 1) cl ON TRUE
       LEFT JOIN LATERAL (SELECT * FROM p2p_loan_write_offs wx WHERE wx.agreement_id = a.id AND wx.status = 'WRITTEN_OFF' ORDER BY wx.id DESC LIMIT 1) wo ON TRUE
       LEFT JOIN LATERAL (SELECT ce.settled_at, ce.noc_number FROM p2p_cooling_off_exits ce
                           WHERE ce.agreement_id = a.id AND ce.status = 'SETTLED' ORDER BY ce.id DESC LIMIT 1) co ON TRUE
      WHERE a.status = 'DISBURSED'
      ORDER BY a.id;`
  )).rows;

  const closedRows: any[] = [];
  const liveRows: any[] = [];
  for (const r of agreements) {
    const closed = !!r.noc_issued_at || !!r.cooling_off_settled_at || ['COMPLETED', 'SETTLED', 'CANCELLED'].includes(r.schedule_status);
    (closed ? closedRows : liveRows).push(r);
  }
  const liveIds = ids(liveRows, 'id');
  const scheduleIds = liveRows.filter((r) => r.schedule_id).map((r) => String(r.schedule_id));

  const none = Promise.resolve({ rows: [] as any[] });
  const [inst, parts, attr, paid, losses, recov, versions, kfs, acc] = await Promise.all([
    scheduleIds.length ? db.query(
      `SELECT * FROM p2p_repayment_installments WHERE schedule_id::text = ANY($1::text[]) ORDER BY agreement_id, installment_number;`, [scheduleIds]) : none,
    liveIds.length ? db.query(
      `SELECT lp.agreement_id, lp.lender_id, lp.commitment_id, lp.committed_amount_paise, lp.share_bps, lp.monthly_emi_share_paise
         FROM p2p_loan_agreement_lender_participations lp
         JOIN p2p_loan_agreements a ON a.id = lp.agreement_id
         LEFT JOIN p2p_loan_agreement_versions v ON v.id = lp.agreement_version_id
        WHERE lp.agreement_id::text = ANY($1::text[]) AND (v.id IS NULL OR v.version_number = a.current_version_number)
        ORDER BY lp.agreement_id, lp.lender_id;`, [liveIds]) : none,
    liveIds.length ? db.query(
      `SELECT agreement_id, lender_id, COALESCE(SUM(principal_share_paise), 0) AS principal, COALESCE(SUM(interest_share_paise), 0) AS interest
         FROM p2p_lender_repayment_attributions
        WHERE attribution_status = 'ATTRIBUTED' AND agreement_id::text = ANY($1::text[])
        GROUP BY agreement_id, lender_id;`, [liveIds]) : none,
    liveIds.length ? db.query(
      `SELECT at.agreement_id, po.lender_id, COALESCE(SUM(po.amount_paise), 0) AS paid
         FROM p2p_collection_payouts po JOIN p2p_lender_repayment_attributions at ON at.id = po.attribution_id
        WHERE po.status = 'PAID' AND at.agreement_id::text = ANY($1::text[])
        GROUP BY at.agreement_id, po.lender_id;`, [liveIds]) : none,
    liveIds.length ? db.query(
      `SELECT l.agreement_id, l.lender_id, SUM(l.principal_loss_paise) AS principal, SUM(l.interest_loss_paise) AS interest
         FROM p2p_write_off_lender_losses l JOIN p2p_loan_write_offs w ON w.id = l.write_off_id AND w.status = 'WRITTEN_OFF'
        WHERE l.agreement_id::text = ANY($1::text[]) GROUP BY l.agreement_id, l.lender_id;`, [liveIds]) : none,
    liveIds.length ? db.query(
      `SELECT agreement_id, lender_id, SUM(principal_paise + interest_paise) AS recovered
         FROM p2p_write_off_recoveries WHERE agreement_id::text = ANY($1::text[]) GROUP BY agreement_id, lender_id;`, [liveIds]) : none,
    liveIds.length ? db.query(
      `SELECT v.agreement_id, v.version_number, v.content_hash, v.rendered_agreement_text, v.agreement_terms
         FROM p2p_loan_agreement_versions v JOIN p2p_loan_agreements a ON a.id = v.agreement_id AND v.version_number = a.current_version_number
        WHERE v.agreement_id::text = ANY($1::text[]);`, [liveIds]) : none,
    liveIds.length ? db.query(
      `SELECT DISTINCT ON (agreement_id) agreement_id, kfs_version, kfs_hash, acknowledged_at
         FROM p2p_kfs_acknowledgements WHERE agreement_id::text = ANY($1::text[]) ORDER BY agreement_id, id DESC;`, [liveIds]) : none,
    liveIds.length ? db.query(
      `SELECT agreement_id, participant_id, participant_role, accepted_at, accepted_terms_hash
         FROM p2p_loan_agreement_acceptances
        WHERE acceptance_status = 'ACCEPTED' AND agreement_id::text = ANY($1::text[]) ORDER BY agreement_id, id;`, [liveIds]) : none,
  ]);

  const [payinsHeld, collections, payoutsPending, coolingPlanned, escrow] = await Promise.all([
    db.query(`SELECT id, agreement_id, lender_id, amount_paise, received_on FROM p2p_lender_payins WHERE status = 'RECEIVED' ORDER BY id;`),
    db.query(`SELECT id, agreement_id, borrower_id, amount_paise, received_on, status FROM p2p_borrower_collections WHERE status IN ('RECEIVED', 'DISTRIBUTING') ORDER BY id;`),
    db.query(
      `SELECT po.id, at.agreement_id, po.lender_id, po.amount_paise, po.status
         FROM p2p_collection_payouts po LEFT JOIN p2p_lender_repayment_attributions at ON at.id = po.attribution_id
        WHERE po.status <> 'PAID' ORDER BY po.id;`),
    db.query(`SELECT id, agreement_id, lender_id, amount_paise FROM p2p_cooling_off_lender_payouts WHERE status = 'PLANNED' ORDER BY id;`),
    db.query(`SELECT id, account_number_masked, bank_name, trustee_name, pool_type, current_reconciled_balance_paise, is_active FROM escrow_accounts ORDER BY id;`),
  ]);

  const group = <T,>(rows: any[], key: (r: any) => string) => {
    const m = new Map<string, T[]>();
    for (const r of rows) {
      const k = key(r);
      if (!m.has(k)) m.set(k, []);
      (m.get(k) as T[]).push(r);
    }
    return m;
  };
  const instBy = group<any>(inst.rows, (r) => String(r.agreement_id));
  const partsBy = group<any>(parts.rows, (r) => String(r.agreement_id));
  const accBy = group<any>(acc.rows, (r) => String(r.agreement_id));
  const pair = (r: any) => `${r.agreement_id}:${r.lender_id}`;
  const attrBy = new Map<string, any>(attr.rows.map((r: any) => [pair(r), r]));
  const paidBy = new Map<string, bigint>(paid.rows.map((r: any) => [pair(r), big(r.paid)]));
  const lossBy = new Map<string, any>(losses.rows.map((r: any) => [pair(r), r]));
  const recovBy = new Map<string, bigint>(recov.rows.map((r: any) => [pair(r), big(r.recovered)]));
  const verBy = new Map<string, any>(versions.rows.map((r: any) => [String(r.agreement_id), r]));
  const kfsBy = new Map<string, any>(kfs.rows.map((r: any) => [String(r.agreement_id), r]));

  const issues: string[] = [];
  const notes: string[] = [];
  let outPrincipal = 0n;
  let outInterest = 0n;
  let outTotal = 0n;
  let overdueTotal = 0n;
  let awaitingTotal = 0n;
  let installmentsCount = 0;
  let shareCount = 0;

  const loans: RegisterLoan[] = liveRows.map((r) => {
    const k = String(r.id);
    const ref = r.agreement_number || `agreement ${k}`;
    const instRows = instBy.get(k) || [];
    installmentsCount += instRows.length;
    const installments: RegisterInstallment[] = instRows.map((i) => ({
      number: Number(i.installment_number),
      dueDate: indiaDate(i.due_date),
      openingPrincipalPaise: s(big(i.opening_principal_paise)),
      principalPaise: s(big(i.scheduled_principal_paise)),
      interestPaise: s(big(i.scheduled_interest_paise)),
      totalPaise: s(big(i.total_installment_paise)),
      paidPrincipalPaise: s(big(i.paid_principal_paise)),
      paidInterestPaise: s(big(i.paid_interest_paise)),
      paidTotalPaise: s(big(i.paid_total_paise)),
      outstandingPrincipalPaise: s(big(i.outstanding_principal_paise)),
      outstandingInterestPaise: s(big(i.outstanding_interest_paise)),
      outstandingTotalPaise: s(big(i.outstanding_total_paise)),
      status: String(i.status),
      dpd: Number(i.dpd || 0),
      lastPaymentDate: indiaDate(i.last_payment_date),
    }));
    const unpaid = installments.filter((i) => !['PAID', 'WAIVED', 'CANCELLED'].includes(i.status) && big(i.outstandingTotalPaise) > 0n);
    const oldest = unpaid.map((i) => i.dueDate as string).filter(Boolean).sort()[0] || null;
    const overduePaise = unpaid.filter((i) => i.dueDate && (i.dueDate as string) < asOf).reduce((t, i) => t + big(i.outstandingTotalPaise), 0n);
    const next = unpaid.filter((i) => i.dueDate && (i.dueDate as string) >= asOf).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0];
    const dpd = oldest && oldest < asOf ? daysBetween(oldest, asOf) : 0;
    const writtenOff = !!r.written_off_on || r.schedule_status === 'WRITTEN_OFF';

    // Reconciliation: the schedule, its instalments and the lender shares must agree with the loan's terms.
    const principal = big(r.principal_amount_paise);
    const schedPrincipal = installments.reduce((t, i) => t + big(i.principalPaise), 0n);
    if (installments.length === 0) issues.push(`${ref}: no repayment instalments`);
    else if (schedPrincipal !== principal) issues.push(`${ref}: instalment principal adds up to ${schedPrincipal}, not the loan principal ${principal}`);
    const instOutstanding = installments.reduce((t, i) => t + big(i.outstandingPrincipalPaise), 0n);
    if (r.schedule_id && big(r.outstanding_principal_paise) !== instOutstanding) {
      issues.push(`${ref}: schedule outstanding principal ${big(r.outstanding_principal_paise)} differs from its instalments (${instOutstanding})`);
    }
    const pRows = partsBy.get(k) || [];
    const committed = pRows.reduce((t, p) => t + big(p.committed_amount_paise), 0n);
    const bps = pRows.reduce((t, p) => t + Number(p.share_bps || 0), 0);
    if (pRows.length === 0) issues.push(`${ref}: no lender participations`);
    else {
      if (committed !== principal) issues.push(`${ref}: lender shares add up to ${committed}, not the loan principal ${principal}`);
      if (bps !== 10000) issues.push(`${ref}: lender share percentages add up to ${bps / 100}%, not 100%`);
    }

    const lenders: RegisterLenderShare[] = pRows.map((p) => {
      const key = pair(p);
      const a = attrBy.get(key);
      const lent = big(p.committed_amount_paise);
      const pr = big(a?.principal);
      const inr = big(a?.interest);
      const paidOut = paidBy.get(key) || 0n;
      const awaiting = pr + inr - paidOut > 0n ? pr + inr - paidOut : 0n;
      awaitingTotal += awaiting;
      shareCount += 1;
      const loss = lossBy.get(key);
      return {
        lenderParticipantId: String(p.lender_id),
        commitmentId: str(p.commitment_id),
        shareBps: Number(p.share_bps || 0),
        principalLentPaise: s(lent),
        monthlyEmiSharePaise: s(big(p.monthly_emi_share_paise)),
        principalReceivedPaise: s(pr),
        interestReceivedPaise: s(inr),
        paidToLenderPaise: s(paidOut),
        awaitingPayoutPaise: s(awaiting),
        outstandingPrincipalPaise: s(lent > pr ? lent - pr : 0n),
        writtenOffPrincipalPaise: s(big(loss?.principal)),
        writtenOffInterestPaise: s(big(loss?.interest)),
        recoveredAfterWriteOffPaise: s(recovBy.get(key) || 0n),
      };
    });
    const lenderOutstanding = lenders.reduce((t, l) => t + big(l.outstandingPrincipalPaise), 0n);
    if (pRows.length > 0 && !writtenOff && lenderOutstanding !== instOutstanding) {
      notes.push(`${ref}: lenders' outstanding principal (${lenderOutstanding}) and the schedule's (${instOutstanding}) differ by ${lenderOutstanding - instOutstanding} paise (rounding of each repayment split)`);
    }

    outPrincipal += instOutstanding;
    outInterest += installments.reduce((t, i) => t + big(i.outstandingInterestPaise), 0n);
    outTotal += installments.reduce((t, i) => t + big(i.outstandingTotalPaise), 0n);
    overdueTotal += overduePaise;
    const v = verBy.get(k);
    const kf = kfsBy.get(k);
    const last = installments[installments.length - 1];
    return {
      agreementId: k,
      agreementUuid: str(r.agreement_uuid),
      agreementNumber: str(r.agreement_number),
      servicingStatus: writtenOff ? 'WRITTEN_OFF_IN_RECOVERY' : dpd > 0 ? 'OVERDUE' : 'ACTIVE',
      borrowerParticipantId: String(r.borrower_id),
      disbursedOn: indiaDate(r.disbursed_on),
      disbursedNetPaise: s(big(r.disbursed_net_paise)),
      principalPaise: s(principal),
      interestRateBps: Number(r.interest_rate_bps || 0),
      aprBps: r.apr_bps === null || r.apr_bps === undefined ? null : Number(r.apr_bps),
      tenureMonths: Number(r.tenure_months || 0),
      monthlyEmiPaise: s(big(r.monthly_emi_paise)),
      totalRepaymentPaise: s(big(r.total_repayment_paise)),
      originationFeePaise: s(big(r.origination_fee_paise)),
      emiDay: r.preferred_emi_day === null || r.preferred_emi_day === undefined ? null : Number(r.preferred_emi_day),
      maturityDate: last?.dueDate || null,
      schedule: {
        status: str(r.schedule_status),
        totalPrincipalPaise: s(big(r.total_principal_paise)),
        totalInterestPaise: s(big(r.total_interest_paise)),
        paidPrincipalPaise: s(big(r.paid_principal_paise)),
        paidInterestPaise: s(big(r.paid_interest_paise)),
        outstandingPrincipalPaise: s(big(r.outstanding_principal_paise)),
        outstandingInterestPaise: s(big(r.outstanding_interest_paise)),
        outstandingTotalPaise: s(big(r.outstanding_total_paise)),
        installments,
      },
      overdue: { oldestUnpaidDueDate: oldest, dpd, overduePaise: s(overduePaise) },
      nextDue: { dueDate: next?.dueDate || null, amountPaise: next ? next.outstandingTotalPaise : '0' },
      writeOff: writtenOff
        ? { writtenOffOn: indiaDate(r.written_off_on), principalPaise: s(big(r.written_off_principal_paise)), interestPaise: s(big(r.written_off_interest_paise)) }
        : null,
      lenders,
      agreement: { versionNumber: v ? Number(v.version_number) : null, contentHash: str(v?.content_hash), text: str(v?.rendered_agreement_text), terms: v?.agreement_terms ?? null },
      kfs: kf ? { version: str(kf.kfs_version), hash: str(kf.kfs_hash), acknowledgedAt: ts(kf.acknowledged_at) } : null,
      acceptances: (accBy.get(k) || []).map((x) => ({ participantId: str(x.participant_id), role: str(x.participant_role), acceptedAt: ts(x.accepted_at), termsHash: str(x.accepted_terms_hash) })),
    };
  });

  const closedLoans: RegisterClosedLoan[] = closedRows.map((r) => ({
    agreementId: String(r.id),
    agreementNumber: str(r.agreement_number),
    borrowerParticipantId: String(r.borrower_id),
    principalPaise: s(big(r.principal_amount_paise)),
    disbursedOn: indiaDate(r.disbursed_on),
    closedOn: indiaDate(r.noc_issued_at || r.closed_at || r.cooling_off_settled_at),
    closureType: r.cooling_off_settled_at ? 'COOLING_OFF_EXIT' : String(r.closure_type || r.schedule_status || 'CLOSED'),
    nocNumber: str(r.noc_number || r.cooling_off_noc_number),
  }));

  const moneyInTransit = {
    lenderPayinsHeld: payinsHeld.rows.map((x) => ({ payinId: String(x.id), agreementId: str(x.agreement_id), lenderParticipantId: String(x.lender_id), amountPaise: s(big(x.amount_paise)), receivedOn: indiaDate(x.received_on) })),
    collectionsNotDistributed: collections.rows.map((x) => ({ collectionId: String(x.id), agreementId: String(x.agreement_id), borrowerParticipantId: String(x.borrower_id), amountPaise: s(big(x.amount_paise)), receivedOn: indiaDate(x.received_on), status: String(x.status) })),
    lenderPayoutsPending: payoutsPending.rows.map((x) => ({ payoutId: String(x.id), agreementId: str(x.agreement_id), lenderParticipantId: String(x.lender_id), amountPaise: s(big(x.amount_paise)), status: String(x.status) })),
    coolingOffPayoutsPlanned: coolingPlanned.rows.map((x) => ({ payoutId: String(x.id), agreementId: String(x.agreement_id), lenderParticipantId: String(x.lender_id), amountPaise: s(big(x.amount_paise)) })),
  };
  // Payouts pending are paid out of collections not yet distributed, so they are not added again.
  const inTransit =
    moneyInTransit.lenderPayinsHeld.reduce((t, x) => t + big(x.amountPaise), 0n) +
    moneyInTransit.collectionsNotDistributed.reduce((t, x) => t + big(x.amountPaise), 0n) +
    moneyInTransit.coolingOffPayoutsPlanned.reduce((t, x) => t + big(x.amountPaise), 0n);

  // Everyone the successor may need to contact: borrowers and lenders of live loans, and anyone with money in transit.
  const people = new Set<string>();
  for (const l of loans) {
    people.add(l.borrowerParticipantId);
    for (const x of l.lenders) people.add(x.lenderParticipantId);
  }
  for (const x of moneyInTransit.lenderPayinsHeld) people.add(x.lenderParticipantId);
  for (const x of moneyInTransit.collectionsNotDistributed) people.add(x.borrowerParticipantId);
  for (const x of moneyInTransit.lenderPayoutsPending) people.add(x.lenderParticipantId);
  for (const x of moneyInTransit.coolingOffPayoutsPlanned) people.add(x.lenderParticipantId);
  const pids = [...people];
  const [prow, arow, brow] = pids.length
    ? await Promise.all([
        db.query(
          `SELECT p.id, p.participant_type, p.mobile_number, to_jsonb(p)->>'mobile_confirmed_at' AS mobile_confirmed_at, p.email, p.status, p.preferred_language,
                  ir.full_legal_name, ir.pan_masked, cp.first_name, cp.middle_name, cp.last_name,
                  lpf.nominee_name, lpf.nominee_relationship, lpf.nominee_contact
             FROM participants p
             LEFT JOIN LATERAL (SELECT full_legal_name, pan_masked FROM identity_records x WHERE x.participant_id = p.id ORDER BY x.id DESC LIMIT 1) ir ON TRUE
             LEFT JOIN LATERAL (SELECT first_name, middle_name, last_name FROM customer_profiles c WHERE c.participant_id = p.id ORDER BY c.id DESC LIMIT 1) cp ON TRUE
             LEFT JOIN lender_profiles lpf ON lpf.participant_id = p.id
            WHERE p.id::text = ANY($1::text[]) ORDER BY p.id;`, [pids]),
        db.query(
          `SELECT DISTINCT ON (participant_id) participant_id, address_type, line_1, line_2, landmark, city, state, pincode, country
             FROM customer_addresses WHERE participant_id::text = ANY($1::text[])
            ORDER BY participant_id, CASE address_type WHEN 'CORRESPONDENCE' THEN 0 WHEN 'CURRENT' THEN 1 WHEN 'PERMANENT' THEN 2 ELSE 3 END, id DESC;`, [pids]),
        db.query(
          `SELECT DISTINCT ON (participant_id) participant_id, account_number_masked, ifsc_code, registered_account_name, declared_holder_name, provider_name
             FROM bank_verification_requests WHERE participant_id::text = ANY($1::text[]) AND penny_drop_status = 'SUCCESS' AND is_active IS NOT FALSE
            ORDER BY participant_id, COALESCE(completed_at, created_at) DESC, id DESC;`, [pids]),
      ])
    : [{ rows: [] as any[] }, { rows: [] as any[] }, { rows: [] as any[] }];
  const addrBy = new Map<string, any>(arow.rows.map((r: any) => [String(r.participant_id), r]));
  const bankBy = new Map<string, any>(brow.rows.map((r: any) => [String(r.participant_id), r]));
  const participants: RegisterParticipant[] = prow.rows.map((p: any) => {
    const k = String(p.id);
    const a = addrBy.get(k);
    const b = bankBy.get(k);
    const profileName = [p.first_name, p.middle_name, p.last_name].filter((x) => x && String(x).trim()).join(' ').trim();
    return {
      participantId: k,
      type: String(p.participant_type),
      name: str(p.full_legal_name) || (profileName || null),
      mobile: str(p.mobile_number),
      mobileConfirmed: Boolean(p.mobile_number && p.mobile_confirmed_at),
      email: str(p.email),
      status: str(p.status),
      preferredLanguage: str(p.preferred_language),
      panMasked: str(p.pan_masked),
      address: a ? { type: String(a.address_type), line1: str(a.line_1), line2: str(a.line_2), landmark: str(a.landmark), city: str(a.city), state: str(a.state), pincode: str(a.pincode), country: str(a.country) } : null,
      bankAccount: b ? { accountMasked: str(b.account_number_masked), ifsc: str(b.ifsc_code), holderName: str(b.registered_account_name || b.declared_holder_name), verifiedBy: str(b.provider_name) } : null,
      nominee: p.nominee_name ? { name: String(p.nominee_name), relationship: str(p.nominee_relationship), contact: str(p.nominee_contact) } : null,
    };
  });
  for (const pid of pids) if (!participants.some((p) => p.participantId === pid)) issues.push(`participant ${pid} is referenced but has no participant record`);
  const missingMobileCount = participants.filter((p) => !p.mobile || !/^[6-9]\d{9}$/.test(p.mobile)).length;
  if (missingMobileCount > 0) {
    notes.push(`${missingMobileCount} participant(s) have a missing or invalid mobile number — contact details are not complete until verified.`);
  }
  const unconfirmed = participants.filter((p) => p.mobile && /^[6-9]\d{9}$/.test(p.mobile) && !p.mobileConfirmed).map((p) => p.participantId);
  if (unconfirmed.length > 0) {
    notes.push(`mobile not confirmed for ${unconfirmed.length} participant(s) (${unconfirmed.join(', ')}) — nobody has proved these numbers reach them, so their contact details are not complete.`);
  }

  const escrowAccounts = escrow.rows.map((e: any) => ({
    id: String(e.id), accountMasked: str(e.account_number_masked), bankName: str(e.bank_name), trusteeName: str(e.trustee_name),
    poolType: str(e.pool_type), reconciledBalancePaise: s(big(e.current_reconciled_balance_paise)), active: Boolean(e.is_active),
  }));

  return {
    header: {
      schema: REGISTER_SCHEMA,
      generatedAt: new Date().toISOString(),
      asOfDate: asOf,
      environment: opts.environment || (process.env.FINANCIAL_ENVIRONMENT || 'sandbox'),
      purpose: opts.purpose,
      exportId: opts.exportId ?? null,
      counts: { liveLoans: loans.length, closedLoans: closedLoans.length, participants: participants.length, installments: installmentsCount, lenderShares: shareCount },
      totals: {
        outstandingPrincipalPaise: s(outPrincipal),
        outstandingInterestPaise: s(outInterest),
        outstandingTotalPaise: s(outTotal),
        overduePaise: s(overdueTotal),
        awaitingPayoutToLendersPaise: s(awaitingTotal),
        moneyInTransitPaise: s(inTransit),
        escrowReconciledBalancePaise: s(escrowAccounts.reduce((t, e) => t + big(e.reconciledBalancePaise), 0n)),
      },
      reconciliation: { ok: issues.length === 0, issues, notes },
      limitations: REGISTER_LIMITATIONS,
    },
    participants,
    loans,
    closedLoans,
    moneyInTransit,
    escrowAccounts,
  };
}

/** Counts and totals only — safe to store, log and show to staff (no names, contacts or account numbers). */
export function summarizeRegister(reg: ServicingRegister) {
  return { schema: reg.header.schema, asOfDate: reg.header.asOfDate, counts: reg.header.counts, totals: reg.header.totals, reconciled: reg.header.reconciliation.ok, issues: reg.header.reconciliation.issues.length, notes: reg.header.reconciliation.notes.length, contactsNotConfirmed: reg.participants.filter((p) => !p.mobileConfirmed).length };
}

// ----------------------------------------------------------------------------------------------------------
// File format: MAGIC (8 bytes) | header length (4 bytes, big-endian) | header JSON (no personal data) |
// IV (12) | auth tag (16) | AES-256-GCM ciphertext of gzip(JSON register). The header is authenticated as AAD,
// so changing it — or any byte of the ciphertext — makes the file fail to open.
// ----------------------------------------------------------------------------------------------------------
export interface RegisterFileHeader {
  schema: string;
  exportId: string | null;
  asOfDate: string;
  generatedAt: string;
  plaintextSha256: string;
  cipher: 'AES-256-GCM';
  compression: 'gzip';
}

export function keyFingerprint(key: Buffer): string {
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);
}

export function encryptRegister(reg: ServicingRegister, key: Buffer = crypto.randomBytes(32)) {
  if (key.length !== 32) throw new Error('REGISTER_KEY_INVALID: the key must be 32 bytes');
  const json = Buffer.from(JSON.stringify(reg), 'utf8');
  const plaintextSha256 = crypto.createHash('sha256').update(json).digest('hex');
  const header: RegisterFileHeader = {
    schema: reg.header.schema, exportId: reg.header.exportId, asOfDate: reg.header.asOfDate, generatedAt: reg.header.generatedAt,
    plaintextSha256, cipher: 'AES-256-GCM', compression: 'gzip',
  };
  const headerBytes = Buffer.from(JSON.stringify(header), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(headerBytes.length, 0);
  const aad = Buffer.concat([REGISTER_FILE_MAGIC, len, headerBytes]);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const body = Buffer.concat([cipher.update(zlib.gzipSync(json)), cipher.final()]);
  const file = Buffer.concat([aad, iv, cipher.getAuthTag(), body]);
  return {
    file,
    key,
    keyHex: key.toString('hex'),
    keyFingerprint: keyFingerprint(key),
    plaintextSha256,
    ciphertextSha256: crypto.createHash('sha256').update(file).digest('hex'),
  };
}

/** Accepts the key with or without spaces or dashes (it is shown in groups). */
export function parseRegisterKey(text: string): Buffer {
  const hex = String(text || '').replace(/[\s-]/g, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('REGISTER_KEY_INVALID: the key is 64 hexadecimal characters');
  return Buffer.from(hex, 'hex');
}

export function readRegisterHeader(file: Buffer): RegisterFileHeader {
  if (file.length < 12 + 28 || !file.subarray(0, 8).equals(REGISTER_FILE_MAGIC)) throw new Error('REGISTER_FILE_INVALID: not a Bankscart servicing register file');
  const n = file.readUInt32BE(8);
  if (n <= 0 || n > 64 * 1024 || 12 + n + 28 > file.length) throw new Error('REGISTER_FILE_INVALID: damaged header');
  return JSON.parse(file.subarray(12, 12 + n).toString('utf8'));
}

/** Decrypts and checks a register file: authentication tag, plaintext hash and schema. */
export function openRegister(file: Buffer, key: Buffer): { header: RegisterFileHeader; register: ServicingRegister } {
  const header = readRegisterHeader(file);
  const n = file.readUInt32BE(8);
  const aad = file.subarray(0, 12 + n);
  const iv = file.subarray(12 + n, 24 + n);
  const tag = file.subarray(24 + n, 40 + n);
  const body = file.subarray(40 + n);
  let json: Buffer;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(aad);
    d.setAuthTag(tag);
    json = zlib.gunzipSync(Buffer.concat([d.update(body), d.final()]));
  } catch {
    throw new Error('REGISTER_OPEN_FAILED: wrong key, or the file was changed');
  }
  if (crypto.createHash('sha256').update(json).digest('hex') !== header.plaintextSha256) throw new Error('REGISTER_OPEN_FAILED: content hash mismatch');
  const register = JSON.parse(json.toString('utf8')) as ServicingRegister;
  if (register.header?.schema !== REGISTER_SCHEMA) throw new Error(`REGISTER_OPEN_FAILED: unknown schema ${register.header?.schema}`);
  return { header, register };
}

/** Re-checks a register's own arithmetic (used by the offline tool after opening a file). */
export function recheckRegister(reg: ServicingRegister): string[] {
  const problems: string[] = [];
  const sum = (xs: string[]) => xs.reduce((t, x) => t + big(x), 0n);
  const outP = sum(reg.loans.flatMap((l) => l.schedule.installments.map((i) => i.outstandingPrincipalPaise)));
  if (s(outP) !== reg.header.totals.outstandingPrincipalPaise) problems.push(`outstanding principal: instalments add up to ${outP}, header says ${reg.header.totals.outstandingPrincipalPaise}`);
  if (reg.loans.length !== reg.header.counts.liveLoans) problems.push('live loan count differs from the header');
  if (reg.closedLoans.length !== reg.header.counts.closedLoans) problems.push('closed loan count differs from the header');
  if (reg.participants.length !== reg.header.counts.participants) problems.push('participant count differs from the header');
  const known = new Set(reg.participants.map((p) => p.participantId));
  for (const l of reg.loans) {
    if (!known.has(l.borrowerParticipantId)) problems.push(`${l.agreementNumber || l.agreementId}: borrower contact missing`);
    for (const x of l.lenders) if (!known.has(x.lenderParticipantId)) problems.push(`${l.agreementNumber || l.agreementId}: lender ${x.lenderParticipantId} contact missing`);
    if (sum(l.lenders.map((x) => x.principalLentPaise)) !== big(l.principalPaise)) problems.push(`${l.agreementNumber || l.agreementId}: lender shares do not add up to the principal`);
  }
  return problems;
}

// ----------------------------------------------------------------------------------------------------------
// CSV views for people who will work from a spreadsheet (written by the offline tool).
// ----------------------------------------------------------------------------------------------------------
const cell = (v: unknown) => {
  const t = v === null || v === undefined ? '' : String(v);
  // Quote everything; neutralise spreadsheet formulas (CSV injection).
  const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return `"${safe.replace(/"/g, '""')}"`;
};
const csv = (head: string[], rows: unknown[][]) => [head.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n') + '\r\n';
const rupees = (p: string) => {
  const n = big(p);
  const neg = n < 0n;
  const a = neg ? -n : n;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
};

export function registerToCsv(reg: ServicingRegister): Record<string, string> {
  return {
    'loans.csv': csv(
      ['agreement_id', 'agreement_number', 'servicing_status', 'borrower_participant_id', 'disbursed_on', 'principal_rupees', 'interest_rate_percent', 'apr_percent', 'tenure_months', 'monthly_emi_rupees', 'emi_day', 'maturity_date', 'outstanding_principal_rupees', 'outstanding_total_rupees', 'overdue_rupees', 'dpd', 'next_due_date', 'next_due_rupees', 'agreement_version', 'agreement_hash'],
      reg.loans.map((l) => [l.agreementId, l.agreementNumber, l.servicingStatus, l.borrowerParticipantId, l.disbursedOn, rupees(l.principalPaise), (l.interestRateBps / 100).toFixed(2), l.aprBps === null ? '' : (l.aprBps / 100).toFixed(2), l.tenureMonths, rupees(l.monthlyEmiPaise), l.emiDay, l.maturityDate, rupees(l.schedule.installments.reduce((t, i) => t + big(i.outstandingPrincipalPaise), 0n).toString()), rupees(l.schedule.installments.reduce((t, i) => t + big(i.outstandingTotalPaise), 0n).toString()), rupees(l.overdue.overduePaise), l.overdue.dpd, l.nextDue.dueDate, rupees(l.nextDue.amountPaise), l.agreement.versionNumber, l.agreement.contentHash])
    ),
    'installments.csv': csv(
      ['agreement_id', 'agreement_number', 'installment', 'due_date', 'principal_rupees', 'interest_rupees', 'total_rupees', 'paid_rupees', 'outstanding_rupees', 'status', 'dpd', 'last_payment_date'],
      reg.loans.flatMap((l) => l.schedule.installments.map((i) => [l.agreementId, l.agreementNumber, i.number, i.dueDate, rupees(i.principalPaise), rupees(i.interestPaise), rupees(i.totalPaise), rupees(i.paidTotalPaise), rupees(i.outstandingTotalPaise), i.status, i.dpd, i.lastPaymentDate]))
    ),
    'lender_shares.csv': csv(
      ['agreement_id', 'agreement_number', 'lender_participant_id', 'share_percent', 'principal_lent_rupees', 'emi_share_rupees', 'principal_received_rupees', 'interest_received_rupees', 'paid_to_lender_rupees', 'awaiting_payout_rupees', 'outstanding_principal_rupees', 'written_off_principal_rupees', 'recovered_after_write_off_rupees'],
      reg.loans.flatMap((l) => l.lenders.map((x) => [l.agreementId, l.agreementNumber, x.lenderParticipantId, (x.shareBps / 100).toFixed(2), rupees(x.principalLentPaise), rupees(x.monthlyEmiSharePaise), rupees(x.principalReceivedPaise), rupees(x.interestReceivedPaise), rupees(x.paidToLenderPaise), rupees(x.awaitingPayoutPaise), rupees(x.outstandingPrincipalPaise), rupees(x.writtenOffPrincipalPaise), rupees(x.recoveredAfterWriteOffPaise)]))
    ),
    'participants.csv': csv(
      ['participant_id', 'type', 'name', 'mobile', 'email', 'pan_masked', 'address', 'city', 'state', 'pincode', 'bank_account_masked', 'ifsc', 'account_holder', 'nominee_name', 'nominee_relationship', 'nominee_contact', 'preferred_language', 'mobile_confirmed'],
      reg.participants.map((p) => [p.participantId, p.type, p.name, p.mobile, p.email, p.panMasked, [p.address?.line1, p.address?.line2, p.address?.landmark].filter(Boolean).join(', '), p.address?.city, p.address?.state, p.address?.pincode, p.bankAccount?.accountMasked, p.bankAccount?.ifsc, p.bankAccount?.holderName, p.nominee?.name, p.nominee?.relationship, p.nominee?.contact, p.preferredLanguage, p.mobileConfirmed ? 'yes' : 'no'])
    ),
    'money_in_transit.csv': csv(
      ['kind', 'reference', 'agreement_id', 'participant_id', 'amount_rupees', 'date', 'status'],
      [
        ...reg.moneyInTransit.lenderPayinsHeld.map((x) => ['LENDER_PAYIN_HELD', x.payinId, x.agreementId, x.lenderParticipantId, rupees(x.amountPaise), x.receivedOn, 'RECEIVED']),
        ...reg.moneyInTransit.collectionsNotDistributed.map((x) => ['COLLECTION_NOT_DISTRIBUTED', x.collectionId, x.agreementId, x.borrowerParticipantId, rupees(x.amountPaise), x.receivedOn, x.status]),
        ...reg.moneyInTransit.lenderPayoutsPending.map((x) => ['LENDER_PAYOUT_PENDING', x.payoutId, x.agreementId, x.lenderParticipantId, rupees(x.amountPaise), '', x.status]),
        ...reg.moneyInTransit.coolingOffPayoutsPlanned.map((x) => ['COOLING_OFF_PAYOUT_PLANNED', x.payoutId, x.agreementId, x.lenderParticipantId, rupees(x.amountPaise), '', 'PLANNED']),
      ]
    ),
    'closed_loans.csv': csv(
      ['agreement_id', 'agreement_number', 'borrower_participant_id', 'principal_rupees', 'disbursed_on', 'closed_on', 'closure_type', 'noc_number'],
      reg.closedLoans.map((c) => [c.agreementId, c.agreementNumber, c.borrowerParticipantId, rupees(c.principalPaise), c.disbursedOn, c.closedOn, c.closureType, c.nocNumber])
    ),
    'escrow_accounts.csv': csv(
      ['id', 'account_masked', 'bank', 'trustee', 'pool_type', 'reconciled_balance_rupees', 'active'],
      reg.escrowAccounts.map((e) => [e.id, e.accountMasked, e.bankName, e.trusteeName, e.poolType, rupees(e.reconciledBalancePaise), e.active ? 'yes' : 'no'])
    ),
  };
}
