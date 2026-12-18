// Phase 71: no invented values (source guards). Missing data is reported, never filled in.
import * as fs from 'fs';
import * as path from 'path';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase71NoInventedValuesTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 71: no invented values');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); } else { errors.push(`71 ${name}`); console.log(`  ✗ ${name}`); }
  };

  const engine = read('src/lib/underwriting/engine.ts');
  check('71.1 underwriting never defaults a bureau score (no ?? 720 / : 720)', !/:\s*720\b|\?\?\s*720\b|\|\|\s*720\b/.test(engine));
  check('71.2 missing bureau score or obligations route to manual review', /!bureauChecked \|\| !obligationsKnown/.test(engine) && /Credit report not checked/.test(engine));
  check('71.3 affordability rate is labelled a policy assumption', /AFFORDABILITY_STRESS_RATE_BPS/.test(engine) && /Policy assumption/.test(engine));

  const lenderRoute = read('src/app/api/v1/onboarding/lender/route.ts');
  check('71.4 lender onboarding invents no occupation, source of funds, amount or net worth',
    !/\|\|\s*'BUSINESS'|\|\|\s*'BUSINESS_PROFITS'|\|\|\s*50000000n|\|\|\s*500000000n/.test(lenderRoute) && /VALIDATION_ERROR/.test(lenderRoute));
  const lenderWizard = read('src/components/onboarding/LenderOnboardingWizard.tsx');
  check('71.5 lender wizard never substitutes a CA net worth', !/caCertifiedNetWorth\s*\|\|\s*\d/.test(lenderWizard));

  const borrowerRoute = read('src/app/api/v1/onboarding/borrower/route.ts');
  check('71.6 borrower onboarding invents no occupation, source of funds, address, income or gender',
    !/\|\|\s*'SALARIED'|\|\|\s*'SALARY'|Residency Towers|\|\|\s*'MALE'|60000000n/.test(borrowerRoute) && /missing\.push\('occupation'\)/.test(borrowerRoute));

  const vault = read('src/lib/security/document-vault.ts');
  check('71.7 uploads are not recorded as virus-scanned when no scanner ran', !/'AES-256-GCM',\s*'CLEAN'/.test(vault) && /'SKIPPED'/.test(vault));

  const apps = read('src/app/api/v1/borrower/applications/route.ts');
  check('71.8 loan purpose is required (no Personal Use default)', !/'Personal Use'/.test(apps));

  const profileRoute = read('src/app/api/v1/borrower/profile/route.ts');
  const dashRoute = read('src/app/api/v1/borrower/dashboard/route.ts');
  check('71.9 profile and dashboard never assume employment, employer, income or home status',
    !/\|\|\s*'SALARIED'|\|\|\s*'RENTED'|'Organization'|'5000000'/.test(profileRoute) && !/employment_type \|\| 'SALARIED'/.test(dashRoute));
  const profilePage = read('src/app/borrower/profile/page.tsx');
  check('71.10 profile screen uses the stored employment codes and assumes none',
    /value="SELF_EMPLOYED_PROFESSIONAL"/.test(profilePage) && !/value="SELF_EMPLOYED"/.test(profilePage) && !/employmentType \|\| 'SALARIED'/.test(profilePage));

  return { passed, failed: errors.length, errors };
}
