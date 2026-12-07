// =============================================================================
// Trial balance + escrow ledger controls (Phase 65G). Read-only.
// Controls (computed over the escrow postings of Phase 65G only, so older test/legacy journals
// cannot mask a break):
//   GL_BALANCED            total debits = total credits across the whole ledger
//   LENDER_PAYABLE_MATCHES  GL 2001 (escrow postings) = pay-ins currently RECEIVED (money held for lenders)
//   ESCROW_1_MATCHES        GL 1001 (escrow postings) = GL 2001 + GL 2003 (escrow holds exactly what is owed)
//   NO_MISSING_POSTINGS     every received / refunded pay-in and every settled disbursement has its entry
// =============================================================================

import { PostgresConnectionManager } from '@/db/client';
import { LedgerService } from '@/lib/financial/ledger';

export const ESCROW_EVENT_TYPES = ['LENDER_PAYIN_RECEIVED', 'LENDER_PAYIN_REFUNDED', 'LOAN_DISBURSEMENT_SETTLED'];

export async function escrowLedgerReport() {
  const db = await PostgresConnectionManager.getClient();
  const tb = await LedgerService.generateTrialBalance(db);

  const bal = (await db.query<any>(
    `SELECT l.account_code,
            COALESCE(SUM(CASE WHEN l.direction = 'DEBIT' THEN l.amount_paise ELSE 0 END), 0) AS dr,
            COALESCE(SUM(CASE WHEN l.direction = 'CREDIT' THEN l.amount_paise ELSE 0 END), 0) AS cr
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
      WHERE e.source_event_type = ANY($1::text[])
      GROUP BY l.account_code;`, [ESCROW_EVENT_TYPES])).rows;
  const get = (code: string) => {
    const r = bal.find((x: any) => x.account_code === code);
    return { dr: BigInt(r?.dr ?? 0), cr: BigInt(r?.cr ?? 0) };
  };
  const escrow1 = get('1001').dr - get('1001').cr;       // asset: debit balance
  const lenderPayable = get('2001').cr - get('2001').dr;  // liability: credit balance
  const feeWithheld = get('2003').cr - get('2003').dr;

  const held = BigInt((await db.query<any>(`SELECT COALESCE(SUM(amount_paise), 0) AS s FROM p2p_lender_payins WHERE status = 'RECEIVED';`)).rows[0].s);
  const missing = (await db.query<any>(
    `SELECT
       (SELECT COUNT(*)::int FROM p2p_lender_payins p WHERE p.status IN ('RECEIVED', 'ALLOCATED', 'REFUNDED')
          AND NOT EXISTS (SELECT 1 FROM journal_entries e WHERE e.idempotency_key = 'payin-rcv-' || p.payin_uuid::text)) AS receipts,
       (SELECT COUNT(*)::int FROM p2p_lender_payins p WHERE p.status = 'REFUNDED'
          AND NOT EXISTS (SELECT 1 FROM journal_entries e WHERE e.idempotency_key = 'payin-ref-' || p.payin_uuid::text)) AS refunds,
       (SELECT COUNT(*)::int FROM p2p_disbursements d WHERE d.status = 'SETTLED'
          AND NOT EXISTS (SELECT 1 FROM journal_entries e WHERE e.idempotency_key = 'disb-settle-' || d.disbursement_uuid::text)) AS disbursements;`
  )).rows[0];

  const controls = [
    { code: 'GL_BALANCED', passed: tb.isBalanced, detail: { debits: tb.totalDebitsPaise.toString(), credits: tb.totalCreditsPaise.toString() } },
    { code: 'LENDER_PAYABLE_MATCHES_FUNDS_HELD', passed: lenderPayable === held, detail: { gl2001: lenderPayable.toString(), payinsHeld: held.toString() } },
    { code: 'ESCROW_1_MATCHES_OBLIGATIONS', passed: escrow1 === lenderPayable + feeWithheld,
      detail: { gl1001: escrow1.toString(), gl2001: lenderPayable.toString(), gl2003: feeWithheld.toString() } },
    { code: 'NO_MISSING_POSTINGS', passed: missing.receipts === 0 && missing.refunds === 0 && missing.disbursements === 0, detail: missing },
  ];
  return {
    trialBalance: {
      isBalanced: tb.isBalanced,
      totalDebitsPaise: tb.totalDebitsPaise.toString(),
      totalCreditsPaise: tb.totalCreditsPaise.toString(),
      rows: tb.rows.map((r) => ({ ...r, totalDebitsPaise: r.totalDebitsPaise.toString(), totalCreditsPaise: r.totalCreditsPaise.toString(), netBalancePaise: r.netBalancePaise.toString() })),
    },
    escrowPositions: { escrow1Paise: escrow1.toString(), lenderPayablePaise: lenderPayable.toString(), feeWithheldPaise: feeWithheld.toString() },
    controls,
    allControlsPassed: controls.every((c) => c.passed),
  };
}
