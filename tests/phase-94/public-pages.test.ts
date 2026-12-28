// Phase 94 — public information pages, error pages, robots and sitemap, and the published score method checked against
// the rule engine that really works the score out.
import * as fs from 'fs';
import * as path from 'path';
import { ABOUT_SECTIONS } from '../../src/lib/public/about';
import { COMPLAINT_STEPS, ESCALATE_SECTION, FRAUD_SECTION } from '../../src/lib/public/contact';
import { allPairs, DRAFT_NOTICE, type Bi } from '../../src/lib/public/content';
import { FAIR_PRACTICES } from '../../src/lib/public/fair-practices';
import { AFTER_SCORE, BEFORE_SCORE, NOT_A_BUREAU_SCORE, policyChecks } from '../../src/lib/public/how-we-assess';
import { PRIVATE_PREFIXES, PUBLIC_PAGES, publicMetadata } from '../../src/lib/public/pages';
import { PRIVACY } from '../../src/lib/public/privacy';
import { gradeRows, SCORE_MAX, SCORE_PARTS, SCORE_START } from '../../src/lib/public/score-method';
import { TERMS } from '../../src/lib/public/terms';
import { PRIVACY as PRIVACY_DOC } from '../../src/lib/public/privacy';
import { priceForScore } from '../../src/lib/pricing/draft-pricing-policy';
import { UnderwritingRuleEngine } from '../../src/lib/underwriting/rule-engine';
import { UnderwritingService } from '../../src/lib/underwriting/service';
import { errorReference } from '../../src/components/public/RouteError';
import { progressOf } from '../../src/lib/borrower/request-progress';
import { PHRASES_HI } from '../../src/lib/i18n/phrases-hi';
import robots from '../../src/app/robots';
import sitemap from '../../src/app/sitemap';

