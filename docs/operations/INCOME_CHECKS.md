# Income checks (staff steps)

What a borrower types is always shown as **declared**. It becomes **checked** only when two different staff members have
read the same documents and agree on the figure. There is no other way: writing a figure into the database does not count.

## Who
| Step | Roles |
|---|---|
| Record the income | Admin, Operations, Underwriter |
| Confirm or return it (never the same person) | Admin, Operations checker, Underwriter |
| Open customers' files | the above, plus Operations maker, KYC officer, Compliance |

## Steps
1. Open **Underwriting**, then the loan request.
2. Open each payslip, bank statement or tax document. Every opening is logged. If there is nothing to read, use **Ask for more information**.
3. Under **Income**, tick the documents you used, enter the take-home income a month, the period they cover and what you saw. Send it to a second person.
4. The second person opens the same documents and confirms the figure, or returns it with a reason. Confirming runs the policy check again with the checked figure.
5. One person recommends, a different person decides.

## Approving without an income check
Only a checker can, after someone else recommended it, with a separate written reason. The reason is kept in the request history and the
audit log (`INCOME_EXCEPTION_RECORDED`) and shown on the request. Lenders still see "Income declared by the borrower, not checked". The
exception covers that one request.

## When a check goes out of date
- the borrower changes their declared income, employer or type of work, or
- 180 days pass (`INCOME_CHECK_VALID_DAYS`; draft policy, awaiting Board approval).

The checked figure stays in the history unchanged; it just stops counting. Loan formation then stops until a new check is confirmed.

## After applying migration 077
Every income that was marked verified before is now declared, because nobody could check one until now. The old figures are kept in
`income_reclassifications`. Loans that are approved but not yet paid out need an income check before they can be formed. Borrowers
whose files were uploaded before 21 December must upload them again. For the sandbox test borrower, run the account seeder again:
it does a real check with the seeded underwriter and checker.
