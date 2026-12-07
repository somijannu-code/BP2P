// =============================================================================
// Dedicated P2P Participant Subledger Service
// Enforces: 1-to-N fractional allocations, individual affirmative lender approvals,
// statutory caps (₹50K borrower / ₹50L lender), and pro-rata realization distribution
// Currency Standard: 64-bit BigInt Paise
// =============================================================================

import { DatabaseClient } from '../../db/client';
import { Money } from './money';
import { LedgerService } from './ledger';
import crypto from 'crypto';

export interface AllocationResult {
  allocationId: bigint;
  approvalId: bigint;
  loanId: bigint;
  lenderId: bigint;
  sliceAmountPaise: bigint;
  remainingLoanHeadroomPaise: bigint;
  isLoanFullyFunded: boolean;
}

export interface RepaymentDistributionResult {
  repaymentId: bigint;
  loanId: bigint;
  totalRealizedPaise: bigint;
  allocations: Array<{
    lenderId: bigint;
    allocatedPrincipalPaise: bigint;
    allocatedInterestPaise: bigint;
    platformFeePaise: bigint;
    netPayoutPaise: bigint;
  }>;
}

export class P2PSubledgerService {
  /**
   * Allocates a fractional investment slice from a lender to a specific loan
   * Strictly enforces:
   * 1. Max ₹50,000 (5,000,000 paise) single-borrower cap (RBI Directions 2025, Paragraph 28)
   * 2. Max ₹50,00,000 (500,000,000 paise) aggregate lender exposure (RBI Directions 2025, Paragraph 26)
   * 3. Max ₹10,00,000 ceiling if lender lacks approved CA Net Worth certificate (RBI Directions 2025, Paragraph 26)
   * 4. Mandatory individual lender approval of recipient before disbursement (RBI Directions 2025, Paragraph 34)
   * 5. Loan principal headroom
   */
  public static async allocateLenderSlice(
    loanId: bigint,
    lenderId: bigint,
    sliceAmountPaise: bigint,
    signerIpAddress: string,
    client: DatabaseClient
  ): Promise<AllocationResult> {
    // 1. Statutory Single Borrower Cap Check (RBI Directions 2025, Paragraph 28)
    const MAX_SINGLE_BORROWER_PAISE = 5000000n; // ₹50,000
    if (sliceAmountPaise <= 0n) {
      throw new Error('Slice amount must be strictly positive');
    }
    if (sliceAmountPaise > MAX_SINGLE_BORROWER_PAISE) {
      throw new Error(
        `Statutory Cap Breach (RBI Paragraph 28): Proposed slice (${sliceAmountPaise} paise) exceeds the ₹50,000 (5,000,000 paise) single-borrower limit.`
      );
    }

    if (client.exec) {
      await client.exec('BEGIN;');
    } else {
      await client.query('BEGIN;');
    }

    try {
      // 2. Lock & Inspect Loan Record
      const loanRes = await client.query<any>(
        `SELECT id, principal_amount_paise, funded_amount_paise, status, borrower_id 
         FROM loans WHERE id = $1 FOR UPDATE;`,
        [loanId.toString()]
      );

      if (loanRes.rows.length === 0) {
        throw new Error(`Loan #${loanId} not found.`);
      }

      const loan = loanRes.rows[0];
      const borrowerId = BigInt(loan.borrower_id);

      if (loan.status !== 'LISTED') {
        throw new Error(`Loan #${loanId} is in status '${loan.status}' and cannot accept new allocations.`);
      }

      const principalPaise = BigInt(loan.principal_amount_paise);
      const currentFundedPaise = BigInt(loan.funded_amount_paise);
      const remainingHeadroom = principalPaise - currentFundedPaise;

      if (sliceAmountPaise > remainingHeadroom) {
        throw new Error(
          `Allocation exceeds loan funding headroom! Requested: ${sliceAmountPaise} paise, Remaining: ${remainingHeadroom} paise.`
        );
      }

      // 2b. Concurrency-Safe Transaction-Scoped Advisory Lock on (borrower_id, lender_id) pair
      // Guarantees deterministic serialization across concurrent commitments spanning different loans
      const lockHash = crypto.createHash('sha256').update(`exposure:${borrowerId}:${lenderId}`).digest();
      const lockKey = (lockHash.readBigInt64BE(0) & 0x7fffffffffffffffn).toString();
      await client.query(`SELECT pg_advisory_xact_lock($1::bigint);`, [lockKey]);

      // Lock canonical Borrower Profile row FOR UPDATE
      await client.query(
        `SELECT participant_id FROM borrower_profiles WHERE participant_id = $1 FOR UPDATE;`,
        [borrowerId.toString()]
      );

      // 2c. Cumulative Single Borrower Cap Check across ALL loans/slices of this borrower (RBI Paragraph 28)
      const existingAllocRes = await client.query<any>(
        `SELECT COALESCE(SUM(la.slice_amount_paise), 0) AS cumulative_paise
         FROM loan_allocations la
         JOIN loans l ON l.id = la.loan_id
         WHERE l.borrower_id = $1 
           AND la.lender_id = $2 
           AND la.allocation_status NOT IN ('CANCELLED', 'REJECTED');`,
        [borrowerId.toString(), lenderId.toString()]
      );
      const existingCumulativePaise = BigInt(existingAllocRes.rows[0]?.cumulative_paise || '0');
      if (existingCumulativePaise + sliceAmountPaise > MAX_SINGLE_BORROWER_PAISE) {
        throw new Error(
          `Statutory Cap Breach (RBI Paragraph 28): Cumulative exposure from lender #${lenderId} to borrower #${borrowerId} ` +
          `across all loans/slices (${existingCumulativePaise + sliceAmountPaise} paise) would exceed the statutory ₹50,000 (5,000,000 paise) single-borrower limit. ` +
          `Existing exposure across borrower loans: ${existingCumulativePaise} paise, Proposed slice: ${sliceAmountPaise} paise.`
        );
      }

      // 3. Lock & Inspect Lender Profile for Statutory Aggregate Exposure
      const lenderRes = await client.query<any>(
        `SELECT participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, 
                declared_outside_p2p_exposure_paise, has_valid_ca_net_worth_cert 
         FROM lender_profiles WHERE participant_id = $1 FOR UPDATE;`,
        [lenderId.toString()]
      );

      if (lenderRes.rows.length === 0) {
        throw new Error(`Lender #${lenderId} profile not found.`);
      }

      const lender = lenderRes.rows[0];
      const activeInvestments = BigInt(lender.active_platform_investments_paise);
      const escrowFloat = BigInt(lender.unallocated_escrow_float_paise);
      const outsideExposure = BigInt(lender.declared_outside_p2p_exposure_paise);
      const hasCaCert = Boolean(lender.has_valid_ca_net_worth_cert);

      const totalProposedExposure = activeInvestments + outsideExposure + sliceAmountPaise;

      // Statutory Cap 1: ₹10 Lakhs CA Certificate Trigger (RBI Directions 2025, Paragraph 26)
      const THRESHOLD_10L_PAISE = 100000000n; // ₹10,00,000
      if (!hasCaCert && totalProposedExposure > THRESHOLD_10L_PAISE) {
        throw new Error(
          `Statutory Cap Breach (RBI Paragraph 26): Total exposure (${totalProposedExposure} paise) exceeds the ₹10 Lakhs threshold. ` +
          `A verified Chartered Accountant Net Worth Certificate (confirming minimum net worth >= ₹50 Lakhs) is mandatory before lending beyond ₹10 Lakhs up to the ₹50 Lakhs aggregate ceiling.`
        );
      }

      // Statutory Cap 2: Absolute Aggregate Lender Exposure Ceiling ₹50L (RBI Directions 2025, Paragraph 26)
      const MAX_LENDER_EXPOSURE_PAISE = 500000000n; // ₹50,00,000
      if (totalProposedExposure > MAX_LENDER_EXPOSURE_PAISE) {
        throw new Error(
          `Statutory Cap Breach (RBI Paragraph 26): Total proposed exposure (${totalProposedExposure} paise) exceeds the ₹50 Lakhs absolute aggregate exposure ceiling across all P2P platforms.`
        );
      }

      // Verify lender has sufficient escrow float
      if (escrowFloat < sliceAmountPaise) {
        throw new Error(
          `Insufficient unallocated Escrow 1 float. Required: ${sliceAmountPaise} paise, Available: ${escrowFloat} paise.`
        );
      }

      // 4. Record Loan Allocation
      const allocRes = await client.query<{ id: string }>(
        `INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
         VALUES ($1, $2, $3, 'APPROVED_BY_LENDER')
         RETURNING id;`,
        [loanId.toString(), lenderId.toString(), sliceAmountPaise.toString()]
      );
      const allocationId = BigInt(allocRes.rows[0].id);

      // 5. Record Affirmative Individual Lender Approval
      const approvalRes = await client.query<{ id: string }>(
        `INSERT INTO lender_approvals (
           allocation_id, lender_id, loan_id, approved_slice_amount_paise, signer_ip_address, contract_version
         ) VALUES ($1, $2, $3, $4, $5, 'V2025_P2P_STD')
         RETURNING id;`,
        [allocationId.toString(), lenderId.toString(), loanId.toString(), sliceAmountPaise.toString(), signerIpAddress]
      );
      const approvalId = BigInt(approvalRes.rows[0].id);

      // 6. Update Loan Funded Amount
      const newFundedPaise = currentFundedPaise + sliceAmountPaise;
      const isFullyFunded = newFundedPaise === principalPaise;

      await client.query(
        `UPDATE loans 
         SET funded_amount_paise = $1,
             status = CASE WHEN $2 THEN 'FULLY_FUNDED' ELSE status END
         WHERE id = $3;`,
        [newFundedPaise.toString(), isFullyFunded, loanId.toString()]
      );

      // 7. Update Lender Balances
      await client.query(
        `UPDATE lender_profiles
         SET unallocated_escrow_float_paise = unallocated_escrow_float_paise - $1,
             active_platform_investments_paise = active_platform_investments_paise + $1
         WHERE participant_id = $2;`,
        [sliceAmountPaise.toString(), lenderId.toString()]
      );

      if (client.exec) {
        await client.exec('COMMIT;');
      } else {
        await client.query('COMMIT;');
      }

      return {
        allocationId,
        approvalId,
        loanId,
        lenderId,
        sliceAmountPaise,
        remainingLoanHeadroomPaise: principalPaise - newFundedPaise,
        isLoanFullyFunded: isFullyFunded,
      };
    } catch (err) {
      if (client.exec) {
        await client.exec('ROLLBACK;');
      } else {
        await client.query('ROLLBACK;');
      }
      throw err;
    }
  }

