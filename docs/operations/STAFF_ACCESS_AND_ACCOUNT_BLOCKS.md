# Staff access and customer account blocks (Phase 92)

Needs database migration `075`. Until it is applied, staff can still be suspended and signed out, but nobody can be invited, have
their role changed or be turned back on, and customer blocks are not available. The screens say so.

## Changes that need two people
One person asks, a different person approves or rejects under **Access requests** with their own reason. A request lapses after 7 days.

| Change | Who can ask | Who can approve |
|---|---|---|
| New staff member, role change, turning an account back on, system setting | Administrator | Another administrator, or compliance |
| Reset a colleague's authenticator | Administrator or compliance | A different administrator or compliance officer |
| Lift or loosen a customer block | Whoever may block | Administrator, compliance or operations checker (suspicious activity and authority orders: administrator or compliance only) |

The person a change is about can never approve it. Suspending someone and signing them out are immediate: one administrator, with a reason.
The last administrator who can sign in cannot be removed or suspended.

**Keep at least two administrators, or one administrator and one compliance officer.** With only one approver-level person nothing here can
be approved. The rule is not relaxed: in the sandbox, the system owner
runs `scripts/ops/seed-sandbox-test-accounts.ts`, which creates one test account per role (and gives every test account a new password).

## A new staff member
1. Staff and access → **Invite staff** (name, work email, role, reason). An email that already has any Bankscart login is refused.
2. A second person approves. The new person gets a link by email. It works once, for 24 hours.
3. They choose their own password and set up their authenticator. Only then does the account exist.

Email not set up (sandbox only): the person who asked opens **Get the link** once and passes it on without opening it.
Send again replaces the earlier link. Ten wrong tries cancel it.

## Someone has lost their phone
1. Check it is really them, for example by calling the number you already hold.
2. Staff and access → **Reset authenticator**; a second person approves. Their old authenticator and sessions stop working.
3. They open the link, enter their **current password** and set up the new authenticator.
If they have also forgotten the password, they reset that by email first.

## Blocking a customer
Open **Account blocks**, or Account access on the customer's page.

| Level | Stops | Still works |
|---|---|---|
| No new business | New loan requests, commitments, listings, agreement acceptance, pay-ins, payouts of new loans, bank and contact changes | Sign-in, repayments, statements, complaints, data requests |
| No sign-in | All of the above, and signing in | Everything the server does: EMIs received, repayments to lenders, refunds |

While a customer cannot sign in, your team must send statements, take complaints and answer data requests another way, within the usual deadlines.

**Suspicious activity and authority orders:** never tell the customer or colleagues outside compliance. The customer gets the same neutral
notice for every kind of block. The details are visible only to administrators, compliance, auditors and the person who placed the block.
