// =============================================================================
// General-ledger postings for escrow money movements (Phase 65G).
// Each posting is written in the SAME database transaction as the business event it records, is
// idempotent per source record, and is balanced (checked again by the database at commit).
//
//   Lender pay-in received      Dr 1001 Escrow 1 (Lenders' pool)        Cr 2001 Lender payable (lender)
//   Disbursement settled        Dr 2001 Lender payable (each lender)    Cr 1001 Escrow 1  (net to borrower)
//                                                                       Cr 2003 Borrower fee withheld (fee)
//   Pay-in refunded (T+1)       Dr 2001 Lender payable (lender)         Cr 1001 Escrow 1
//
// Simulated EMI events recorded by operations are deliberately NOT posted (Phase 26 decision);
// repayment postings arrive with the borrower-repayment flow into Escrow 2.
// =============================================================================

import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { LedgerService } from '@/lib/financial/ledger';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { istBusinessDate } from '@/lib/servicing/date-utils';

export const ACCT = {
  ESCROW_1_LENDERS: '1001',
  ESCROW_2_BORROWERS: '1002',
  LENDER_PAYABLE_UNALLOCATED: '2001',
  BORROWER_FEE_WITHHELD: '2003',
} as const;

const env = (): 'SANDBOX' | 'PRODUCTION' => (FinancialExecutionGate.getEnvironment() === 'production' ? 'PRODUCTION' : 'SANDBOX');
const tag = (e: 'SANDBOX' | 'PRODUCTION') => (e === 'SANDBOX' ? ' [SANDBOX — simulated]' : '');
const big = (v: unknown) => BigInt(String(v));

export async function postPayinReceived(c: DatabaseClient, payin: any, actorUserId?: number) {
  const e = env();
  return LedgerService.postJournalEntry({
    transactionUuid: crypto.randomUUID(),
    idempotencyKey: `payin-rcv-${payin.payin_uuid}`,
    sourceEventType: 'LENDER_PAYIN_RECEIVED',
    sourceEventRef: String(payin.id),
    description: `Lender pay-in received into Lenders' Escrow (agreement ${payin.agreement_id})${tag(e)}`,
    entryDate: istBusinessDate(),
    environment: e,
    postedByUserId: actorUserId ? BigInt(actorUserId) : undefined,
    lines: [
      { accountCode: ACCT.ESCROW_1_LENDERS, direction: 'DEBIT', amountPaise: big(payin.amount_paise), participantId: big(payin.lender_id) },
      { accountCode: ACCT.LENDER_PAYABLE_UNALLOCATED, direction: 'CREDIT', amountPaise: big(payin.amount_paise), participantId: big(payin.lender_id) },
    ],
  }, c, { inTransaction: true });
}

export async function postPayinRefunded(c: DatabaseClient, payin: any) {
  const e = env();
  return LedgerService.postJournalEntry({
    transactionUuid: crypto.randomUUID(),
    idempotencyKey: `payin-ref-${payin.payin_uuid}`,
    sourceEventType: 'LENDER_PAYIN_REFUNDED',
    sourceEventRef: String(payin.id),
    description: `Undisbursed lender funds returned under T+1 (agreement ${payin.agreement_id})${tag(e)}`,
    entryDate: istBusinessDate(),
    environment: e,
    lines: [
      { accountCode: ACCT.LENDER_PAYABLE_UNALLOCATED, direction: 'DEBIT', amountPaise: big(payin.amount_paise), participantId: big(payin.lender_id) },
      { accountCode: ACCT.ESCROW_1_LENDERS, direction: 'CREDIT', amountPaise: big(payin.amount_paise), participantId: big(payin.lender_id) },
    ],
  }, c, { inTransaction: true });
}

