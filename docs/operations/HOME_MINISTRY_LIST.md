# Loading the Home Ministry (UAPA) list

Screen: Staff console → Compliance → Customer re-checks → Home Ministry list. Administrators and compliance officers only. Needs migration 084.

RBI asks for customers to be checked against the UAPA First Schedule (organisations) and Fourth Schedule (individuals) as well as the UN lists. The Ministry publishes names on its website and offers no data file, so the list is loaded by hand.

## First load, or when the list changes
1. Open both lists from the links on the screen.
2. Copy the English names from **every page**, one name per line, keeping the other names after each `@`.
3. Type the two totals the website shows. If they differ from the names pasted, nothing is sent: look for a missed page.
4. A **different** administrator or compliance officer compares the names with the website and approves on the same day. A copy more than 24 hours old can't be approved.

## Every day
Open both lists, compare them, type both totals and confirm. Without this:
- new customers go to manual review instead of straight through;
- the weekly customer re-check stops, and nobody counts as checked.

The totals can stay the same when one name replaces another, so look at the latest entries as well.

## Limits
- Names are compared exactly, ignoring word order, accents and punctuation. "Mohammad" and "Mohammed" are different unless the list gives both.
- A name with letters other than English is never cleared automatically: two people compare it by hand.
- A possible match blocks nothing and tells the customer nothing. Follow the UAPA section 51A steps.

## KYC risk level (same release)
Worked out from occupation, source of funds, public office and open matches when a customer is verified, and again when a case is approved. The rules are the existing ones (`AmlComplianceEngine.evaluateRisk`), and need Compliance and Board approval. Customers verified earlier are worked out by the daily KYC refresh job, if their answers are on record. Lenders who joined before this release were never asked about public office, so theirs stays "not worked out".
