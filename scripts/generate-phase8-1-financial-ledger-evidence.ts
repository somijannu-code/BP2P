import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../src/db/migrate';
import { LedgerService, JournalEntryDraft } from '../src/lib/financial/ledger';
import path from 'path';
import fs from 'fs';

async function generateLedgerEvidence() {
  console.log('=== EXECUTING REPRESENTATIVE SANDBOX FINANCIAL LEDGER TRANSACTIONS ===\n');

  const db = new PGlite();
  const migrationsDir = path.join(process.cwd(), 'src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Seed participants for foreign-key compliance
  await db.query(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (101, 'BORROWER', '9811000101', 'borrower101@example.in', 'ACTIVE'),
    (201, 'INDIVIDUAL_LENDER', '9811000201', 'lender201@example.in', 'ACTIVE')
    ON CONFLICT (id) DO NOTHING;
  `);

  const transactions: any[] = [];

  // -------------------------------------------------------------
  // Scenario 1: Loan Funding (Borrower Loan Disbursed via Escrow 1)
  // -------------------------------------------------------------
  const loanFundingDraft: JournalEntryDraft = {
    transactionUuid: 'TX-DISB-2026-001',
    idempotencyKey: 'IDEMP-DISB-LN101-20260228',
    sourceEventType: 'LOAN_DISBURSEMENT',
    sourceEventRef: 'LN-101-DISB',
    description: 'Sandbox Loan Disbursal of ₹50,000 from Escrow 1 to Borrower Bank Account',
    lines: [
      { accountCode: '1010', direction: 'DEBIT', amountPaise: 5000000n, participantId: 101n },  // Loan Principal Outstanding (Receivable)
      { accountCode: '1001', direction: 'CREDIT', amountPaise: 5000000n }, // Bank Asset: Escrow 1 (Lender Pool)
    ],
  };
  const posted1 = await LedgerService.postJournalEntry(loanFundingDraft, db);
  transactions.push({
    scenario: '1. Loan Funding (Disbursement)',
    posted: posted1,
    draft: loanFundingDraft,
  });

  // -------------------------------------------------------------
  // Scenario 2: Investment Posting (Lender Commits Slice to Loan)
  // -------------------------------------------------------------
  const investDraft: JournalEntryDraft = {
    transactionUuid: 'TX-INV-2026-002',
    idempotencyKey: 'IDEMP-INV-L201-LN101-20260228',
    sourceEventType: 'INVESTMENT_ALLOCATION',
    sourceEventRef: 'ALLOC-201-101-01',
    description: 'Sandbox Investment Slice Allocation of ₹10,000 committed by Lender #201 to Loan #101',
    lines: [
      { accountCode: '2001', direction: 'DEBIT', amountPaise: 1000000n, participantId: 201n },  // Lender Payable: Unallocated Escrow 1
      { accountCode: '2002', direction: 'CREDIT', amountPaise: 1000000n, participantId: 101n }, // Borrower Disbursement Payable
    ],
  };
  const posted2 = await LedgerService.postJournalEntry(investDraft, db);
  transactions.push({
    scenario: '2. Investment Posting (Slice Commitment)',
    posted: posted2,
    draft: investDraft,
  });

  // -------------------------------------------------------------
  // Scenario 3: Repayment Posting (Borrower EMI Inward via Escrow 2)
  // -------------------------------------------------------------
  const emiInwardDraft: JournalEntryDraft = {
    transactionUuid: 'TX-REPAY-2026-003',
    idempotencyKey: 'IDEMP-REPAY-LN101-INST01-20260305',
    sourceEventType: 'BORROWER_REPAYMENT_COLLECTION',
    sourceEventRef: 'INST-LN101-01',
    description: 'Sandbox Borrower Installment #1 Inward of ₹4,478.14 collected into Escrow 2 via eNACH',
    lines: [
      { accountCode: '1002', direction: 'DEBIT', amountPaise: 447814n },   // Bank Asset: Escrow 2 (Borrower Pool)
      { accountCode: '2010', direction: 'CREDIT', amountPaise: 447814n },  // Lender Payable: Realized EMI Collections
    ],
  };
  const posted3 = await LedgerService.postJournalEntry(emiInwardDraft, db);
  transactions.push({
    scenario: '3. Repayment Posting (Collection Escrow Inward)',
    posted: posted3,
    draft: emiInwardDraft,
  });

  // -------------------------------------------------------------
  // Scenario 4: Repayment Allocation (Deterministic 4-Leg Waterfall)
  // -------------------------------------------------------------
  // Breakdown of EMI ₹4,478.14:
  // Leg 1 (Charges): ₹0
  // Leg 2 (Interest / Fee): ₹562.50 (56,250 paise)
  // Leg 3 (Principal): ₹3,915.64 (391,564 paise)
  const allocDraft: JournalEntryDraft = {
    transactionUuid: 'TX-WATERFALL-2026-004',
    idempotencyKey: 'IDEMP-WATERFALL-LN101-INST01-20260305',
    sourceEventType: 'WATERFALL_ALLOCATION',
    sourceEventRef: 'ALLOC-LN101-INST01',
    description: 'Sandbox Repayment Waterfall: Principal receivable reduction and Platform facilitation fee',
    lines: [
      { accountCode: '2010', direction: 'DEBIT', amountPaise: 447814n },   // Clear Realized Collections
      { accountCode: '1010', direction: 'CREDIT', amountPaise: 391564n, participantId: 101n }, // Principal Receivable Reduction
      { accountCode: '4001', direction: 'CREDIT', amountPaise: 56250n },  // Platform Facilitation Fee Income
    ],
  };
  const posted4 = await LedgerService.postJournalEntry(allocDraft, db);
  transactions.push({
    scenario: '4. Repayment Allocation (Waterfall Execution)',
    posted: posted4,
    draft: allocDraft,
  });

  // -------------------------------------------------------------
  // Scenario 5: Reversal / Failed Transaction
  // -------------------------------------------------------------
  // Symmetrical reversal of an erroneous fee debit instruction with compensating entry
  const errEntryDraft: JournalEntryDraft = {
    transactionUuid: 'TX-ERR-2026-005A',
    idempotencyKey: 'IDEMP-ERR-FEE-20260306',
    sourceEventType: 'PENAL_FEE_LEVY',
    sourceEventRef: 'ERR-FEE-LN101',
    description: 'Erroneous Penal Fee Levy of ₹250 (Subject to Immediate Reversal)',
    lines: [
      { accountCode: '1010', direction: 'DEBIT', amountPaise: 25000n, participantId: 101n },  // Receivable
      { accountCode: '4002', direction: 'CREDIT', amountPaise: 25000n }, // Penal Charges Income
    ],
  };
  const errPosted = await LedgerService.postJournalEntry(errEntryDraft, db);

  // Compensating Reversal Entry
  const revEntryDraft: JournalEntryDraft = {
    transactionUuid: 'TX-REV-2026-005B',
    idempotencyKey: 'IDEMP-REV-FEE-20260306',
    sourceEventType: 'TRANSACTION_REVERSAL',
    sourceEventRef: 'REV-ERR-FEE-LN101',
    description: 'Compensating Reversal of Erroneous Penal Fee Levy #TX-ERR-2026-005A per Maker-Checker Audit',
    lines: [
      { accountCode: '4002', direction: 'DEBIT', amountPaise: 25000n },  // Reversing Penal Charges Income
      { accountCode: '1010', direction: 'CREDIT', amountPaise: 25000n, participantId: 101n }, // Reversing Receivable
    ],
  };
  const revPosted = await LedgerService.postJournalEntry(revEntryDraft, db);
  // Mark original entry as reversed in DB
  await db.query('UPDATE journal_entries SET is_reversed = TRUE WHERE id = $1;', [errPosted.id.toString()]);

  transactions.push({
    scenario: '5. Reversal of Erroneous / Failed Transaction',
    posted: revPosted,
    draft: revEntryDraft,
    reversedOriginalId: errPosted.id.toString(),
  });

  // -------------------------------------------------------------
  // Scenario 6: Reconciliation & Trial Balance Equilibrium
  // -------------------------------------------------------------
  const trialBalance = await LedgerService.generateTrialBalance(db);

  console.log('--- TRIAL BALANCE SUMMARY ---');
  console.log(`Total Debits:  ${trialBalance.totalDebitsPaise} paise (₹${(Number(trialBalance.totalDebitsPaise) / 100).toFixed(2)})`);
  console.log(`Total Credits: ${trialBalance.totalCreditsPaise} paise (₹${(Number(trialBalance.totalCreditsPaise) / 100).toFixed(2)})`);
  console.log(`Is Balanced:   ${trialBalance.isBalanced}`);

  const evidence = {
    timestamp: new Date().toISOString(),
    environment: 'Google Antigravity Sandbox (Model A Local Development)',
    trialBalanceBalanced: trialBalance.isBalanced,
    totalDebitsPaise: trialBalance.totalDebitsPaise.toString(),
    totalCreditsPaise: trialBalance.totalCreditsPaise.toString(),
    transactions: transactions.map(t => ({
      scenario: t.scenario,
      transactionId: t.posted.id.toString(),
      transactionUuid: t.posted.transactionUuid,
      idempotencyKey: t.posted.idempotencyKey,
      sourceEventType: t.posted.sourceEventType,
      description: t.posted.description,
      totalAmountPaise: t.posted.totalAmountPaise.toString(),
      totalAmountRupees: (Number(t.posted.totalAmountPaise) / 100).toFixed(2),
      isReversed: t.posted.isReversed,
      reversedOriginalId: t.reversedOriginalId || null,
      lines: t.draft.lines.map((l: any) => ({
        accountCode: l.accountCode,
        direction: l.direction,
        amountPaise: l.amountPaise.toString(),
        amountRupees: (Number(l.amountPaise) / 100).toFixed(2),
        participantId: l.participantId ? l.participantId.toString() : null,
      })),
    })),
    trialBalanceRows: trialBalance.rows.map(r => ({
      accountCode: r.accountCode,
      accountName: r.accountName,
      accountType: r.accountType,
      totalDebitsPaise: r.totalDebitsPaise.toString(),
      totalDebitsRupees: (Number(r.totalDebitsPaise) / 100).toFixed(2),
      totalCreditsPaise: r.totalCreditsPaise.toString(),
      totalCreditsRupees: (Number(r.totalCreditsPaise) / 100).toFixed(2),
      netBalancePaise: r.netBalancePaise.toString(),
      netBalanceRupees: (Number(r.netBalancePaise) / 100).toFixed(2),
    })),
  };

  const outDir = path.resolve('docs/implementation/phase-8.1/evidence');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'financial_ledger_verification.json'), JSON.stringify(evidence, null, 2));

  console.log('\n[SUCCESS] Financial Ledger Evidence generated at docs/implementation/phase-8.1/evidence/financial_ledger_verification.json');
}

generateLedgerEvidence().catch(err => {
  console.error('Failed generating ledger evidence:', err);
  process.exit(1);
});
