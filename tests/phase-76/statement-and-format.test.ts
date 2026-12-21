// Phase 76: statement panel loading state, one rupee formatter for customer screens, and
// Hindi coverage guards for the borrower and lender portals.
import fs from 'fs';
import path from 'path';
import { formatInr, formatInrFromPaise } from '../../src/lib/ui/format';
import { financialYearOf, splitPayment } from '../../src/lib/borrower/statement';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
const walk = (d: string): string[] => fs.readdirSync(path.join(process.cwd(), d), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.tsx') ? [path.join(d, e.name)] : []));

export async function runPhase76Tests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 76: statement panel, rupee formatting, Hindi coverage');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`76 ${name}: ${JSON.stringify(detail ?? '').slice(0, 240)}`); console.log(`  ✗ ${name}`); }
  };
  try {
    // ---- 1. Statement and interest paid -----------------------------------------------------------
    const panel = read('src/components/borrower/LoanCoolingOffAndStatement.tsx');
    check('76.1 the statement panel shows a loading state, never "no EMIs paid", until the statement arrives',
      /const \[fyLoaded, setFyLoaded\] = useState<boolean \| null>\(null\)/.test(panel)
      && /fyLoaded === null \?[\s\S]{0,120}stmt\.loading/.test(panel)
      && panel.indexOf("t('stmt.loading')") < panel.indexOf("t('stmt.none')"));
    check('76.2 a failed statement load says so instead of showing an empty year table', /fyLoaded === false \?[\s\S]{0,160}stmt\.loadFailed/.test(panel));
    const stmt = read('src/lib/borrower/statement.ts');
    check('76.3 interest paid is attributed by the date the payment was received, not the EMI due date',
      /const date = indiaDate\(p\.received_on\)!;[\s\S]{0,260}financialYearOf\(date\)/.test(stmt) && !/financialYearOf\([^)]*due_date/.test(stmt));
    check('76.4 an EMI due 17 Jan 2027 but paid 18 Dec 2026 counts in FY 2026-27', financialYearOf('2026-12-18') === '2026-27' && financialYearOf('2027-04-01') === '2027-28' && financialYearOf('2027-03-31') === '2026-27');
    const sp = splitPayment(BigInt(358208), BigInt(45000), BigInt(358208));
    check('76.5 a full EMI splits into its scheduled interest and principal', sp.interestPaise === BigInt(45000) && sp.principalPaise === BigInt(313208), { i: String(sp.interestPaise), p: String(sp.principalPaise) });

    // ---- 2. One rupee formatter ----------------------------------------------------------------------
    check('76.6 paise always show as two decimals', formatInr(10112.5) === '₹10,112.50' && formatInr(343.1) === '₹343.10' && formatInr(3582.08) === '₹3,582.08');
    check('76.7 whole rupees show no decimals unless asked, Indian grouping', formatInr(450) === '₹450' && formatInr(450, { always: true }) === '₹450.00' && formatInr(1000000) === '₹10,00,000');
    check('76.8 from paise, and bad input is safe', formatInrFromPaise('358208') === '₹3,582.08' && formatInrFromPaise(BigInt(1011250)) === '₹10,112.50' && formatInrFromPaise(null) === '₹0' && formatInr('x') === '₹0');
    const customer = ['src/app/borrower', 'src/app/lender', 'src/components/borrower', 'src/components/lender'].flatMap(walk);
    const adHoc = customer.filter((f) => /₹\{[^}]*\.toLocaleString\(['"]en-IN['"]\)\}|`₹\$\{[^}]*\.toLocaleString\(['"]en-IN['"]\)\}/.test(read(f)));
    check('76.9 no customer screen builds "₹" + toLocaleString by hand', adHoc.length === 0, adHoc);
    const dropsPaise = customer.filter((f) => /const (rupees|inr) = \([^)]*\) => (?:`₹\$\{)?formatRupees\(/.test(read(f)));
    check('76.10 EMI, pay-in, payout and listing panels no longer round paise away (formatRupees without decimals)', dropsPaise.length === 0, dropsPaise);
    const schedule = read('src/app/borrower/loans/[loanId]/page.tsx');
    check('76.11 the EMI schedule table always shows two decimals so rows line up', (schedule.match(/formatInr\([pit]Rupees, \{ always: true \}\)/g) || []).length === 3);

    // ---- 3. Hindi coverage guards ------------------------------------------------------------------
    const pages = [
      'src/app/borrower/page.tsx', 'src/app/borrower/apply/page.tsx', 'src/app/borrower/applications/page.tsx', 'src/app/borrower/applications/[applicationId]/page.tsx',
      'src/app/borrower/loans/page.tsx', 'src/app/borrower/loans/[loanId]/page.tsx', 'src/app/borrower/repayments/page.tsx', 'src/app/borrower/offers/page.tsx',
      'src/app/borrower/agreements/page.tsx', 'src/app/borrower/notifications/page.tsx', 'src/app/borrower/documents/page.tsx', 'src/app/borrower/profile/page.tsx',
      'src/app/borrower/settings/page.tsx', 'src/app/borrower/support/page.tsx', 'src/app/lender/page.tsx', 'src/app/lender/marketplace/page.tsx',
      'src/app/lender/marketplace/[id]/page.tsx', 'src/app/lender/commitments/page.tsx', 'src/app/lender/investments/page.tsx', 'src/app/lender/transactions/page.tsx',
      'src/app/lender/transactions/interest-certificate/page.tsx', 'src/app/lender/limits/page.tsx', 'src/app/lender/settings/page.tsx', 'src/app/lender/support/page.tsx',
    ];
    // A plain English text node between JSX tags (two or more words, starting with a capital letter) is a missed translation.
    const plain = /(?<=[A-Za-z0-9"'}/])>\s*([A-Z][a-z]+(?: [A-Za-z][a-z]*){1,}[.?!]?)\s*</g;
    const missed: string[] = [];
    for (const f of pages) for (const m of read(f).matchAll(plain)) missed.push(`${f}: ${m[1]}`);
    check('76.12 main customer pages have no hard-coded English headings or labels outside tp()', missed.length === 0, missed.slice(0, 8));
    const hookless = pages.filter((f) => /\btpv?\(/.test(read(f)) && !/useI18n\(\)/.test(read(f)));
    check('76.13 every page that translates phrases reads the language from useI18n()', hookless.length === 0, hookless);
    const crumbs = read('src/components/borrower/BorrowerComponents.tsx') + read('src/components/lender/LenderComponents.tsx');
    check('76.14 shared portal headers translate breadcrumbs and the Home link', /\{tp\('Home'\)\}/.test(crumbs) && /aria-label=\{tp\('Breadcrumb'\)\}/.test(crumbs));
    const loans = read('src/app/borrower/loans/page.tsx');
    check('76.15 the live-reported My loans labels are translated', ["'Active loans'", "'Still to repay'", "'Repaid so far'", "'Overdue loans'", "'View loan'", "'Pay EMI'"].every((k) => loans.includes(`tp(${k})`)));
    const legalUsers = ['src/components/lender/LenderCommitmentWorkflowModal.tsx', 'src/components/onboarding/CustomerOnboardingFlow.tsx'].map(read).join('\n');
    check('76.16 lender declarations keep English and add a Hindi convenience translation (LegalPhrase)', /<LegalPhrase text=\{'/.test(legalUsers));
  } catch (e: any) {
    errors.push(`76 UNEXPECTED: ${String(e?.stack || e).slice(0, 300)}`);
    console.log(`  ✗ unexpected error: ${String(e?.message || e)}`);
  }
  return { passed, failed: errors.length, errors };
}
