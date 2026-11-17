# LenDenClub Institutional Design System (LDC-IDS)

**Platform:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** 8.2 — Complete Frontend Design Audit, Design System & Platform-wide UI Alignment  
**Design Intelligence Source:** UI/UX Pro Max (`minimalism-and-swiss-style`, Banking/Traditional Finance tokens)  
**Date:** 17 November 2026  
**Status:** CANONICAL DESIGN SYSTEM SPECIFICATION  

---

## 1. Design Philosophy & Aesthetic Pillars

The LenDenClub Institutional Design System (LDC-IDS) is built specifically for a regulated Indian financial technology platform operating under the Reserve Bank of India NBFC-P2P regulatory framework. 

### Core Aesthetic Pillars:
1. **Institutional Trust & Restraint:** Emulate the quiet, understated authority of institutional banking systems (Bloomberg Terminal, Stripe Dashboard, BlackRock Aladdin) rather than consumer gamification.
2. **Swiss Minimalist Structure:** Clean geometric grids, high typographic clarity, structured whitespace, and functional layout hierarchy.
3. **Precision Financial Representation:** Standardized Indian currency notation (`₹1,50,000.00`), monospace tabular figures (`tabular-nums`), exact decimal alignment, and clear principal vs interest delineation.
4. **Zero Visual Slop:** Absolute prohibition of frivolous elements: no canvas-confetti, no purple/pink neon gradients, no heavy blurred drop shadows, no floating cards, and no cartoonish illustrations.
5. **Universal Accessibility (WCAG 2.2 AA):** Strict minimum contrast ratios ($\ge 4.5:1$ for text), visible `:focus-visible` rings on all interactive elements, semantic HTML, and responsive resilience down to 375px.

---

## 2. Color Palette & Semantic Tokens

### A. Primary & Neutral Brand Palette
```css
/* Deep Navy & Slate Neutral Hierarchy */
--slate-950: #020617; /* Deepest dark background */
--slate-900: #0F172A; /* Primary dark surface & light-mode text */
--slate-800: #1E293B; /* Card surface dark & table borders */
--slate-700: #334155; /* Secondary text dark / high-contrast borders */
--slate-600: #475569; /* Secondary text light mode */
--slate-500: #64748B; /* Muted caption text */
--slate-400: #94A3B8; /* Muted icons & disabled states */
--slate-300: #CBD5E1; /* Subdued borders light mode */
--slate-200: #E2E8F0; /* Primary divider & card borders light mode */
--slate-100: #F1F5F9; /* Table header & neutral badge background */
--slate-50:  #F8FAFC; /* Primary light background */
--white:     #FFFFFF; /* Pure card surface light mode */
```

### B. Functional Brand Accent (Controlled Mint / Emerald)
Used strictly for confirmed actions, active allocations, positive returns, and verified status.
```css
--brand-700: #047857; /* High-contrast text on light backgrounds */
--brand-600: #059669; /* Primary action button & active icons */
--brand-500: #10B981; /* Standard success indicator / badges */
--brand-50:  #ECFDF5; /* Success badge background light mode */
--brand-950: #022C22; /* Success badge background dark mode */
```

### C. Semantic Status Tokens
| Token Name | Hex Code | Light Mode Pairing | Dark Mode Pairing | Semantic Meaning |
|:---|:---:|:---|:---|:---|
| **Success** | `#059669` | `bg-emerald-50 text-emerald-800 border-emerald-200` | `bg-emerald-950/60 text-emerald-300 border-emerald-800` | Verified KYC, funded loan, completed repayment, healthy gate |
| **Warning / Sandbox** | `#D97706` | `bg-amber-50 text-amber-800 border-amber-200` | `bg-amber-950/60 text-amber-300 border-amber-800` | Sandbox simulation mode, pending approval, DPD 1–30 bucket |
| **Destructive / Error** | `#DC2626` | `bg-rose-50 text-rose-800 border-rose-200` | `bg-rose-950/60 text-rose-300 border-rose-800` | Rejected application, DPD 90+ default, overdue payment, failed reconciliation |
| **Information** | `#2563EB` | `bg-blue-50 text-blue-800 border-blue-200` | `bg-blue-950/60 text-blue-300 border-blue-800` | Statutory notice, regulatory guidance, underwriting notes |

---

## 3. Surface & Elevation Hierarchy

| Layer | Light Mode Surface | Dark Mode Surface | Border Treatment | Elevation Shadow |
|:---|:---|:---|:---|:---|
| **Canvas / Background** | `bg-slate-50` (`#F8FAFC`) | `bg-[#0B0F19]` (Obsidian Navy) | None | None |
| **Application Header** | `bg-white/95` (`#FFFFFF`) | `bg-[#0F172A]/95` (Deep Slate) | `border-b border-slate-200 dark:border-slate-800` | `shadow-xs` |
| **Sidebar Navigation** | `bg-white` (`#FFFFFF`) | `bg-[#0F172A]` (Deep Slate) | `border-r border-slate-200 dark:border-slate-800` | None |
| **Primary Cards / Panels** | `bg-white` (`#FFFFFF`) | `bg-[#111827]` (Card Slate) | `border border-slate-200 dark:border-slate-800` | `shadow-xs` |
| **Nested Sub-Panels / Wells** | `bg-slate-50` (`#F8FAFC`) | `bg-[#0B0F19]/60` | `border border-slate-200 dark:border-slate-800/80` | Inset or flat |
| **Modals / Drawers** | `bg-white` (`#FFFFFF`) | `bg-[#111827]` (Card Slate) | `border border-slate-200 dark:border-slate-700` | `shadow-lg` |

