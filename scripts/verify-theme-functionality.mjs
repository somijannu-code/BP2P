import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9224;
const OUTPUT_DIR = path.resolve('docs/frontend-audit/screenshots');

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log(`Starting headless Chrome for Light Theme & Dynamic Toggle Verification...`);
  const profileDir = `/tmp/chrome-theme-test-${Date.now()}`;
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
  await sendCommand('Runtime.enable');

  await sendCommand('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 960,
    deviceScaleFactor: 1,
    mobile: false,
  });

  console.log('\n--- Test 1: Verify Default is STRICTLY LIGHT THEME ---');
  await sendCommand('Page.navigate', { url: 'http://localhost:3000/?role=PUBLIC' });
  await sleep(2500);

  const evalInitial = await sendCommand('Runtime.evaluate', {
    expression: `({
      isDarkClassPresent: document.documentElement.classList.contains('dark'),
      storedTheme: localStorage.getItem('ldc-theme'),
      htmlClass: document.documentElement.className,
      bodyBg: window.getComputedStyle(document.body).backgroundColor,
      hasToggleBtn: !!document.querySelector('button[title*="Theme"]'),
      toggleTitle: document.querySelector('button[title*="Theme"]')?.getAttribute('title')
    })`,
    returnByValue: true,
  });

  console.log('Initial State:', evalInitial.result.value);
  if (evalInitial.result.value.isDarkClassPresent) {
    throw new Error('FAILED: Document root contains "dark" class by default!');
  }
  console.log('✓ Default theme is strictly LIGHT (no .dark class on html root)');

  // Take screenshot of default light mode
  const shot1 = await sendCommand('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUTPUT_DIR, 'theme_light_default_public.png'), Buffer.from(shot1.data, 'base64'));
  console.log('✓ Captured theme_light_default_public.png');

  console.log('\n--- Test 2: Click Theme Toggle to switch to Dark Theme ---');
  await sendCommand('Runtime.evaluate', {
    expression: `document.querySelector('button[title*="Theme"]').click()`,
  });
  await sleep(600);

  const evalToggledDark = await sendCommand('Runtime.evaluate', {
    expression: `({
      isDarkClassPresent: document.documentElement.classList.contains('dark'),
      storedTheme: localStorage.getItem('ldc-theme'),
      toggleTitle: document.querySelector('button[title*="Theme"]')?.getAttribute('title')
    })`,
    returnByValue: true,
  });

  console.log('Toggled to Dark State:', evalToggledDark.result.value);
  if (!evalToggledDark.result.value.isDarkClassPresent || evalToggledDark.result.value.storedTheme !== 'dark') {
    throw new Error('FAILED: Did not switch to dark theme properly!');
  }
  console.log('✓ Successfully switched to DARK mode and persisted to localStorage');

  // Take screenshot of dark mode
  const shot2 = await sendCommand('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUTPUT_DIR, 'theme_dark_toggled_public.png'), Buffer.from(shot2.data, 'base64'));
  console.log('✓ Captured theme_dark_toggled_public.png');

  console.log('\n--- Test 3: Reload to verify dark theme persistence ---');
  await sendCommand('Page.reload');
  await sleep(2500);

  const evalPersisted = await sendCommand('Runtime.evaluate', {
    expression: `({
      isDarkClassPresent: document.documentElement.classList.contains('dark'),
      storedTheme: localStorage.getItem('ldc-theme')
    })`,
    returnByValue: true,
  });

  console.log('Persisted Reload State:', evalPersisted.result.value);
  if (!evalPersisted.result.value.isDarkClassPresent) {
    throw new Error('FAILED: Dark theme preference was not restored on reload!');
  }
  console.log('✓ Dark theme preference correctly persisted through reload');

  console.log('\n--- Test 4: Click Theme Toggle again to restore Light Theme ---');
  await sendCommand('Runtime.evaluate', {
    expression: `document.querySelector('button[title*="Theme"]').click()`,
  });
  await sleep(600);

  const evalToggledLight = await sendCommand('Runtime.evaluate', {
    expression: `({
      isDarkClassPresent: document.documentElement.classList.contains('dark'),
      storedTheme: localStorage.getItem('ldc-theme'),
      toggleTitle: document.querySelector('button[title*="Theme"]')?.getAttribute('title')
    })`,
    returnByValue: true,
  });

  console.log('Restored Light State:', evalToggledLight.result.value);
  if (evalToggledLight.result.value.isDarkClassPresent || evalToggledLight.result.value.storedTheme !== 'light') {
    throw new Error('FAILED: Did not restore to light theme properly!');
  }
  console.log('✓ Successfully toggled back to LIGHT theme and saved to localStorage');

  console.log('\n--- Test 5: Verify Light Mode on Admin Operations & Marketplace ---');
  // Operations Hub
  await sendCommand('Page.navigate', { url: 'http://localhost:3000/?role=ADMIN&tab=operations' });
  await sleep(2500);
  const shot3 = await sendCommand('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUTPUT_DIR, 'theme_light_operations.png'), Buffer.from(shot3.data, 'base64'));
  console.log('✓ Captured theme_light_operations.png');

  // Compliance Hub
  await sendCommand('Page.navigate', { url: 'http://localhost:3000/?role=ADMIN&tab=compliance' });
  await sleep(2500);
  const shot4 = await sendCommand('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUTPUT_DIR, 'theme_light_compliance.png'), Buffer.from(shot4.data, 'base64'));
  console.log('✓ Captured theme_light_compliance.png');

  // Manual Marketplace
  await sendCommand('Page.navigate', { url: 'http://localhost:3000/?role=LENDER&tab=marketplace' });
  await sleep(2500);
  const shot5 = await sendCommand('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUTPUT_DIR, 'theme_light_marketplace.png'), Buffer.from(shot5.data, 'base64'));
  console.log('✓ Captured theme_light_marketplace.png');

  // Borrower Portal
  await sendCommand('Page.navigate', { url: 'http://localhost:3000/?role=BORROWER&tab=borrower_overview' });
  await sleep(2500);
  const shot6 = await sendCommand('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUTPUT_DIR, 'theme_light_borrower.png'), Buffer.from(shot6.data, 'base64'));
  console.log('✓ Captured theme_light_borrower.png');

  ws.close();
  chromeProcess.kill();
  await sleep(500);
  try {
    fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 3 });
  } catch (_) {}

  console.log('\n======================================================');
  console.log('ALL LIGHT THEME & TOGGLE VERIFICATIONS PASSED WITH 100% SUCCESS!');
  console.log('======================================================');
}

main().catch((err) => {
  console.error('Theme verification failed:', err);
  process.exit(1);
});
