import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9222;
const OUTPUT_DIR = path.resolve('docs/implementation/phase-8/screenshots');

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

const SCREENSHOTS = [
  { file: '01_borrower_dashboard.png', url: 'http://localhost:3000/?role=BORROWER&tab=borrower_overview' },
  { file: '02_borrower_onboarding.png', url: 'http://localhost:3000/?role=BORROWER&tab=borrower_onboarding&step=1' },
  { file: '03_kyc_verification_tracker.png', url: 'http://localhost:3000/?role=BORROWER&tab=borrower_onboarding&step=5' },
  { file: '04_loan_application.png', url: 'http://localhost:3000/?role=BORROWER&tab=apply_loan' },
  { file: '05_marketplace_listing.png', url: 'http://localhost:3000/?role=LENDER&tab=marketplace' },
  { file: '06_lender_marketplace.png', url: 'http://localhost:3000/?role=LENDER&tab=marketplace' },
  { file: '07_loan_details.png', url: 'http://localhost:3000/?role=LENDER&tab=marketplace&modal=details' },
  { file: '08_explicit_lender_investment_confirmation.png', url: 'http://localhost:3000/?role=LENDER&tab=marketplace&modal=consent' },
  { file: '09_lender_portfolio.png', url: 'http://localhost:3000/?role=LENDER&tab=dashboard' },
  { file: '10_repayment_schedule.png', url: 'http://localhost:3000/?role=BORROWER&tab=repayments' },
  { file: '11_repayment_history.png', url: 'http://localhost:3000/?role=BORROWER&tab=repayments&receipt=true' },
  { file: '12_operations_dashboard.png', url: 'http://localhost:3000/?role=ADMIN&tab=operations&section=overview' },
  { file: '13_compliance_workspace.png', url: 'http://localhost:3000/?role=ADMIN&tab=operations&section=compliance' },
  { file: '14_delinquency_management.png', url: 'http://localhost:3000/?role=ADMIN&tab=operations&section=collections' },
  { file: '15_reconciliation.png', url: 'http://localhost:3000/?role=ADMIN&tab=operations&section=financial_ops' },
  { file: '16_grievance_management.png', url: 'http://localhost:3000/?role=ADMIN&tab=operations&section=compliance&subtab=grievances' },
  { file: '17_maker_checker_approval.png', url: 'http://localhost:3000/?role=ADMIN&tab=origination' },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run() {
  console.log(`Starting headless Chrome...`);
  const chromeProcess = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    '--window-size=1440,960',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--user-data-dir=/tmp/chrome-phase8-profile',
  ], {
    stdio: 'ignore',
  });

  // Give Chrome time to start
  await sleep(1500);

  let pageWsUrl = null;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
      const target = await res.json();
      pageWsUrl = target.webSocketDebuggerUrl;
      if (pageWsUrl) break;
    } catch {
      await sleep(500);
    }
  }

  if (!pageWsUrl) {
    chromeProcess.kill();
    throw new Error('Failed to acquire Chrome debugging target page.');
  }

  console.log(`Connected to page target: ${pageWsUrl}`);
  const ws = new WebSocket(pageWsUrl);

  let nextId = 1;
  const pendingRequests = new Map();

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pendingRequests.has(msg.id)) {
      const { resolve, reject } = pendingRequests.get(msg.id);
      pendingRequests.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };

  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  function sendCommand(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pendingRequests.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  await sendCommand('Page.enable');
  await sendCommand('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 960,
    deviceScaleFactor: 1,
    mobile: false,
  });

  for (let i = 0; i < SCREENSHOTS.length; i++) {
    const { file, url } = SCREENSHOTS[i];
    console.log(`[${i + 1}/${SCREENSHOTS.length}] Navigating to ${url}...`);
    await sendCommand('Page.navigate', { url });
    // Wait for Next.js client hydration and animation to settle
    await sleep(2200);

    const { data } = await sendCommand('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(data, 'base64');
    const outPath = path.join(OUTPUT_DIR, file);
    fs.writeFileSync(outPath, buffer);
    console.log(` Saved ${file} (${buffer.length} bytes)`);
  }

  ws.close();
  chromeProcess.kill();
  console.log('All 17 screenshots captured successfully!');
}

run().catch((err) => {
  console.error('Screenshot automation failed:', err);
  process.exit(1);
});
