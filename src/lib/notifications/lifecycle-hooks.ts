// =============================================================================
// Phase 73: post-commit hooks that turn loan-journey state changes into notifications.
// Each hook reads the committed state by id and calls `notify`. Every hook is safe to call more
// than once (notifications are de-duplicated per recipient + event + entity) and never throws.
// Services call these only after their own transaction has committed.
// =============================================================================

import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { notify } from '@/lib/notifications/lifecycle';
import { alertLendersForListing } from '@/lib/lender/saved-searches';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { indiaDate } from '@/lib/time/india-date';

async function db(client?: DatabaseClient) {
  return client || (await PostgresConnectionManager.getClient());
}

async function guard(hook: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e: any) {
    StructuredLogger.warn('Lifecycle notification hook failed', { hook, reason: String(e?.message || e).slice(0, 120) });
  }
}

const listingRef = (id: unknown) => `listing #${id}`;

/** Latest lender participations on an agreement: one row per lender. */
async function agreementLenders(c: DatabaseClient, agreementId: string) {
  return (await c.query<any>(
    `SELECT DISTINCT ON (lender_id) lender_id, committed_amount_paise
       FROM p2p_loan_agreement_lender_participations
      WHERE agreement_id = $1
      ORDER BY lender_id, agreement_version_id DESC;`,
    [agreementId]
  )).rows;
}

async function agreementRow(c: DatabaseClient, agreementId: string) {
  return (await c.query<any>(
    `SELECT id, agreement_number, borrower_id, principal_amount_paise, status, expires_at FROM p2p_loan_agreements WHERE id = $1;`,
    [agreementId]
  )).rows[0];
}

async function listingBorrower(c: DatabaseClient, listing: any): Promise<string | null> {
  if (listing.borrower_id) return String(listing.borrower_id);
  if (listing.auth_user_id) {
    const r = (await c.query<any>(`SELECT participant_id FROM auth_users WHERE id = $1;`, [listing.auth_user_id])).rows[0];
    if (r?.participant_id) return String(r.participant_id);
  }
  return null;
}

