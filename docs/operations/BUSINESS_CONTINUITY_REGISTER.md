# Business continuity: the servicing register

## Why it exists

RBI's NBFC – Peer to Peer Lending Platform Directions, 2025 require two things:

- **Para 9(4) and para 56:** a Board-approved Business Continuity Plan for safekeeping of information and documents, and for servicing loans for their full tenure if the platform closes.
- **Para 58:** reasonable arrangements so that a third party keeps managing and administering the loan agreements under their terms if the platform stops.

The plan itself, and the choice of successor servicer, are Board and legal decisions. What the software provides is the record a successor would need: one encrypted file that holds everything required to keep servicing every live loan.

## What the register holds

- Each live loan (active, overdue, or written off and still in recovery):
  - its terms, APR and EMI day;
  - the agreement version, fingerprint and full text;
  - the key fact statement acknowledgement and the parties' acceptances;
  - the full repayment schedule, instalment by instalment, with what has been paid and what is overdue.
- Each lender's share: principal lent, principal and interest received, paid out, awaiting payout, still outstanding, and any write-off loss or recovery.
- Money in transit: lender pay-ins held, borrower collections not yet paid out, lender payouts pending, and planned cooling-off payouts. Also escrow account balances.
- Contact details for every borrower and lender involved: name, mobile, email, address, masked PAN, masked payout account and lenders' nominees.
- Closed loans, with their closure type and no-dues certificate numbers, for later queries.

Before the file is encrypted, the register checks its own arithmetic:

- the instalments add up to each loan's principal;
- the schedule agrees with its instalments;
- the lender shares add up to the principal and to 100%;
- every person referenced has a contact record.

Any failed check is listed inside the register and shown on the screen.

**Known limits:**

- The platform keeps only masked bank account numbers, so full account details must be confirmed with the escrow trustee bank or the participant.
- eNACH mandates are not active.
- Identity documents stay in the document vault and the database backups.

## How to produce one (dual control)

1. **Ask.** Someone with the ADMIN or COMPLIANCE role opens **Admin → Business continuity**, chooses what it is for (continuity drill or regulator inspection), says who will hold it, and writes why it is needed.
2. **Approve.** A *different* person (ADMIN, COMPLIANCE or OPERATIONS_CHECKER) approves with their own note. The register is built and encrypted at that moment (AES-256-GCM, with a one-time key). The approver sees the **key once**, with its fingerprint. The key is never stored.
3. **Download.** Only the person who asked can download the encrypted file. It is kept for 7 days and then removed.
4. **Hand over** the file and the key by different channels, for example the file by encrypted email and the key by phone.

Every request, decision and download is in the audit log, with counts, totals, file hashes and the key fingerprint. Personal details are never logged.

**Handover to a successor servicer is not available yet.** Sharing participants' details with a third party needs the Board-approved plan naming the servicer, a signed servicing agreement (para 33) and the participants' consent (para 48). Once those documents exist, this option can be enabled.

## How to open one

```
npx tsx scripts/ops/bcp-register-open.ts --in <file.bksreg> --out <new folder outside the repo>
```

Paste the key when asked. To avoid typing it on a shared screen, use `--key-file <path>` instead. The tool:

- checks the file's authentication tag and content hash, so a wrong key or a changed file is refused;
- adds up the register's totals again;
- writes `register.json` and spreadsheet files: `loans.csv`, `installments.csv`, `lender_shares.csv`, `participants.csv`, `money_in_transit.csv`, `closed_loans.csv` and `escrow_accounts.csv`.

The output folder holds personal data. Keep it on an encrypted disk and delete it when you are done. The tool refuses to write inside the repository.

## How often

Run a **continuity drill** at least monthly, and after any large change to the loan book. Then open the file with the tool and confirm that its counts match the screen. The "Last register" figure on the page shows when one was last approved.
