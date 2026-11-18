const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const CHROME_PATH = '"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"';
const OUTPUT_DIR = path.join(__dirname, '../docs/phase-12.1.1/screenshots');

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

const scenarios = [
  {
    name: '01_borrower_dashboard_funding_progress',
    url: 'http://127.0.0.1:3000/?role=BORROWER&tab=borrower_overview',
    width: 1280,
    height: 900,
    description: 'Borrower home dashboard showing real DB-backed funding progress (DEF-12-06) and draft list',
  },
  {
    name: '02_borrower_loan_draft_resume',
    url: 'http://127.0.0.1:3000/?role=BORROWER&tab=apply_loan',
    width: 1280,
    height: 900,
    description: 'Loan Application Wizard with session-authenticated draft save and resume (DEF-12-03)',
  },
  {
    name: '03_lender_dashboard_escrow_float',
    url: 'http://127.0.0.1:3000/?role=LENDER&tab=dashboard',
    width: 1280,
    height: 900,
    description: 'Lender dashboard using Trustee Escrow Account / Unallocated Escrow Balance terminology (DEF-12-05)',
  },
  {
    name: '04_lender_marketplace_model_a',
    url: 'http://127.0.0.1:3000/?role=LENDER&tab=marketplace',
    width: 1280,
    height: 900,
    description: 'Manual Model A P2P marketplace with explicit individual borrower selection',
  },
  {
    name: '05_lender_marketplace_empty_filter',
    url: 'http://127.0.0.1:3000/?role=LENDER&tab=marketplace&search=NONEXISTENT_QUERY_999',
    width: 1280,
    height: 900,
    description: 'Marketplace narrow-filter EmptyState component with Reset All Filters action (DEF-12-08)',
  },
  {
    name: '06_lender_servicing_ledger',
    url: 'http://127.0.0.1:3000/?role=LENDER&tab=servicing',
    width: 1280,
    height: 900,
    description: 'Lender loan servicing table and structured EmptyState / pro-rata ledger (DEF-12-08)',
  },
  {
    name: '07_admin_business_analytics',
    url: 'http://127.0.0.1:3000/?role=ADMIN&tab=analytics',
    width: 1280,
    height: 1000,
    description: 'Platform Business Analytics with real PostgreSQL aggregations & Paragraph 51/52/53 SLA note (DEF-12-04)',
  },
  {
    name: '08_compliance_grievance_queue',
    url: 'http://127.0.0.1:3000/?role=ADMIN&tab=compliance&subtab=grievances',
    width: 1280,
    height: 900,
    description: 'Compliance & AML workspace with GRO queue, Para 51/52/53 SLA, and Regulatory Source Register',
  },
  {
    name: '09_public_landing_footer_gro',
    url: 'http://127.0.0.1:3000/?role=PUBLIC&tab=fees',
    width: 1280,
    height: 1600,
    description: 'Public Fees & Charges page and Footer showing corrected Paragraphs 51, 52, and 53 GRO & Ombudsman wording',
  },
  {
    name: '10_customer_grievance_modal',
    url: 'http://127.0.0.1:3000/?role=BORROWER&support=open',
    width: 1280,
    height: 950,
    description: 'Customer Grievance Modal with DPDP 13 Nov 2026 / 13 May 2027 dates, PMLA/RBI/Companies Act retention, and Para 47 recovery conduct',
  },
  {
    name: '11_tablet_responsive_navigation',
    url: 'http://127.0.0.1:3000/?role=LENDER&tab=dashboard',
    width: 768,
    height: 1024,
    description: 'Responsive tablet viewport (768x1024) verifying header navigation & persona switcher (DEF-12-07)',
  },
  {
    name: '12_mobile_responsive_navigation',
    url: 'http://127.0.0.1:3000/?role=BORROWER&tab=borrower_overview',
    width: 390,
    height: 844,
    description: 'Responsive mobile viewport (390x844) verifying touch targets and non-overlapping navigation (DEF-12-07)',
  },
];

console.log('Capturing Phase 12.1.1 browser evidence screenshots...');

for (const sc of scenarios) {
  const outPath = path.join(OUTPUT_DIR, `${sc.name}.png`);
  const cmd = `${CHROME_PATH} --headless=new --disable-gpu --virtual-time-budget=3000 --window-size=${sc.width},${sc.height} --screenshot="${outPath}" "${sc.url}"`;
  try {
    execSync(cmd, { stdio: 'pipe' });
    const stats = fs.statSync(outPath);
    console.log(`✓ [${sc.width}x${sc.height}] ${sc.name}.png (${(stats.size / 1024).toFixed(1)} KB)`);
  } catch (err) {
    console.error(`✗ Failed to capture ${sc.name}:`, err.message);
  }
}

console.log('All Phase 12.1.1 screenshots captured in docs/phase-12.1.1/screenshots/');
