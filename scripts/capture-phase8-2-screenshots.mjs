import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9223;
const OUTPUT_DIR = path.resolve('docs/frontend-audit/screenshots');

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

const SCREENSHOT_TARGETS = [
  // Public Experience
  { id: '01_public_landing_desktop', url: 'http://localhost:3000/?role=PUBLIC', width: 1440, height: 960, mobile: false },
  { id: '01_public_landing_tablet', url: 'http://localhost:3000/?role=PUBLIC', width: 768, height: 1024, mobile: true },
  { id: '01_public_landing_mobile', url: 'http://localhost:3000/?role=PUBLIC', width: 375, height: 812, mobile: true },

  // Borrower Experience
  { id: '02_borrower_dashboard_desktop', url: 'http://localhost:3000/?role=BORROWER&tab=borrower_overview', width: 1440, height: 960, mobile: false },
  { id: '02_borrower_dashboard_mobile', url: 'http://localhost:3000/?role=BORROWER&tab=borrower_overview', width: 375, height: 812, mobile: true },
  { id: '03_borrower_onboarding_desktop', url: 'http://localhost:3000/?role=BORROWER&tab=borrower_onboarding&step=1', width: 1440, height: 960, mobile: false },
  { id: '04_borrower_verification_tracker', url: 'http://localhost:3000/?role=BORROWER&tab=borrower_onboarding&step=5', width: 1440, height: 960, mobile: false },
  { id: '05_borrower_loan_application', url: 'http://localhost:3000/?role=BORROWER&tab=apply_loan', width: 1440, height: 960, mobile: false },
  { id: '06_borrower_repayments_desktop', url: 'http://localhost:3000/?role=BORROWER&tab=repayments', width: 1440, height: 960, mobile: false },
  { id: '06_borrower_repayments_mobile', url: 'http://localhost:3000/?role=BORROWER&tab=repayments', width: 375, height: 812, mobile: true },
  { id: '07_borrower_repayment_receipt', url: 'http://localhost:3000/?role=BORROWER&tab=repayments&receipt=true', width: 1440, height: 960, mobile: false },

  // Lender Experience
  { id: '08_lender_dashboard_desktop', url: 'http://localhost:3000/?role=LENDER&tab=dashboard', width: 1440, height: 960, mobile: false },
  { id: '08_lender_dashboard_mobile', url: 'http://localhost:3000/?role=LENDER&tab=dashboard', width: 375, height: 812, mobile: true },
  { id: '09_lender_onboarding_desktop', url: 'http://localhost:3000/?role=LENDER&tab=lender_onboarding&step=1', width: 1440, height: 960, mobile: false },
  { id: '10_manual_marketplace_desktop', url: 'http://localhost:3000/?role=LENDER&tab=marketplace', width: 1440, height: 960, mobile: false },
  { id: '10_manual_marketplace_tablet', url: 'http://localhost:3000/?role=LENDER&tab=marketplace', width: 768, height: 1024, mobile: true },
  { id: '10_manual_marketplace_mobile', url: 'http://localhost:3000/?role=LENDER&tab=marketplace', width: 375, height: 812, mobile: true },
  { id: '11_loan_details_modal', url: 'http://localhost:3000/?role=LENDER&tab=marketplace&modal=details', width: 1440, height: 960, mobile: false },
  { id: '12_explicit_lender_approval_modal', url: 'http://localhost:3000/?role=LENDER&tab=marketplace&modal=consent', width: 1440, height: 960, mobile: false },
  { id: '13_lender_servicing_desktop', url: 'http://localhost:3000/?role=LENDER&tab=servicing', width: 1440, height: 960, mobile: false },

  // Institutional Operations & Admin Experience
  { id: '14_operations_overview_desktop', url: 'http://localhost:3000/?role=ADMIN&tab=operations&section=overview', width: 1440, height: 960, mobile: false },
  { id: '14_operations_overview_tablet', url: 'http://localhost:3000/?role=ADMIN&tab=operations&section=overview', width: 1024, height: 768, mobile: false },
  { id: '15_maker_checker_origination', url: 'http://localhost:3000/?role=ADMIN&tab=origination', width: 1440, height: 960, mobile: false },
  { id: '16_fair_collections_dpd', url: 'http://localhost:3000/?role=ADMIN&tab=operations&section=collections', width: 1440, height: 960, mobile: false },
  { id: '17_reconciliation_financial_ops', url: 'http://localhost:3000/?role=ADMIN&tab=operations&section=financial_ops', width: 1440, height: 960, mobile: false },
  { id: '18_compliance_aml_hub', url: 'http://localhost:3000/?role=ADMIN&tab=compliance', width: 1440, height: 960, mobile: false },
  { id: '19_grievance_ombudsman_queue', url: 'http://localhost:3000/?role=ADMIN&tab=compliance&subtab=grievances', width: 1440, height: 960, mobile: false },
  { id: '20_institutional_integrations_gates', url: 'http://localhost:3000/?role=ADMIN&tab=integrations', width: 1440, height: 960, mobile: false },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log(`Starting headless Chrome for Phase 8.2 screenshot audit...`);
  const profileDir = `/tmp/chrome-phase8-2-${Date.now()}`;
  const chromeProcess = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    '--window-size=1440,960',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    `--user-data-dir=${profileDir}`,
  ], {
    stdio: 'ignore',
  });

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

  console.log(`Connected to CDP Target: ${pageWsUrl}`);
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

  const capturedManifest = [];

  for (let i = 0; i < SCREENSHOT_TARGETS.length; i++) {
    const item = SCREENSHOT_TARGETS[i];
    const filename = `${item.id}.png`;
    console.log(`[${i + 1}/${SCREENSHOT_TARGETS.length}] Capturing ${item.id} (${item.width}x${item.height})...`);

    await sendCommand('Emulation.setDeviceMetricsOverride', {
      width: item.width,
      height: item.height,
      deviceScaleFactor: 1,
      mobile: item.mobile,
    });

    await sendCommand('Page.navigate', { url: item.url });
    // Wait for Next.js hydration, styling and state hydration
    await sleep(2200);

    const { data } = await sendCommand('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(data, 'base64');
    const outPath = path.join(OUTPUT_DIR, filename);
    fs.writeFileSync(outPath, buffer);

    console.log(`  ✓ Saved ${filename} (${(buffer.length / 1024).toFixed(1)} KB)`);
    capturedManifest.push({
      targetId: item.id,
      file: filename,
      viewport: `${item.width}x${item.height}`,
      isMobile: item.mobile,
      url: item.url,
      sizeBytes: buffer.length,
    });
  }

  ws.close();
  chromeProcess.kill();
  fs.rmSync(profileDir, { recursive: true, force: true });

  const manifestPath = path.join(OUTPUT_DIR, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(capturedManifest, null, 2));
  console.log(`\nAll ${SCREENSHOT_TARGETS.length} Phase 8.2 screenshots successfully captured and indexed in manifest.json!`);
}

main().catch((err) => {
  console.error('Screenshot capture failed:', err);
  process.exit(1);
});