const ROOT = path.join(__dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

export async function runPhase94PublicPagesTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=== Phase 94: public pages, error pages and the published score method ===\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`${name}: ${JSON.stringify(detail ?? '').slice(0, 400)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- 1. The published score is the real one ------------------------------------------------------------------
  const policy = await UnderwritingService.getPolicy();
  const score = (o: { income?: bigint; share?: number; left?: bigint; months?: number; kyc?: boolean; bank?: boolean; checked?: boolean }) =>
    UnderwritingRuleEngine.evaluate({
      profile: { netMonthlyIncomePaise: o.income ?? 1n, employmentDurationMonths: o.months ?? 0, employmentType: 'SALARIED', monthlyHouseholdExpensesPaise: 1n,
        incomeVerificationStatus: o.checked ? 'DOCUMENT_VERIFIED' : 'SELF_DECLARED', p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER' } as any,
      affordability: { dtiRatioBps: 0, postLoanDtiRatioBps: o.share ?? 9999, postLoanDisposableIncomePaise: o.left ?? 0n } as any,
      policy, requestedAmountPaise: 1000000n, requestedTenureMonths: 12, kycVerified: Boolean(o.kyc), bankVerified: Boolean(o.bank),
    }).internalScore;
  const floor = score({}); // 300 + 40 for an income of one paisa
  const wrong: string[] = [];
  const num = (s: string) => Number((/([\d,]+)/.exec(s)?.[1] || '').replace(/,/g, ''));
  for (const part of SCORE_PARTS) {
    part.steps.forEach((st, i) => {
      const w = st.when.en;
      const say = (got: number, where: string) => { if (got !== st.points) wrong.push(`${part.id} "${w}" ${where}: page ${st.points}, engine ${got}`); };
      if (part.id === 'income') {
        const at = w.startsWith('Less') ? BigInt(num(w)) * 100n - 1n : BigInt(num(w)) * 100n;
        say(score({ income: at }) - (floor - 40), 'at the edge');
      } else if (part.id === 'share') {
        say(score({ share: w.startsWith('More') ? num(w) * 100 + 1 : num(w) * 100 }) - floor, 'at the edge');
      } else if (part.id === 'left') {
        say(score({ left: w === 'Nothing left' ? 0n : w.startsWith('Less') ? BigInt(num(w)) * 100n - 1n : BigInt(num(w)) * 100n }) - floor, 'at the edge');
      } else if (part.id === 'work') {
        const months = num(w) * (/year/.test(w) ? 12 : 1);
        say(score({ months: w.startsWith('Less') ? months - 1 : months }) - floor, 'at the edge');
      } else {
        say(score([{ kyc: true }, { bank: true }, { checked: true }][i]) - floor, 'when done');
      }
    });
  }
  check('94.1 every point on /how-we-assess is what the rule engine gives, at every boundary', wrong.length === 0 && SCORE_PARTS.length === 5, wrong);
  const best = score({ income: 100000000n, share: 0, left: 100000000n, months: 120, kyc: true, bank: true, checked: true });
  check('94.2 the published start and highest score are the engine\u2019s', floor - 40 === SCORE_START && best === SCORE_MAX, { floor, best });
  const g = gradeRows();
  const bad = g.flatMap((r) => (r.scores.en.match(/\d+/g) || []).map(Number).filter((n) => priceForScore(n).grade !== `GRADE_${r.grade}` || `${(priceForScore(n).interestRateBps / 100).toFixed(2)}%` !== r.ratePct));
  check('94.3 grades, score ranges and rates are the pricing policy\u2019s, with no gap between grades', bad.length === 0 && g.map((r) => r.grade).join('') === 'ABCD', { g, bad });
  const checks = policyChecks(policy).map((x) => x.en).join(' ');
  check('94.4 the limits shown come from the policy in force', checks.includes('₹25,000') && checks.includes('6 months') && checks.includes('50%') && checks.includes('60%') && checks.includes('₹5,000'), checks);
  const assess = [NOT_A_BUREAU_SCORE, ...allPairs([...BEFORE_SCORE, ...AFTER_SCORE])].map((b) => b.en).join(' ');
  check('94.5 the page says it is not a bureau score, that bureau data is not used, and how income is declared or checked',
    /not a credit bureau score/.test(assess) && /not a member of a credit bureau/.test(assess) && /two members of staff/.test(assess) && /declared, not checked/.test(assess));

  // ---- 2. The words --------------------------------------------------------------------------------------------
  const docs = [TERMS, PRIVACY, FAIR_PRACTICES];
  const pairs: Bi[] = [...docs.flatMap((d) => [d.title, d.intro, ...allPairs(d.sections)]), DRAFT_NOTICE, NOT_A_BUREAU_SCORE,
    ...allPairs([...ABOUT_SECTIONS, ...BEFORE_SCORE, ...AFTER_SCORE, ...COMPLAINT_STEPS, ESCALATE_SECTION, FRAUD_SECTION]), ...policyChecks(policy),
    ...SCORE_PARTS.flatMap((x) => [x.title, ...x.steps.map((s) => s.when)]), ...g.flatMap((r) => [r.scores, r.meaning])];
  const numbers = (s: string) => [...new Set((s.match(/\d[\d,.]*/g) || []).map((n) => n.replace(/[,.]+$/, '')))];
  const mism = pairs.filter((x) => !x.hi || (/[a-z]{3}/i.test(x.en) && !/[\u0900-\u097F]/.test(x.hi)) || numbers(x.en).some((n) => !x.hi.includes(n)));
  check('94.6 every sentence has Hindi, with the same numbers and dates', mism.length === 0 && pairs.length > 150, mism.slice(0, 3));
  const all = pairs.map((x) => x.en).join('\n');
  check('94.7 no page claims a registration, an approval, an assured return or a live service',
    !/RBI[- ](registered|approved|licen[cs]ed)|guaranteed return|expected return|earn up to|risk[- ]free/i.test(all) && /not registered with the Reserve Bank of India/.test(all) && /We do not have one/.test(all), null);
  check('94.8 legal pages are marked as drafts with the version recorded at sign-up and a date', docs.every((d) => d.version === 'v1.0' && /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    && DRAFT_NOTICE.en === 'Draft: awaiting Board and legal approval' && read('src/components/public/PublicText.tsx').includes('DRAFT_NOTICE'));
  const privacy = allPairs(PRIVACY_DOC.sections).map((x) => x.en).join(' ');
  check('94.9 the privacy notice covers what, why, who, how long, rights and how to ask', ['collect', 'why', 'who', 'how-long', 'rights', 'complain'].every((id) => PRIVACY.sections.some((s) => s.id === id))
    && /masked PAN, city and state/.test(privacy) && /5 years/.test(privacy) && /full Aadhaar number is never stored/.test(privacy));

  // ---- 3. Links, robots and sitemap ---------------------------------------------------------------------------
  const missing = PUBLIC_PAGES.filter((x) => !fs.existsSync(path.join(ROOT, 'src/app', x.path === '/' ? 'page.tsx' : `${x.path.slice(1)}/page.tsx`))).map((x) => x.path);
  check('94.10 every public page exists and has a title, a description and Hindi for its footer link', missing.length === 0 && PUBLIC_PAGES.every((x) => x.title && x.description.length > 40 && x.description.length < 170 && (!x.footer || PHRASES_HI[x.footer])), missing);
  check('94.11 the footer lists the pages; sign-up links the Terms and the Privacy notice; the help centre links them too',
    read('src/components/layout/Footer.tsx').includes('PUBLIC_PAGES') && /href="\/terms"/.test(read('src/components/onboarding/CustomerOnboardingFlow.tsx')) && /href="\/privacy"/.test(read('src/components/onboarding/CustomerOnboardingFlow.tsx'))
    && read('src/app/help/page.tsx').includes('<PublicLinks') && read('src/components/layout/Footer.tsx').includes('{RBI_CAVEAT}') && read('src/components/layout/Footer.tsx').includes('{company ? registeredNameLine(company) : REGISTERED_NAME_LINE}'));
  const before = process.env.FINANCIAL_ENVIRONMENT;
  try {
    process.env.FINANCIAL_ENVIRONMENT = 'sandbox';
    const sb = robots();
    const sbMeta = publicMetadata('/terms');
    process.env.FINANCIAL_ENVIRONMENT = 'production';
    const live = robots();
    const liveRule = Array.isArray(live.rules) ? live.rules[0] : live.rules;
    check('94.12 a sandbox tells search engines to stay out of everything', ((Array.isArray(sb.rules) ? sb.rules[0] : sb.rules).disallow as string[]).includes('/') && !(Array.isArray(sb.rules) ? sb.rules[0] : sb.rules).allow && !sb.sitemap && (sbMeta.robots as any)?.index === false, sb);
    check('94.13 otherwise only signed-in areas and the API are closed', PUBLIC_PAGES.every((x) => (liveRule.allow as string[]).includes(x.path)) && !(liveRule.disallow as string[]).includes('/') && ['/admin', '/borrower', '/lender', '/agreements', '/api'].every((x) => (liveRule.disallow as string[]).includes(`${x}/`) && (liveRule.disallow as string[]).includes(`${x}$`)) && /\/sitemap\.xml$/.test(String(live.sitemap)) && publicMetadata('/terms').robots === undefined, live);
  } finally {
    if (before === undefined) delete process.env.FINANCIAL_ENVIRONMENT; else process.env.FINANCIAL_ENVIRONMENT = before;
  }
  const urls = sitemap().map((x) => new URL(x.url).pathname);
  check('94.14 the sitemap has the public pages and nothing that needs a sign-in', urls.length === PUBLIC_PAGES.length + 1 && !urls.some((u) => PRIVATE_PREFIXES.some((p) => u === p || u.startsWith(`${p}/`))), urls);

  // ---- 4. Error pages -----------------------------------------------------------------------------------------
  const errorFiles = ['src/app/error.tsx', 'src/app/global-error.tsx', 'src/app/borrower/error.tsx', 'src/app/lender/error.tsx', 'src/app/admin/error.tsx', 'src/components/public/RouteError.tsx', 'src/components/public/PageProblem.tsx'];
  check('94.15 error pages never show the error itself, only a reference', errorFiles.every((f) => !/\.message|\.stack|String\(error\)|\{error\}(?! )/.test(read(f).replace(/error=\{error\}/g, ''))), errorFiles.filter((f) => /\.message|\.stack/.test(read(f))));
  check('94.16 the reference is only shown when it is one', errorReference({ digest: '1234567890' }) === '1234567890' && errorReference({ digest: '<script>' }) === null && errorReference(new Error('secret detail')) === null && errorReference(null) === null);
  check('94.17 a missing page has a way back and is not indexed', /robots: \{ index: false/.test(read('src/app/not-found.tsx')) && /homeHref = '\/'/.test(read('src/components/public/PageProblem.tsx')));

  // ---- 5. Borrower home ----------------------------------------------------------------------------------------
  const at = (o: Parameters<typeof progressOf>[0]) => `${progressOf(o).step}:${progressOf(o).stage}`;
  const approved = 'APPROVED_FOR_NEXT_STAGE';
  check('94.18 the application tracker follows the loan past approval',
    at({ status: 'DRAFT' }) === 'DRAFT:0' && at({ status: 'UNDER_OPERATIONS_REVIEW' }) === 'REVIEW:1' && at({ status: approved }) === 'APPROVED:2'
    && at({ status: approved, listing_status: 'ACTIVE' }) === 'OPEN_TO_LENDERS:2' && at({ status: approved, listing_status: 'FULLY_FUNDED' }) === 'FULLY_FUNDED:2'
    && at({ status: approved, listing_status: 'FULLY_FUNDED', agreement_status: 'PARTIAL_ACCEPTANCE' }) === 'AGREEMENT:2'
    && at({ status: approved, listing_status: 'FULLY_FUNDED', agreement_status: 'DISBURSED', paid_out: true }) === 'PAID_OUT:4'
    && at({ status: approved, agreement_status: 'DISBURSED', paid_out: true, closed: true }) === 'REPAID:4'
    && at({ status: 'REJECTED' }) === 'NOT_APPROVED:null' && at({ status: approved, listing_status: 'EXPIRED' }) === 'NOT_FUNDED:null');
  check('94.19 the borrower home no longer says "You pick every loan"', !/You pick every loan/.test(read('src/app/borrower/page.tsx')) && /Each lender decides for themselves/.test(read('src/app/borrower/page.tsx')));

  console.log(`\n  Phase 94 public pages: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
