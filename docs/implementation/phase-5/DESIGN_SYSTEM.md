# Design System & UI/UX Standards

**Design Framework:** Tailwind CSS 3.4  
**Design Principles:** UI/UX Pro Max, Unslop Anti-AI-Slop, High-Contrast Financial Typography  

---

## 1. Palette & Contrast Philosophy

The visual hierarchy is structured to reflect institutional fintech restraint, legibility, and audit transparency:

- **Primary Neutrals:** Slate (`slate-900`, `slate-800`, `slate-700`, `slate-500`, `slate-100`) providing calm, neutral structure without flashy gradients.
- **Brand Accent:** Controlled Indigo/Brand blue (`brand-500`, `brand-600`) for primary interactive actions and active navigation tabs.
- **Financial Status Indicators:**
  - `emerald-600` / `emerald-400`: Positive inflows, fully signed contracts, matched reconciliation batches.
  - `amber-600` / `amber-400`: Pending maker-checker tasks, sandbox mode notices, discrepancy flags.
  - `rose-600` / `rose-400`: Locked gates, dead-letter outbox alerts, failed debit bounces.
  - `blue-600` / `blue-400`: Manual marketplace selections, borrower applications.

---

## 2. Typography & Numerical Precision

- **Font Family:** System UI Sans-Serif with tabular figures for financial tables.
- **Paise to Rupee Formatting:** Financial amounts use monospace or tabular numbers formatted with standard Indian grouping:
  - Example: `₹1,50,000.00`
  - BigInt paise parsed cleanly without floating-point exponential representations.
- **Form Labels & Error Affordances:** Every input field has explicit label associations, clear placeholder constraints, and real-time validation badges.