---

## 4. Typography System

The typography scale uses high-legibility sans-serif with monospace numbers for all financial figures.

```css
/* Typography Scale */
--text-display: 24px / 1.25;  /* font-bold tracking-tight: Major page titles */
--text-h1:      20px / 1.3;   /* font-bold tracking-tight: Primary section headers */
--text-h2:      16px / 1.35;  /* font-semibold: Card titles & subheaders */
--text-base:    14px / 1.5;   /* font-normal: Primary body text & table cells */
--text-sm:      13px / 1.45;  /* font-normal: Form labels, table captions */
--text-xs:      12px / 1.4;   /* font-medium: Helper text, secondary descriptions */
--text-micro:   11px / 1.35;  /* font-semibold uppercase tracking-wider: Badges & status pills */
--font-mono:    'JetBrains Mono', 'Fira Code', 'Courier New', monospace; /* Currency & IDs */
```

### Tabular Numbers Rule:
All monetary values, loan IDs, account numbers, CIBIL scores, and percentages must include `tabular-nums font-mono` to prevent vertical digit jitter.

---

## 5. Spacing, Borders & Radius Scale

```css
/* Strict 4px/8px Spacing Grid */
--space-1:  4px;   /* px-1, py-1 */
--space-2:  8px;   /* px-2, py-2 */
--space-3: 12px;   /* px-3, py-3 */
--space-4: 16px;   /* px-4, py-4 */
--space-5: 20px;   /* px-5, py-5 */
--space-6: 24px;   /* px-6, py-6 */
--space-8: 32px;   /* px-8, py-8 */

/* Standardized Radius Rules */
--radius-sm: 4px;   /* rounded: Checkboxes, tooltips */
--radius-md: 6px;   /* rounded-md: Small buttons, filter tags */
--radius-lg: 8px;   /* rounded-lg: Standard buttons, text inputs, table wrappers */
--radius-xl: 12px;  /* rounded-xl: Cards, information panels, modal containers */
--radius-pill: 9999px; /* rounded-full: Status badges, avatar pills */
```
*Note: `rounded-3xl` (24px) and `rounded-2xl` (16px) are formally deprecated across all components.*

---

## 6. Core Reusable Component Contracts

### A. Button Component (`Button.tsx`)
```tsx
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'destructive' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}
```
* **Focus ring:** `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900`

### B. Badge Component (`Badge.tsx`)
```tsx
interface BadgeProps {
  variant?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brand';
  size?: 'sm' | 'md';
  dot?: boolean;
  children: React.ReactNode;
}
```

### C. Input & Select Components (`Input.tsx`, `Select.tsx`)
- Includes `<label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">`
- Includes `<p id="{id}-help" className="text-[11px] text-slate-500 mt-1">`
- Includes `<p id="{id}-error" role="alert" className="text-[11px] font-semibold text-rose-500 mt-1">`
- Binds `aria-describedby` when helper or error text exists.

### D. Modal Component (`Modal.tsx`)
- Standardized backdrop: `fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs`
- Focus trap and Escape key listener.
- Standardized header with accessible title and close button (`aria-label="Close dialog"`).

### E. DataTable Component (`DataTable.tsx`)
- Clean header: `<th scope="col" className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">`
- Clean rows: `<tr className="border-b border-slate-100 dark:border-slate-800/80 hover:bg-slate-50/50 dark:hover:bg-slate-800/40">`
- Right-aligned numeric / currency columns.

### F. MoneyDisplay Component (`MoneyDisplay.tsx`)
- Formats paise to Indian Rupee with comma groupings: `₹1,50,000.00`.
- Renders with `tabular-nums font-mono`.

---

## 7. Accessibility & Interaction Specifications (WCAG 2.2 AA)

1. **Text Contrast:** Guaranteed minimum 4.5:1 ratio for body text, 3:1 for large headers and graphical boundaries.
2. **Keyboard Navigation:** Every interactive element has `tabIndex={0}`, visible focus ring, and `Enter`/`Space` handlers.
3. **Screen Readers:** All icon-only buttons carry descriptive `aria-label`. Live notifications use `role="status"` and `aria-live="polite"`.
4. **Motion Preferences:** All transitions check `@media (prefers-reduced-motion: reduce)`.
5. **Mobile Viewport Compatibility:** Tested and verified at 375px, 768px, 1024px, and 1440px with zero horizontal scroll and minimum 40px touch targets.
