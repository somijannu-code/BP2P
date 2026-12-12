// Phase 69: one-tick consent component and the borrower application flow fixes (source guards).
import * as fs from 'fs';
import * as path from 'path';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase69ConsentAndApplyTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 69: one-tick consent and borrower application flow');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); } else { errors.push(`69 ${name}`); console.log(`  ✗ ${name}`); }
  };

  const terms = read('src/components/ui/TermsConsent.tsx');
  check('69.1 AgreeToTerms is a real checkbox driven only by the caller (never pre-ticked)', /type="checkbox"/.test(terms) && /checked=\{checked\}/.test(terms) && !/defaultChecked/.test(terms));
  check('69.2 The tick box has an accessible name that includes the terms name', /aria-label=\{`\$\{prefix\} \$\{linkLabel\}`\}/.test(terms));
  check('69.3 Popup is a modal dialog that closes on Escape', /role="dialog"/.test(terms) && /aria-modal="true"/.test(terms) && /'Escape'/.test(terms));

  const apply = read('src/app/borrower/apply/page.tsx');
  check('69.4 Apply sends loanPurpose (the field the server requires), not purpose', /loanPurpose: formData\.purpose/.test(apply) && !/\bpurpose: formData\.purpose/.test(apply));
  check('69.5 Apply reuses one draft (PATCH) instead of creating a new one each time', /method: draftId \? 'PATCH' : 'POST'/.test(apply));
  check('69.6 Apply runs the credit assessment before submitting', apply.indexOf("'/api/v1/underwriting/applications'") > -1 && apply.indexOf("'/api/v1/underwriting/applications'") < apply.indexOf('/submit`'));
  check('69.7 Identity is read from the verified record, not retyped', /fetch\('\/api\/v1\/borrower\/profile'/.test(apply) && !/Full Legal Name \(as on PAN\)/.test(apply));

  const commit = read('src/components/lender/LenderCommitmentWorkflowModal.tsx');
  check('69.8 Lender commitment still requires all four consents server-side fields', ['consentModelA', 'consentRiskDisclosure', 'consentSingleBorrowerCap', 'consentAggregateCap'].every((k) => commit.includes(k)));

  return { passed, failed: errors.length, errors };
}
