// Phase 76: statement panel loading state, one rupee formatter for customer screens, and
// Hindi coverage guards for the borrower and lender portals.
import fs from 'fs';
import path from 'path';
import { formatInr, formatInrFromPaise } from '../../src/lib/ui/format';
import { financialYearOf, splitPayment } from '../../src/lib/borrower/statement';
import { friendlyErrorMessage, errorTextInUiLang } from '../../src/lib/ui/friendly-error';
import { setUiLang } from '../../src/lib/i18n/current';
import { ERROR_CODES_HI } from '../../src/lib/i18n/error-codes-hi';
import { apiError } from '../../src/lib/client/api-error';
import { LEGAL_PHRASES_HI, PHRASES_HI } from '../../src/lib/i18n/phrases-hi';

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
    // ---- 4. Phase 77: errors in the customer's language -------------------------------------------
    const g = globalThis as any; const hadWindow = 'window' in g; if (!hadWindow) g.window = {};
    try {
      const e1 = apiError({ error: 'Sign the KFS first.', code: 'KFS_ACKNOWLEDGEMENT_REQUIRED' }, 'fallback');
      check('76.17 apiError keeps the server text as the message and the API code', e1.message === 'Sign the KFS first.' && e1.code === 'KFS_ACKNOWLEDGEMENT_REQUIRED' && apiError({}, 'Fallback text.').message === 'Fallback text.');
      setUiLang('en');
      check('76.18 in English, errors read exactly as before', friendlyErrorMessage(e1) === 'Sign the KFS first.' && errorTextInUiLang(new Error('Plain server text.')) === 'Plain server text.' && friendlyErrorMessage(new Error('HTTP 429: x')) === 'Too many attempts. Wait a minute and try again.');
      setUiLang('hi');
      check('76.19 in Hindi, a known API code shows its Hindi message', friendlyErrorMessage(e1) === ERROR_CODES_HI.KFS_ACKNOWLEDGEMENT_REQUIRED && errorTextInUiLang(e1) === ERROR_CODES_HI.KFS_ACKNOWLEDGEMENT_REQUIRED);
      check('76.20 in Hindi, CODE: prefixes, HTTP statuses and fallbacks are translated; unknown server text stays as sent',
        friendlyErrorMessage(new Error('RATE_LIMITED: slow down')) === ERROR_CODES_HI.RATE_LIMITED
        && friendlyErrorMessage(new Error('HTTP 400: Failed to load lender dashboard.')) === PHRASES_HI['Failed to load lender dashboard.']
        && friendlyErrorMessage(null, 'Couldn\'t load your loans. Please try again.') === PHRASES_HI["Couldn't load your loans. Please try again."]
        && friendlyErrorMessage(new Error('Some brand-new server sentence.')) === 'Some brand-new server sentence.');
    } finally { setUiLang('en'); if (!hadWindow) delete g.window; }
    const DEVA = /[\u0900-\u097F]/;
    check('76.21 every customer error code has a Devanagari message', Object.keys(ERROR_CODES_HI).length >= 50 && Object.values(ERROR_CODES_HI).every((v) => DEVA.test(v))
      && ['KFS_ACKNOWLEDGEMENT_REQUIRED', 'KFS_CHANGED', 'CSRF_VALIDATION_FAILED', 'RATE_LIMITED', 'AUTH_REQUIRED', 'STATUTORY_CAP_EXCEEDED', 'KYC_PENDING', 'LISTING_NOT_FOUND', 'VALIDATION_ERROR'].every((c) => !!ERROR_CODES_HI[c]));
    const customerDirs = ['src/app/borrower', 'src/app/lender', 'src/components/borrower', 'src/components/lender', 'src/components/onboarding'];
    const throwers = customerDirs.flatMap(walk).filter((f) => /throw new Error\(\s*[A-Za-z_][\w.]*\??\.error\s*(\|\||\?\?)/.test(read(f)));
    check('76.22 customer screens keep the API error code when they raise a server error (apiError)', throwers.length === 0, throwers);
    const rawMsg = customerDirs.flatMap(walk).filter((f) => /set\w+\(\s*(err|e)\.message\b/.test(read(f)));
    check('76.23 customer screens show error text through the language-aware helpers', rawMsg.length === 0, rawMsg);
    const inv = read('src/app/lender/investments/page.tsx');
    check('76.24 lender My loans status line and NPA sentence are translated', /statusText\(l, tpv\)/.test(inv) && /tpv\('NPA · \{n\} days overdue'/.test(inv) && /tpv\('A loan is an NPA/.test(inv)
      && !!PHRASES_HI['{n} days overdue'] && !!PHRASES_HI['Written off · loss {loss} after {rec} recovered']);
    check('76.25 Money reads "Rupees" to screen readers in the portal language', /<SrRupees \/>/.test(read('src/components/ui/Money.tsx')) && /tp\('Rupees'\)/.test(read('src/components/ui/SrRupees.tsx')) && !!PHRASES_HI['Rupees']);
    const lone = customerDirs.flatMap(walk).flatMap((f) => read(f).split('\n').map((l, i, a) => ({ f, i, l, prev: a[i - 1] || '' })))
      .filter(({ l, prev }) => /^\s*[A-Z][A-Za-z,'’ -]{2,}[A-Za-z.!?]\s*$/.test(l) && /<(button|a|span|p|h[1-6]|Link|li|label|th|td|option)[^>]*>\s*$/.test(prev))
      .map(({ f, i, l }) => `${f}:${i + 1}: ${l.trim()}`);
    check('76.26 no bare English text sits directly inside buttons, links, headings or labels on customer screens', lone.length === 0, lone.slice(0, 8));
    // Whole lines of sentence text (paragraph bodies, labels with symbols) left outside t()/tp()/LegalPhrase.
    const bareText = [...customerDirs, 'src/components/compliance', 'src/components/notifications'].flatMap(walk)
      .flatMap((f) => read(f).split('\n').map((l, i) => ({ f, i, l: l.trim() })))
      .filter(({ l }) => /^[A-Z][A-Za-z'’,.:;!?()&%₹\-–— ]{3,}$/.test(l) && /\s/.test(l) && /[a-z]/.test(l)
        && !/^(import|export|const|let|return|case|if|type|interface|function)\b/.test(l) && !/^[A-Z][A-Z0-9_]*:\s/.test(l))
      .map(({ f, i, l }) => `${f}:${i + 1}: ${l}`);
    check('76.27 no whole lines of untranslated English text on customer screens', bareText.length === 0, bareText.slice(0, 8));
    const wrapped = ["Bankscart is a technology platform. Individual lenders review your request and each decides whether to fund it. We do not guarantee that your loan will be funded, we do not lend our own money, and we do not pool lenders' money or offer any credit guarantee."];
    check('76.28 the platform disclaimer on the application stays English-authoritative with a Hindi translation', wrapped.every((t) => !!LEGAL_PHRASES_HI[t]) && /<LegalPhrase text=\{"Bankscart is a technology platform\./.test(read('src/app/borrower/apply/page.tsx')));
  } catch (e: any) {
    errors.push(`76 UNEXPECTED: ${String(e?.stack || e).slice(0, 300)}`);
    console.log(`  ✗ unexpected error: ${String(e?.message || e)}`);
  }
  return { passed, failed: errors.length, errors };
}
