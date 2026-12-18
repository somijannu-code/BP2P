// Phase 71: draft pricing policy, no invented rates/APR markup, no preview bypass, honest labels.
import * as fs from 'fs';
import * as path from 'path';
import { priceForScore, aprBpsFor, PRICING_POLICY_VERSION, PRICING_POLICY_STATUS, DRAFT_RATE_RANGE_BPS } from '../../src/lib/pricing/draft-pricing-policy';
import { kycPilotState } from '../../src/lib/infra/provider-status';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase71RatesLabelsTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 71: draft pricing, real rates and honest labels');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`71R ${name}: ${JSON.stringify(detail ?? '').slice(0, 200)}`); console.log(`  ✗ ${name}`); }
  };

  check('71R.1 pricing policy is versioned and marked draft pending board approval',
    PRICING_POLICY_VERSION === 'BANKSCART_PRICING_DRAFT_2026_12' && PRICING_POLICY_STATUS === 'DRAFT_PENDING_BOARD_APPROVAL');
  const a = priceForScore(900), b = priceForScore(760), c = priceForScore(700), d = priceForScore(100);
  check('71R.2 grade bands map to the policy grid',
    a.grade === 'GRADE_A' && a.interestRateBps === 1350 && b.grade === 'GRADE_B' && c.grade === 'GRADE_C' && d.grade === 'GRADE_D' && d.interestRateBps === 2500,
    { a, b, c, d });
  check('71R.3 rate range comes from the grid', DRAFT_RATE_RANGE_BPS.min === 1350 && DRAFT_RATE_RANGE_BPS.max === 2500);
  const apr = aprBpsFor(10000000n, 1650, 12);
  check('71R.4 APR comes from fees (>= rate, not a fixed +200 bps)', apr >= 1650 && apr !== 1850, { apr });

  const svc = read('src/lib/marketplace/service.ts');
  check('71R.5 marketplace service uses the policy, no inline grid or +200 markup',
    /priceForScore\(/.test(svc) && !/indicativeInterestRateBps \+ 200/.test(svc) && !/internalScore >= 850/.test(svc));
  check('71R.6 no preview-token bypass for test_/dummy_/preview_ tokens',
    !/startsWith\('test_'\)|startsWith\('dummy_'\)|startsWith\('preview_'\)|direct_preview/.test(svc));

  const card = read('src/components/borrower/BorrowerComponents.tsx');
  check('71R.7 loan summary has no default 13.5% rate', !/interestRateBps = 1350/.test(card) && /Set when approved/.test(card));
  const app = read('src/app/borrower/applications/[applicationId]/page.tsx');
  check('71R.8 application page passes the listing rate', /interestRateBps=\{listing\?\.interestRateBps\}/.test(app));
  const apply = read('src/app/borrower/apply/page.tsx');
  check('71R.9 apply page shows the draft range, not a fixed 14.5%', !/14\.5% a year/.test(apply) && /DRAFT_RATE_RANGE_BPS/.test(apply));

  const vd = read('src/components/onboarding/VerificationDashboard.tsx');
  const ov = read('src/app/api/v1/onboarding/verification/overview/route.ts');
  check('71R.10 test presets only when checks are simulated',
    /showTestPresets &&/.test(vd) && /liveChecksActive === false/.test(vd) && /liveChecksActive/.test(ov));

  const la = read('src/lib/lender/lender-auth.ts');
  check('71R.11 no invented "Institutional Lender" name or internal email', !/'Institutional Lender'/.test(la) && /email: row\.email \|\| '',/.test(la));
  const prof = read('src/app/api/v1/lender/profile/route.ts');
  check('71R.12 lender profile falls back to the passed bank check', /bank_verification_requests/.test(prof) && /penny_drop_status = 'SUCCESS'/.test(prof));

  const kyc = read('src/app/api/v1/admin/kyc/route.ts');
  check('71R.13 staff KYC notice no longer claims NOT_INTEGRATED', !/NOT_INTEGRATED in local sandbox/.test(kyc) && /kycPilotState\(\)/.test(kyc));
  const live = kycPilotState({ KYC_PROVIDER: 'deepvue', APP_ENV: 'staging', FINANCIAL_ENVIRONMENT: 'sandbox', PROVIDER_PILOT_ACK: 'all-participants-live-kyc', PROVIDER_PILOT_EMAIL_DOMAINS: '*', DEEPVUE_CLIENT_ID: 'x', DEEPVUE_CLIENT_SECRET: 'y' } as any);
  const off = kycPilotState({ FINANCIAL_ENVIRONMENT: 'sandbox' } as any);
  check('71R.14 provider status reflects the Deepvue pilot', live.live === true && live.testersOnly === false && off.live === false, { live, off });

  const mk = read('src/app/lender/marketplace/page.tsx');
  check('71R.15 unverified lender is sent to the identity check instead of funding', /Finish your identity check to fund loans/.test(mk) && /useLenderKycVerified/.test(mk));
  const settings = read('src/app/lender/settings/page.tsx');
  check('71R.16 lender consent buttons send the real purpose code', /handleConsentAction\(p\.purposeCode/.test(settings) && !/p\.purpose_code/.test(settings));

  return { passed, failed: errors.length, errors };
}
