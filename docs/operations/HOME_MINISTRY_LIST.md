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

While a new list waits for approval the old one can't be confirmed, even if the totals are the same. Approve, reject or withdraw the new one first.

## What pasting accepts
Serial numbers, file sizes and page buttons copied with a name are removed. "Name S/o Father" and "Name, all its manifestations" are also compared as just the name. Names with damaged characters are sent back to correct.

## How names are compared
- Word order, accents and punctuation don't matter.
- For people, common spelling differences are also found ("Mohammad" / "Mohammed", "Shaikh" / "Sheikh"). These show as "Similar spelling to". Every match is only possible until two people decide.
- One-word names are compared exactly. Spelling differences are not looked for in organisation names.
- A name with other scripts, digits or symbols is never cleared automatically: two people compare it by hand.
- Possible matches are decided only on this screen. Both people answer about the matches they can see; if the matches change, the page asks them to look again.
- A possible match blocks nothing and tells the customer nothing. Follow the UAPA section 51A steps.

## KYC risk level (same release)
Worked out from occupation, source of funds, public office and sanctions matches when a customer is verified, and again after every decision or new match. A confirmed match always counts as high. Staff other than administrators and compliance see the level without the sanctions factor, so it can't reveal a match (migration 085). The rules are the existing ones (`AmlComplianceEngine.evaluateRisk`), and need Compliance and Board approval. Customers verified earlier are worked out by the daily KYC refresh job, if their answers are on record. Lenders who joined before this release were never asked about public office, so theirs stays "not worked out".
