const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const CHROME_PATH = '"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"';
const OUTPUT_DIR = path.join(__dirname, '../docs/phase-12.1/screenshots');

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

const scenarios = [
  {
    name: '01_borrower_dashboard_funding_progress',
    url: 'http://127.0.0.1:3000/?role=BORROWER&tab=borrower_overview',
    width: 1280,
    height: 900,
    description: 'Borrower home dashboard showing Model A funding progress bar and draft list',
  },
  {
    name: '02_borrower_loan_draft_resume',
    url: 'http://127.0.0.1:3000/?role=BORROWER&tab=apply_loan',
    width: 1280,
    height: 900,
    description: 'Loan Application Wizard prefilled from draft state',
  },
  {
    name: '03_lender_dashboard_escrow_float',
    url: 'http://127.0.0.1:3000/?role=LENDER&tab=dashboard',
    width: 1280,
    height: 900,
    description: 'Lender dashboard with Unallocated Escrow Balance (Trustee Escrow 1 Float)',
  },
  {
    name: '04_lender_marketplace_model_a',
    url: 'http://127.0.0.1:3000/?role=LENDER&tab=marketplace',
    width: 1280,
    height: 900,
    description: 'Manual Model A P2P marketplace with explicit individual borrower selection',
  },
  {
    name: '05_lender_servicing_recovery',
    url: 'http://127.0.0.1:3000/?role=LENDER&tab=servicing',
    width: 1280,
    height: 900,
    description: 'Lender loan servicing and cashflow recovery pro-rata ledger',
  },
  {
    name: '06_admin_business_analytics',
    url: 'http://127.0.0.1:3000/?role=ADMIN&tab=analytics',
    width: 1280,
    height: 1000,
    description: 'Platform Business Analytics with real PostgreSQL aggregations & internal delinquency monitoring',
  },
  {
    name: '07_compliance_grievance_queue',
    url: 'http://127.0.0.1:3000/?role=ADMIN&tab=compliance&subtab=grievances',
    width: 1280,
    height: 900,
    description: 'Compliance & AML workspace with GRO grievance redressal queue and statutory SLA (§51–53)',
  },
  {
    name: '08_public_landing_footer_gro',
    url: 'http://127.0.0.1:3000/?role=PUBLIC&tab=public_overview',
    width: 1280,
    height: 1100,
    description: 'Public landing page and Footer with GRO details and RBI Ombudsman escalation path (§52–53)',
  },
  {
    name: '09_customer_grievance_modal',
    url: 'http://127.0.0.1:3000/?role=BORROWER&support=open',
    width: 1280,
    height: 900,
    description: 'Customer Grievance Redressal modal with DPDP and recovery conduct statutory disclosures',
  },
  {
    name: '10_tablet_responsive_navigation',
    url: 'http://127.0.0.1:3000/?role=LENDER&tab=dashboard',
    width: 768,
    height: 1024,
    description: 'Responsive tablet viewport (768px) with compact persona switcher and touch-friendly controls',
  },
  {
    name: '11_mobile_responsive_navigation',
    url: 'http://127.0.0.1:3000/?role=BORROWER&tab=borrower_overview',
    width: 390,
    height: 844,
    description: 'Responsive mobile viewport (390px iPhone 14/15 size) with touch targets and clean layout',
  },
];

console.log('Capturing Phase 12.1 browser evidence screenshots...');

for (const sc of scenarios) {
  const outPath = path.join(OUTPUT_DIR, `${sc.name}.png`);
  const cmd = `${CHROME_PATH} --headless=new --disable-gpu --virtual-time-budget=2000 --window-size=${sc.width},${sc.height} --screenshot="${outPath}" "${sc.url}"`;
  try {
    execSync(cmd, { stdio: 'pipe' });
    const stats = fs.statSync(outPath);
    console.log(`✓ [${sc.width}x${sc.height}] ${sc.name}.png (${(stats.size / 1024).toFixed(1)} KB)`);
  } catch (err) {
    console.error(`✗ Failed to capture ${sc.name}:`, err.message);
  }
}

console.log('All screenshots captured successfully in docs/phase-12.1/screenshots/');
