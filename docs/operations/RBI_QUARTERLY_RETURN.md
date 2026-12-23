# RBI quarterly return (NBFC-P2P Directions 2025, para 75)

**Where:** Staff console → Compliance → **RBI quarterly return** (`/admin/regulatory-returns`), for ADMIN, COMPLIANCE, AUDITOR and FINANCE_OPERATOR.
API: `GET /api/v1/admin/regulatory-returns/quarterly?quarterEnd=YYYY-MM-DD` (a quarter's last day; defaults to the running quarter).

**When:** within 15 days after each quarter ends, to the RBI Regional Office: by 15 April, 15 July, 15 October and 15 January.
Nothing is due until Bankscart holds its Certificate of Registration. In the sandbox every figure is simulated, and the screen
and the CSV say "not for filing".

## What it contains

| Para | Statement | Source | Checks on the screen |
|---|---|---|---|
| 75(1) | Loans outstanding at the start and end of the quarter (number and principal); loans disbursed, closed (including cooling-off exits) and written off in the quarter; principal repaid; lenders and borrowers with loans outstanding at the end | The loan book, read the same way as the public portfolio page (`lib/reporting/portfolio-performance.ts`) | **Adds up**: start + disbursed − repaid − written off = end. **Matches the published portfolio figures** on both dates, computed independently |
| 75(2) | Lenders' funds (Escrow 1, ledger account 1001) and borrowers' funds (Escrow 2, account 1002): opening balance, credits, debits, closing balance; and what each closing balance is held for | General ledger, by entry date | **Balances are not negative**. **Every rupee is accounted for**: Escrow 1 = lenders' money not yet lent (2001) + fees withheld at payout (2003); Escrow 2 = repayments owed to lenders (2010) |
| 75(3) | Complaints from lenders, borrowers and others: outstanding at the start, received, disposed of (resolved), outstanding at the end | Grievance tickets, by the India date they were raised and resolved | **Adds up** |
| 75(4) | Leverage ratio, with numerator and denominator | Not computed: it comes from the company's accounts (total outside liabilities ÷ owned funds) | — |

Definitions:
- A loan is **closed** when its principal is fully repaid, or when the borrower leaves in the cooling-off period.
- Written-off loans leave the book on their write-off date and are shown on their own line, not as closed.
- Dates are India calendar dates.
- A quarter that is still running is shown up to today, marked "not final".

The platform fee is withheld from each payout and stays in Escrow 1 until the Board decides how fees are collected (F65-12).
That is why Escrow 1 can hold money when no lender money is waiting.

## Filing, once registered

1. After the quarter ends, open the return for that quarter. Every check must show ✓.
2. Reconcile both escrow accounts with the trustee bank's statements for the quarter.
3. Get the leverage ratio, with both figures, from the accounts team.
4. Download the CSV and prepare the return in the format and through the channel the Regional Office prescribes.
5. Have it checked by a second person in Compliance, then file it within 15 days of the quarter end.
6. Keep the CSV, the bank reconciliation and the acknowledgement with the compliance records.

## If a check fails

- **Loans do not add up, or differ from the published figures.** A loan record is inconsistent. Compare it with the portfolio page and Admin → Repayment reconciliation before filing.
- **An escrow balance is negative.** A posting is missing. Check the escrow controls on Admin → Ledger and controls.
- **Escrow money not matched to any obligation.** The amount is shown in red under "What the closing balances are held for". Find the journal entries behind it (for example, the old early-settlement posting to the loan receivable, account 1010) and correct them before filing.
- **Complaints do not add up.** A ticket has a resolution date before its creation date. Correct the ticket.

## Limits

- The figures are only as complete as the ledger and the grievance records. They do not replace the bank statements or the auditors' figures.
- Journal entries recorded before the ledger kept an environment are treated as sandbox.
- Tests: `tests/phase-88/quarterly-return.test.ts`. Live check on the Neon sandbox: `docs/implementation/phase-88/live-check-2026-12-23.json`.
