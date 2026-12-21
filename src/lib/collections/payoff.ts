// =============================================================================
// Early payoff (foreclosure) quote for a P2P loan (Phase 65 workstream C).
// What is computed (all from the repayment schedule, no new interest math):
//   dueNowPaise          — outstanding on instalments due on or before today (IST)
//   futurePrincipalPaise — outstanding principal of every instalment due after today
//   currentPeriodScheduledInterestPaise — interest the schedule assigns to the next (not yet due)
//                          instalment, shown for information
//   prepaymentChargePaise — 0: the loan agreement defines no prepayment / foreclosure charge
// Why the payoff is NOT payable yet (blockers, both outside software):
//   1. No approved prepayment policy defines how interest for the current, part-elapsed period is
//      charged (daily accrual vs full period) — the agreement is silent.
//   2. Closing the loan requires extinguishing the interest of future instalments; the servicing
//      engine's interest waiver is disabled (POLICY_NOT_APPROVED) pending a Board-approved policy.
// The quote is bound by a SHA-256 hash over its terms and the IST quote date, and expires at the end
// of that IST day; a pay request must present the current hash.
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '@/db/client';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { indiaDate } from '@/lib/time/india-date';

const d10 = (v: unknown) => (v instanceof Date ? (indiaDate(v) ?? '') : String(v ?? '').slice(0, 10));

export const PAYOFF_BLOCKERS = [
  { code: 'PREPAYMENT_POLICY_NOT_APPROVED', detail: 'No approved prepayment policy defines how interest for the current, part-elapsed period is charged (daily accrual or full period); the loan agreement is silent.' },
  { code: 'INTEREST_WAIVER_POLICY_NOT_APPROVED', detail: 'Closing the loan early requires extinguishing future instalments\' interest; the servicing engine\'s waiver is disabled until a Board-approved waiver policy exists.' },
];

export async function buildPayoffQuote(p: { agreementId: string; borrowerParticipantId: string }) {
  if (!/^\d+$/.test(String(p.agreementId || ''))) throw new Error('INVALID_PAYLOAD: agreementId is required.');
  const db = await PostgresConnectionManager.getClient();
  const ag = (await db.query(`SELECT id, borrower_id, status, agreement_number FROM p2p_loan_agreements WHERE id = $1;`, [p.agreementId])).rows[0];
  // Another borrower's loan is reported as not found (no enumeration).
  if (!ag || String(ag.borrower_id) !== String(p.borrowerParticipantId)) throw new Error(`AGREEMENT_NOT_FOUND: ${p.agreementId}`);
  if (ag.status !== 'DISBURSED') throw new Error('LOAN_NOT_ACTIVE: an early payoff quote is available only for a disbursed loan.');
  const today = istBusinessDate();
  const inst = (await db.query(
    `SELECT i.id, i.installment_number, i.due_date, i.status, i.outstanding_principal_paise, i.outstanding_interest_paise, i.outstanding_total_paise
       FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
      WHERE s.agreement_id = $1 AND i.status NOT IN ('PAID', 'WAIVED', 'CANCELLED') ORDER BY i.installment_number;`, [p.agreementId])).rows;
  let dueNow = 0n, futurePrincipal = 0n, currentInterest = 0n;
  let nextSeen = false;
  for (const r of inst) {
    if (d10(r.due_date) <= today) { dueNow += BigInt(r.outstanding_total_paise); continue; }
    futurePrincipal += BigInt(r.outstanding_principal_paise);
    if (!nextSeen) { currentInterest = BigInt(r.outstanding_interest_paise); nextSeen = true; }
  }
  const terms = {
    agreementId: String(ag.id),
    quoteDate: today,
    dueNowPaise: dueNow.toString(),
    futurePrincipalPaise: futurePrincipal.toString(),
    currentPeriodScheduledInterestPaise: currentInterest.toString(),
    prepaymentChargePaise: '0',
    installments: inst.map((r: any) => [String(r.id), String(r.outstanding_total_paise)]),
  };
  const quoteHash = crypto.createHash('sha256').update(JSON.stringify(terms)).digest('hex');
  return {
    agreementId: terms.agreementId,
    agreementNumber: ag.agreement_number,
    quoteDate: today,
    validUntil: `${today}T23:59:59+05:30`,
    quoteHash,
    components: {
      dueNowPaise: terms.dueNowPaise,
      futurePrincipalPaise: terms.futurePrincipalPaise,
      currentPeriodScheduledInterestPaise: terms.currentPeriodScheduledInterestPaise,
      prepaymentChargePaise: '0',
      prepaymentChargeNote: 'The loan agreement defines no prepayment or foreclosure charge, so none is applied.',
    },
    indicativeTotalExcludingCurrentPeriodInterestPaise: (dueNow + futurePrincipal).toString(),
    indicativeTotalIncludingFullCurrentPeriodInterestPaise: (dueNow + futurePrincipal + currentInterest).toString(),
    unpaidInstallments: inst.length,
    payable: false,
    blockers: PAYOFF_BLOCKERS,
  };
}