  /**
   * Distributes an inbound EMI repayment realized in Escrow 2 pro-rata across all participating lenders.
   * Guarantees: Sum of lender payouts + fees === Realized amount with zero paise residual loss!
   */
  public static async distributeRepayment(
    loanId: bigint,
    installmentId: bigint,
    amountRealizedPaise: bigint,
    paymentMethod: string,
    bankUtr: string,
    client: DatabaseClient
  ): Promise<RepaymentDistributionResult> {
    if (amountRealizedPaise <= 0n) {
      throw new Error('Repayment amount must be positive');
    }

    if (client.exec) {
      await client.exec('BEGIN;');
    } else {
      await client.query('BEGIN;');
    }

    try {
      // 1. Record Inbound Repayment in Escrow 2
      const repayRes = await client.query<{ id: string }>(
        `INSERT INTO repayments (loan_id, installment_id, amount_realized_paise, payment_method, bank_utr)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id;`,
        [loanId.toString(), installmentId.toString(), amountRealizedPaise.toString(), paymentMethod, bankUtr]
      );
      const repaymentId = BigInt(repayRes.rows[0].id);

      // 2. Fetch All Participating Lenders & Original Allocations
      const allocsRes = await client.query<any>(
        `SELECT lender_id, slice_amount_paise 
         FROM loan_allocations 
         WHERE loan_id = $1 AND allocation_status IN ('APPROVED_BY_LENDER', 'ESIGNED', 'DISBURSED')
         ORDER BY id ASC;`,
        [loanId.toString()]
      );

      if (allocsRes.rows.length === 0) {
        throw new Error(`No participating lenders found for loan #${loanId}`);
      }

      const lenders = allocsRes.rows.map(r => ({
        lenderId: BigInt(r.lender_id),
        sliceAmountPaise: BigInt(r.slice_amount_paise),
      }));

      const weights = lenders.map(l => l.sliceAmountPaise);

      // 3. Pro-Rata Distribution using Largest Remainder Method
      const distributedShares = Money.distributeProRata(amountRealizedPaise, weights);

      // 4. Record Individual Repayment Allocations
      const results: RepaymentDistributionResult['allocations'] = [];

      for (let i = 0; i < lenders.length; i++) {
        const lender = lenders[i];
        const grossShare = distributedShares[i];

        // 1.0% platform facilitation fee on realized collections
        const feePaise = (grossShare * 100n) / 10000n; // 100 bps
        const netPayout = grossShare - feePaise;

        // Approximate 70% principal, 30% interest split on installment
        const principalShare = (grossShare * 7000n) / 10000n;
        const interestShare = grossShare - principalShare;

        await client.query(
          `INSERT INTO repayment_allocations (
             repayment_id, loan_id, lender_id, principal_share_paise, interest_share_paise,
             platform_fee_paise, net_payout_to_lender_paise, payout_status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING');`,
          [
            repaymentId.toString(),
            loanId.toString(),
            lender.lenderId.toString(),
            principalShare.toString(),
            interestShare.toString(),
            feePaise.toString(),
            netPayout.toString(),
          ]
        );

        results.push({
          lenderId: lender.lenderId,
          allocatedPrincipalPaise: principalShare,
          allocatedInterestPaise: interestShare,
          platformFeePaise: feePaise,
          netPayoutPaise: netPayout,
        });
      }

      // 5. Post Double-Entry Journal Entry
      const txUuid = crypto.randomUUID();
      await LedgerService.postJournalEntry({
        transactionUuid: txUuid,
        idempotencyKey: `repay_distrib_${repaymentId}`,
        sourceEventType: 'REPAYMENT_REALIZED',
        sourceEventRef: repaymentId.toString(),
        description: `Pro-rata realization distribution for Loan #${loanId}`,
        lines: [
          { accountCode: '1002', direction: 'DEBIT', amountPaise: amountRealizedPaise }, // Bank Asset: Escrow 2
          { accountCode: '1010', direction: 'CREDIT', amountPaise: (amountRealizedPaise * 7000n) / 10000n }, // Principal Outstanding
          { accountCode: '2010', direction: 'CREDIT', amountPaise: amountRealizedPaise - ((amountRealizedPaise * 7000n) / 10000n) }, // Realized Collections
        ],
      }, client, { inTransaction: true }); // already inside this method's transaction (was committing it early)

      if (client.exec) {
        await client.exec('COMMIT;');
      } else {
        await client.query('COMMIT;');
      }

      return {
        repaymentId,
        loanId,
        totalRealizedPaise: amountRealizedPaise,
        allocations: results,
      };
    } catch (err) {
      if (client.exec) {
        await client.exec('ROLLBACK;');
      } else {
        await client.query('ROLLBACK;');
      }
      throw err;
    }
  }
}