export const LifecycleHooks = {
  /** Listing approved and visible to lenders → borrower. */
  async listingPublished(listingId: string | number | bigint, client?: DatabaseClient) {
    await guard('listingPublished', async () => {
      const c = await db(client);
      const l = (await c.query<any>(`SELECT id, borrower_id, auth_user_id, target_principal_paise, status FROM marketplace_listings WHERE id = $1;`, [String(listingId)])).rows[0];
      if (!l || !['ACTIVE', 'PUBLISHED', 'FUNDING_IN_PROGRESS'].includes(String(l.status))) return;
      await notify('LISTING_PUBLISHED', [await listingBorrower(c, l)], { entityKey: `listing:${l.id}`, reference: listingRef(l.id), amountPaise: l.target_principal_paise }, c);
      // Phase 84: lenders whose saved search matches get an alert (information only; they still choose).
      await alertLendersForListing(c, l.id);
    });
  },

  /** Phase 74: listing expired unfunded → borrower; each lapsed commitment → its lender. */
  async listingExpired(listingId: string | number | bigint, lapsedCommitmentIds: Array<string | number | bigint>, client?: DatabaseClient) {
    await guard('listingExpired', async () => {
      const c = await db(client);
      const l = (await c.query<any>(`SELECT id, borrower_id, auth_user_id, target_principal_paise, status FROM marketplace_listings WHERE id = $1;`, [String(listingId)])).rows[0];
      if (!l || l.status !== 'EXPIRED') return;
      await notify('LISTING_EXPIRED', [await listingBorrower(c, l)], { entityKey: `listing:${l.id}`, reference: listingRef(l.id), amountPaise: l.target_principal_paise }, c);
      if (lapsedCommitmentIds.length === 0) return;
      const rows = (await c.query<any>(
        `SELECT id, lender_id, commitment_amount_paise FROM lender_commitments WHERE id = ANY($1::bigint[]) AND status = 'EXPIRED';`,
        [lapsedCommitmentIds.map(String)]
      )).rows;
      for (const r of rows) {
        await notify('COMMITMENT_LAPSED', [r.lender_id], { entityKey: `commitment:${r.id}`, reference: listingRef(l.id), amountPaise: r.commitment_amount_paise }, c);
      }
    });
  },

  /** Lender confirmed a commitment → lender; and when the listing became fully funded → borrower and every committed lender. */
  async commitmentConfirmed(commitmentId: string | number | bigint, client?: DatabaseClient) {
    await guard('commitmentConfirmed', async () => {
      const c = await db(client);
      const cm = (await c.query<any>(`SELECT id, lender_id, marketplace_listing_id, commitment_amount_paise, status FROM lender_commitments WHERE id = $1;`, [String(commitmentId)])).rows[0];
      if (!cm || cm.status !== 'COMMITTED') return;
      await notify('COMMITMENT_RECORDED', [cm.lender_id], { entityKey: `commitment:${cm.id}`, reference: listingRef(cm.marketplace_listing_id), amountPaise: cm.commitment_amount_paise }, c);
      const l = (await c.query<any>(`SELECT id, borrower_id, auth_user_id, target_principal_paise, status FROM marketplace_listings WHERE id = $1;`, [cm.marketplace_listing_id])).rows[0];
      if (!l || l.status !== 'FULLY_FUNDED') return;
      const data = { entityKey: `listing:${l.id}`, reference: listingRef(l.id), amountPaise: l.target_principal_paise };
      await notify('BORROWER_FULLY_FUNDED', [await listingBorrower(c, l)], data, c);
      const lenders = (await c.query<any>(`SELECT DISTINCT lender_id FROM lender_commitments WHERE marketplace_listing_id = $1 AND status = 'COMMITTED';`, [l.id])).rows;
      await notify('LENDER_FULLY_FUNDED', lenders.map((r: any) => r.lender_id), data, c);
    });
  },

  /** Agreement published for acceptance → borrower and every lender on it. */
  async agreementPublished(agreementId: string | number | bigint, client?: DatabaseClient) {
    await guard('agreementPublished', async () => {
      const c = await db(client);
      const a = await agreementRow(c, String(agreementId));
      if (!a || !['AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE'].includes(String(a.status))) return;
      const version = (await c.query<any>(`SELECT current_version_number AS v FROM p2p_loan_agreements WHERE id = $1;`, [a.id])).rows[0]?.v ?? '';
      const base = { entityKey: `agreement:${a.id}:v${version}`, reference: a.agreement_number, dueDate: a.expires_at ? indiaDate(a.expires_at) : null };
      await notify('BORROWER_AGREEMENT_READY', [a.borrower_id], { ...base, amountPaise: a.principal_amount_paise }, c);
      for (const l of await agreementLenders(c, String(a.id))) {
        await notify('LENDER_AGREEMENT_READY', [l.lender_id], { ...base, amountPaise: l.committed_amount_paise }, c);
      }
    });
  },

  /** Funding call opened → each lender asked to pay in. */
  async fundingCallOpened(fundingCallId: string | number | bigint, client?: DatabaseClient) {
    await guard('fundingCallOpened', async () => {
      const c = await db(client);
      const fc = (await c.query<any>(`SELECT f.id, f.pay_by_date, a.agreement_number FROM p2p_funding_calls f JOIN p2p_loan_agreements a ON a.id = f.agreement_id WHERE f.id = $1;`, [String(fundingCallId)])).rows[0];
      if (!fc) return;
      const payins = (await c.query<any>(`SELECT id, lender_id, amount_paise FROM p2p_lender_payins WHERE funding_call_id = $1 AND status = 'AWAITING_FUNDS';`, [fc.id])).rows;
      for (const p of payins) {
        await notify('PAYIN_REQUESTED', [p.lender_id], { entityKey: `payin:${p.id}`, reference: fc.agreement_number, amountPaise: p.amount_paise, dueDate: indiaDate(fc.pay_by_date) }, c);
      }
    });
  },

  /** Disbursement settled → borrower (net amount) and each lender (their share). */
  async disbursementSettled(disbursementId: string | number | bigint, client?: DatabaseClient) {
    await guard('disbursementSettled', async () => {
      const c = await db(client);
      const d = (await c.query<any>(`SELECT d.id, d.agreement_id, d.borrower_id, d.net_amount_paise, d.status, a.agreement_number FROM p2p_disbursements d JOIN p2p_loan_agreements a ON a.id = d.agreement_id WHERE d.id = $1;`, [String(disbursementId)])).rows[0];
      if (!d || d.status !== 'SETTLED') return;
      await notify('BORROWER_LOAN_DISBURSED', [d.borrower_id], { entityKey: `disbursement:${d.id}`, reference: d.agreement_number, amountPaise: d.net_amount_paise }, c);
      for (const l of await agreementLenders(c, String(d.agreement_id))) {
        await notify('LENDER_LOAN_DISBURSED', [l.lender_id], { entityKey: `disbursement:${d.id}`, reference: d.agreement_number, amountPaise: l.committed_amount_paise }, c);
      }
    });
  },

  /** Borrower payment received → borrower receipt. */
  async collectionReceived(collectionId: string | number | bigint, client?: DatabaseClient) {
    await guard('collectionReceived', async () => {
      const c = await db(client);
      const r = (await c.query<any>(`SELECT b.id, b.borrower_id, b.amount_paise, a.agreement_number FROM p2p_borrower_collections b JOIN p2p_loan_agreements a ON a.id = b.agreement_id WHERE b.id = $1;`, [String(collectionId)])).rows[0];
      if (!r) return;
      await notify('EMI_RECEIVED', [r.borrower_id], { entityKey: `collection:${r.id}`, reference: r.agreement_number, amountPaise: r.amount_paise }, c);
    });
  },

  /** Lender payouts marked paid for the given collections → each lender. */
  async payoutsPaid(collectionIds: Array<string | number | bigint>, client?: DatabaseClient) {
    await guard('payoutsPaid', async () => {
      if (!collectionIds.length) return;
      const c = await db(client);
      const rows = (await c.query<any>(
        `SELECT p.id, p.lender_id, p.amount_paise, a.agreement_number
           FROM p2p_collection_payouts p
           JOIN p2p_borrower_collections b ON b.id = p.collection_id
           JOIN p2p_loan_agreements a ON a.id = b.agreement_id
          WHERE p.collection_id = ANY($1::bigint[]) AND p.status = 'PAID';`,
        [collectionIds.map(String)]
      )).rows;
      for (const p of rows) {
        await notify('REPAYMENT_PAID_OUT', [p.lender_id], { entityKey: `payout:${p.id}`, reference: p.agreement_number, amountPaise: p.amount_paise }, c);
      }
    });
  },

  /** Refunded pay-ins → each lender. */
  async payinsRefunded(payinIds: Array<string | number | bigint>, client?: DatabaseClient) {
    await guard('payinsRefunded', async () => {
      if (!payinIds.length) return;
      const c = await db(client);
      const rows = (await c.query<any>(
        `SELECT p.id, p.lender_id, p.amount_paise, a.agreement_number FROM p2p_lender_payins p JOIN p2p_loan_agreements a ON a.id = p.agreement_id
          WHERE p.id = ANY($1::bigint[]) AND p.status = 'REFUNDED';`,
        [payinIds.map(String)]
      )).rows;
      for (const p of rows) {
        await notify('PAYIN_REFUNDED', [p.lender_id], { entityKey: `payin-refund:${p.id}`, reference: p.agreement_number, amountPaise: p.amount_paise }, c);
      }
    });
  },

  /** Loan closed (no-dues certificate issued) → borrower and lenders. */
  async loanClosed(agreementId: string | number | bigint, client?: DatabaseClient) {
    await guard('loanClosed', async () => {
      const c = await db(client);
      const a = await agreementRow(c, String(agreementId));
      if (!a) return;
      const closed = (await c.query<any>(`SELECT id FROM p2p_loan_closures WHERE agreement_id = $1 AND noc_number IS NOT NULL ORDER BY id DESC LIMIT 1;`, [a.id])).rows[0];
      if (!closed) return;
      const data = { entityKey: `closure:${a.id}`, reference: a.agreement_number };
      await notify('BORROWER_LOAN_CLOSED', [a.borrower_id], data, c);
      await notify('LENDER_LOAN_CLOSED', (await agreementLenders(c, String(a.id))).map((l: any) => l.lender_id), data, c);
    });
  },

  /** Cooling-off exit settled → borrower (loan closed) and each lender (amount paid back). */
  async coolingOffSettled(exitId: string, client?: DatabaseClient) {
    await guard('coolingOffSettled', async () => {
      const c = await db(client);
      const x = (await c.query<any>(
        `SELECT x.id, x.agreement_id, x.borrower_id, x.status, a.agreement_number FROM p2p_cooling_off_exits x
           JOIN p2p_loan_agreements a ON a.id = x.agreement_id WHERE x.id = $1;`, [exitId])).rows[0];
      if (!x || x.status !== 'SETTLED') return;
      await notify('BORROWER_COOLING_OFF_CLOSED', [x.borrower_id], { entityKey: `cooling-off:${x.id}`, reference: x.agreement_number }, c);
      const payouts = (await c.query<any>(`SELECT id, lender_id, amount_paise FROM p2p_cooling_off_lender_payouts WHERE exit_id = $1 AND status = 'PAID' ORDER BY id;`, [x.id])).rows;
      for (const po of payouts) {
        await notify('LENDER_COOLING_OFF_REPAID', [po.lender_id], { entityKey: `cooling-off-payout:${po.id}`, reference: x.agreement_number, amountPaise: po.amount_paise }, c);
      }
    });
  },

  /**
   * Daily: tells lenders when a loan they funded falls behind (once per overdue stage) and when it
   * becomes non-performing (90+ days, once).
   */
  async delinquencyNotices(client?: DatabaseClient): Promise<{ overdue: number; npa: number }> {
    const counts = { overdue: 0, npa: 0 };
    await guard('delinquencyNotices', async () => {
      const c = await db(client);
      const rows = (await c.query<any>(
        `SELECT i.agreement_id, MAX(i.dpd) AS dpd, a.agreement_number
           FROM p2p_repayment_installments i
           JOIN p2p_repayment_schedules s ON s.id = i.schedule_id AND s.status IN ('ACTIVE', 'IN_DEFAULT')
           JOIN p2p_loan_agreements a ON a.id = i.agreement_id
          WHERE i.status IN ('DUE', 'PARTIALLY_PAID', 'OVERDUE') AND i.dpd > 0
          GROUP BY i.agreement_id, a.agreement_number;`
      )).rows;
      for (const r of rows) {
        const dpd = Number(r.dpd);
        const lenders = (await agreementLenders(c, String(r.agreement_id))).map((l: any) => l.lender_id);
        if (dpd > 90) {
          const res = await notify('LOAN_NPA', lenders, { entityKey: `agreement:${r.agreement_id}:npa`, reference: r.agreement_number, daysPastDue: dpd }, c);
          counts.npa += res.filter((x) => x.inApp === 'CREATED').length;
        } else {
          const stage = dpd <= 7 ? '1-7' : dpd <= 30 ? '8-30' : dpd <= 60 ? '31-60' : '61-90';
          const res = await notify('LOAN_OVERDUE', lenders, { entityKey: `agreement:${r.agreement_id}:dpd-${stage}`, reference: r.agreement_number, daysPastDue: dpd }, c);
          counts.overdue += res.filter((x) => x.inApp === 'CREATED').length;
        }
      }
    });
    return counts;
  },

  /**
   * Daily reminders for one business date (YYYY-MM-DD, India): EMI due in 3 days and due today
   * (borrower), and pay-ins due today (lender). Idempotent per instalment / pay-in and reminder kind.
   */
  async dueReminders(businessDate: string, client?: DatabaseClient): Promise<{ emiDueSoon: number; emiDueToday: number; payinDueToday: number }> {
    const counts = { emiDueSoon: 0, emiDueToday: 0, payinDueToday: 0 };
    await guard('dueReminders', async () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) return;
      const c = await db(client);
      const inst = (await c.query<any>(
        `SELECT i.id, i.due_date, i.outstanding_total_paise, i.total_installment_paise, a.borrower_id, a.agreement_number,
                (i.due_date = $1::date) AS is_today
           FROM p2p_repayment_installments i
           JOIN p2p_repayment_schedules s ON s.id = i.schedule_id AND s.status = 'ACTIVE'
           JOIN p2p_loan_agreements a ON a.id = i.agreement_id
          WHERE i.status IN ('SCHEDULED', 'DUE', 'PARTIALLY_PAID')
            AND (i.due_date = $1::date OR i.due_date = ($1::date + 3));`,
        [businessDate]
      )).rows;
      for (const i of inst) {
        const owed = BigInt(i.outstanding_total_paise ?? 0) > BigInt(0) ? i.outstanding_total_paise : i.total_installment_paise;
        const today = i.is_today === true || i.is_today === 't';
        const res = await notify(today ? 'EMI_DUE_TODAY' : 'EMI_DUE_SOON', [i.borrower_id], {
          entityKey: `installment:${i.id}:${today ? 'due-today' : 'due-soon'}`,
          reference: i.agreement_number,
          amountPaise: owed,
          dueDate: indiaDate(i.due_date),
        }, c);
        const n = res.filter((x) => x.inApp === 'CREATED').length;
        if (today) counts.emiDueToday += n; else counts.emiDueSoon += n;
      }
      const payins = (await c.query<any>(
        `SELECT p.id, p.lender_id, p.amount_paise, a.agreement_number
           FROM p2p_lender_payins p
           JOIN p2p_funding_calls f ON f.id = p.funding_call_id AND f.status = 'OPEN'
           JOIN p2p_loan_agreements a ON a.id = p.agreement_id
          WHERE p.status = 'AWAITING_FUNDS' AND f.pay_by_date = $1::date;`,
        [businessDate]
      )).rows;
      for (const p of payins) {
        const res = await notify('PAYIN_DUE_TODAY', [p.lender_id], { entityKey: `payin:${p.id}:due-today`, reference: p.agreement_number, amountPaise: p.amount_paise, dueDate: businessDate }, c);
        counts.payinDueToday += res.filter((x) => x.inApp === 'CREATED').length;
      }
    });
    return counts;
  },
};
