# Bankscart UX Refresh — One-Page Design Summary

**Status:** Mockups ready for owner approval · **No application code changed** · Sandbox & Model A only.  
**Interactive prototype:** [`index.html`](index.html) (open directly in any browser — works offline, zero external dependencies).

---

## 1. Competitor Research Snapshot (LenDenClub, Faircent, Lendbox)

| Area | LenDenClub | Faircent | Lendbox | Bankscart Refresh Goal |
|---|---|---|---|---|
| **Lender home lead** | Deployed capital, returns & quick path into live loans | Total invested, net returns, XIRR, active/closed loans | Portfolio summary, returns & quick lending entry | Lead with **Total lent, Outstanding, Interest earned, Returns % p.a.** (from actual cash flows, *not assured*), **Money received this month**, and a prominent **Lend** button — followed by *Needs action*. |
| **Loan listings** | Filters (tenure, risk, amount, repayment style) + compact ticket sizes (₹250–₹500+) | Cards with anonymised ID, risk grade, amount, % funded, rate, tenure | Pre-screened feed with risk grade, internal score, purpose, tenure, ₹500–₹1k tickets | **Sortable compact List view** (`Grade · Rate · Tenure · % Funded · Closes on · Lend`) **plus Card view**, with **₹500 / ₹1,000 / ₹5,000** quick chips enforcing ₹50,000 per-borrower & overall caps. |
| **Navigation depth** | 4 bottom tabs (*Dashboard, Live Loans, Portfolio, Account*) | Persona-split web nav; grouped dashboard modules | Streamlined mobile-first tabs around browse, portfolio & account | Collapse **15 Lender → 5 sections** (*Home, Lend, Portfolio, Statements, Account*) and **14 Borrower → 4 sections** (*Home, Loans, Pay, Account*). |
| **Onboarding & application** | Fast mobile KYC + digital sign-up | Multi-step progressive borrower form (KYC + docs + income) | ~5-minute digital lender onboarding (PAN, Aadhaar, bank) | Skip duplicate identity/bank steps already completed via Deepvue; **3-step borrower loan application** (~3 min). |
| **Post-Aug 2024 RBI shift** | Manual lending emphasised; risk disclaimers added | Explicit 1-to-1 approval, T+1 escrow tracking, NPA disclosures | Unsecured risk caveats, manual loan selection, caps | Built strictly for **Model A** from day one: no auto-invest, no FMPP/pools, no assured returns, no instant liquidity promises, T+1 escrow countdowns. |

*(Sources: public product pages & app listings for lendenclub.com, faircent.in, lendbox.in, and RBI Aug 2024 NBFC-P2P Circular summaries.)*

---

## 2. How Each Decision Fixes Your Listed Problems

| Problem | Design Decision in Mockup | Screen # |
|---|---|---|
| Dated `"BanksCart.com"` raster logo with coins | Replaced with 3 clean vector SVG wordmark options (**Bankscart** — *Open Ledger*, *Peer Bridge*, and *Pure Wordmark*), clickable live in the header. No coins, no `.com`. | **9** |
| Weak colour / contrast discipline | New trustworthy navy + fintech blue + calm emerald palette. Every text/surface pair mathematically verified at **WCAG AA (≥ 5.87:1) or AAA (≥ 7.98:1)** — e.g., `#0B1F3A` on `#FFFFFF` **16.52:1**, `#FFFFFF` on `#0B57D0` **6.39:1**, `#0F6B46` on `#FFFFFF` **6.54:1**. | **9** |
| 14–15 flat sidebar links per portal | **Lender (5):** *Home, Lend, Portfolio, Statements, Account*. **Borrower (4):** *Home, Loans, Pay, Account*. Secondary pages (Agreements, Limits, KYC, Documents, Eligibility, NOC, Notifications, Help, Settings) nest inside clean sub-tabs. | **8** |
| Lender home led with *"You can still lend"* & payments box | Hero strip leads with **Money received this month + big `Lend` CTA**, immediately followed by **5 KPI cards** (*Total lent, Outstanding, Interest earned, Returns % p.a., Received this month*) and **Needs action** (*pay-in due w/ T+1 countdown, agreements to sign w/ KFS*). Exposure cap moves to a subtle pill. | **1** |
| Cards-only marketplace without quick amounts | Added **List / Card toggle** with sortable columns (`Grade, Rate, Tenure, % Funded, Closes on, Lend`). Clicking `Lend` opens a drawer with **`₹500 / ₹1,000 / ₹5,000` chips**, live **₹50,000 per-borrower** & **overall cap** validation bars, KFS modal, and risk consent. | **2, 3** |
| 7-step borrower loan application | Reduced to **3 steps**: (1) *Amount, tenure & EMI date* with live EMI preview, (2) *Work, income & existing EMIs* (pre-filled badges; Deepvue identity/bank skipped), (3) *Review + other-platform P2P ₹ input + single-tick declarations* with full 5-declaration text in a pop-up. | **6** |
| Walls of prose on screens | Kept numbers and actions primary; moved explanations behind **`i` tooltip modals** and **`Learn more`** sheets. Regulatory consent remains **tick to accept, tap to read**. | **1–7** |
| Mobile ergonomics | Built **mobile-first** with a `360px` interactive frame toggle, fixed **bottom tab bar (4–5 icons)**, `≥ 44px` touch targets, and stacked cards where tables would crowd small screens. | **All** |
| Unclear KYC progress | Clean **Deepvue Identity Check** screen with interactive preview of all 7 real states (*Not started, Action needed, In progress, Under review, Verified, Failed, Expired*) and per-check status rows. | **7** |

---

## 3. Compliance & Engineering Notes (Must Keep)

- **Always kept in every portal screen:** Sandbox banner (`#FEF3C7` / `#5C3B00`, 9.06:1 AAA), RBI unregistered/risk disclaimer footer, interactive **EN / हिन्दी** switcher (English authoritative for legal text), **KFS pop-up before signing**, risk disclosures, and **Model A wording**.
- **Returns % p.a.:** Strictly labelled *"Annualised from actual cash flows · not assured"* — never "guaranteed" or "expected fixed".
- **One-tick declarations note (Step 3):** `src/lib/loan-request/declarations.ts` currently validates 5 individual boolean codes server-side (`missingDeclarations`). During implementation, either keep the single checkbox opening the 5-item modal with *"Accept all 5"* recording all 5 canonical codes with audit timestamps (subject to legal/compliance sign-off), or retain 5 checkboxes inside the modal sheet.
- **Fonts:** Mockup uses system-ui fallbacks matching **Anek Latin** (EN, tabular numerals) + **Noto Sans Devanagari** (HI).

---

## 4. Approval Checklist (Please Reply Before Any App Code Changes)

1. **Wordmark choice:** Option A (*Open Ledger* — recommended), Option B (*Peer Bridge*), or Option C (*Pure Wordmark*)?
2. **Colour palette & type:** Approve the navy/blue/emerald WCAG AA/AAA tokens?
3. **Navigation:** Approve Lender `5` sections and Borrower `4` sections?
4. **Marketplace default:** Default to **List view** or **Card view** on desktop?
5. **3-step loan application:** Approve *one-tick after reading full text modal* (recording all 5 declaration codes)?
6. **Ready to implement?** Once approved, we will implement these cleanly in `src/` without touching protected files or sandbox/Model A safeguards.