export async function postDisbursementSettled(c: DatabaseClient, d: any, debits: Array<{ lender_id: any; amount_paise: any }>, actorUserId: number) {
  const e = env();
  const principal = big(d.principal_paise);
  const fee = big(d.fee_paise);
  const net = big(d.net_amount_paise);
  const debitTotal = debits.reduce((a, r) => a + big(r.amount_paise), 0n);
  if (debitTotal !== principal || net + fee !== principal) {
    throw new Error(`LEDGER_POSTING_MISMATCH: lender debits ${debitTotal}, net ${net} + fee ${fee} must equal principal ${principal}.`);
  }
  const lines: any[] = debits.map((r) => ({ accountCode: ACCT.LENDER_PAYABLE_UNALLOCATED, direction: 'DEBIT', amountPaise: big(r.amount_paise), participantId: big(r.lender_id) }));
  lines.push({ accountCode: ACCT.ESCROW_1_LENDERS, direction: 'CREDIT', amountPaise: net, participantId: big(d.borrower_id) });
  if (fee > 0n) lines.push({ accountCode: ACCT.BORROWER_FEE_WITHHELD, direction: 'CREDIT', amountPaise: fee, participantId: big(d.borrower_id) });
  return LedgerService.postJournalEntry({
    transactionUuid: crypto.randomUUID(),
    idempotencyKey: `disb-settle-${d.disbursement_uuid}`,
    sourceEventType: 'LOAN_DISBURSEMENT_SETTLED',
    sourceEventRef: String(d.id),
    description: `Loan disbursed to borrower (agreement ${d.agreement_id}; fee withheld ${fee} paise)${tag(e)}`,
    entryDate: istBusinessDate(),
    environment: e,
    postedByUserId: BigInt(actorUserId),
    lines,
  }, c, { inTransaction: true });
}

// ---- Phase 65J: borrower repayments into Escrow 2 and payouts to lenders --------------------------
//   Repayment received   Dr 1002 Escrow 2 (borrower)               Cr 2010 Lender payable, collections (each lender's share)
//   Lender paid          Dr 2010 Lender payable, collections (lender) Cr 1002 Escrow 2
export async function postCollectionReceived(c: DatabaseClient, coll: any, shares: Array<{ lender_id: any; total_attributed_paise: any }>) {
  const e = env();
  const total = shares.reduce((a, r) => a + big(r.total_attributed_paise), 0n);
  if (total !== big(coll.amount_paise)) throw new Error(`LEDGER_POSTING_MISMATCH: lender shares ${total} must equal the repayment ${coll.amount_paise}.`);
  return LedgerService.postJournalEntry({
    transactionUuid: crypto.randomUUID(),
    idempotencyKey: `coll-rcv-${coll.collection_uuid}`,
    sourceEventType: 'BORROWER_REPAYMENT_RECEIVED',
    sourceEventRef: String(coll.id),
    description: `Borrower repayment received into Borrowers' Escrow (agreement ${coll.agreement_id})${tag(e)}`,
    entryDate: istBusinessDate(),
    environment: e,
    lines: [
      { accountCode: ACCT.ESCROW_2_BORROWERS, direction: 'DEBIT', amountPaise: big(coll.amount_paise), participantId: big(coll.borrower_id) },
      ...shares.map((r) => ({ accountCode: '2010', direction: 'CREDIT' as const, amountPaise: big(r.total_attributed_paise), participantId: big(r.lender_id) })),
    ],
  }, c, { inTransaction: true });
}

export async function postLenderRepaymentPaid(c: DatabaseClient, payout: any, attributionUuid: string) {
  const e = env();
  return LedgerService.postJournalEntry({
    transactionUuid: crypto.randomUUID(),
    idempotencyKey: `coll-pay-${attributionUuid}`,
    sourceEventType: 'LENDER_REPAYMENT_PAID',
    sourceEventRef: String(payout.id),
    description: `Repayment share paid to lender from Borrowers' Escrow (collection ${payout.collection_id})${tag(e)}`,
    entryDate: istBusinessDate(),
    environment: e,
    lines: [
      { accountCode: '2010', direction: 'DEBIT', amountPaise: big(payout.amount_paise), participantId: big(payout.lender_id) },
      { accountCode: ACCT.ESCROW_2_BORROWERS, direction: 'CREDIT', amountPaise: big(payout.amount_paise), participantId: big(payout.lender_id) },
    ],
  }, c, { inTransaction: true });
}
