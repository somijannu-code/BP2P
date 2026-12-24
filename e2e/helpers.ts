import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

interface Accounts {
  password: string;
  staff: Record<string, { email: string; totpSecret: string }>;
  customers: Record<string, { email: string }>;
  ids: Record<string, string>;
}

export const accounts: Accounts = JSON.parse(fs.readFileSync(process.env.E2E_ACCOUNTS || path.join(__dirname, '../.e2e/accounts.json'), 'utf8'));

export function totp(secretBase32: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secretBase32.replace(/=+$/, '')].map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) || []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = crypto.createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

const STATE_DIR = path.join(path.dirname(process.env.E2E_ACCOUNTS || path.join(__dirname, '../.e2e/accounts.json')), 'e2e-sessions');

/** Signs in once per account and keeps the session on disk: a failed test restarts the worker, and repeated sign-ins are throttled. */
async function sessionFile(browser: Browser, who: string): Promise<string> {
  const file = path.join(STATE_DIR, `${who}.json`);
  if (fs.existsSync(file)) return file;
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const ctx = await browser.newContext();
  const c = accounts.customers[who] || accounts.staff[who];
  const secret = accounts.staff[who]?.totpSecret;
  // Signed in from inside a page: the browser keeps the secure session cookie on localhost, Playwright's own request client does not.
  const page = await ctx.newPage();
  await page.goto('/help');
  const body = { email: c.email, password: accounts.password, ...(secret ? { totpCode: totp(secret) } : {}) };
  const r = await page.evaluate(async (data) => {
    const res = await fetch('/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return { status: res.status, text: (await res.text()).slice(0, 200) };
  }, body);
  expect(r.status, `sign in as ${who}: ${r.text}`).toBe(200);
  await ctx.storageState({ path: file });
  await ctx.close();
  return file;
}

/** A signed-in browser context for a customer key ("borrower") or a staff role ("COMPLIANCE"); null = signed out. */
export async function contextFor(browser: Browser, who: string | null, width: number): Promise<BrowserContext> {
  const viewport = { width, height: width < 600 ? 800 : 900 };
  return browser.newContext(who ? { viewport, storageState: await sessionFile(browser, who) } : { viewport });
}

/** Opens a page and returns everything a person would notice as broken. */
export async function visit(page: Page, url: string): Promise<string[]> {
  const problems: string[] = [];
  const onConsole = (m: any) => { if (m.type() === 'error' && !/Failed to load resource|favicon/.test(m.text())) problems.push(`console: ${m.text().slice(0, 200)}`); };
  const onError = (e: Error) => problems.push(`crash: ${e.message.slice(0, 200)}`);
  const onResponse = (r: any) => { if (r.status() >= 500) problems.push(`${r.status()} from ${new URL(r.url()).pathname}`); };
  page.on('console', onConsole); page.on('pageerror', onError); page.on('response', onResponse);
  const res = await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (res && res.status() >= 400) problems.push(`page answered ${res.status()}`);
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => undefined);
  await page.waitForFunction(() => !document.querySelector('.bkc-skeleton, [aria-busy="true"]'), undefined, { timeout: 20_000 }).catch(() => problems.push('still loading after 20 seconds'));
  await page.waitForTimeout(250);
  const seen = await page.evaluate(() => {
    const text = document.body.innerText;
    const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const bad = text.match(/\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date/);
    const unnamed = [...document.querySelectorAll<HTMLElement>('button, a[href], input:not([type=hidden]), textarea, [role=combobox]')].filter((el) => {
      if (!el.offsetParent || el.closest('nextjs-portal')) return false;
      const id = el.getAttribute('id');
      const labelled = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || el.innerText?.trim()
        || el.closest('label')?.innerText.trim() || (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) || el.querySelector('img[alt]:not([alt=""]), svg[aria-label], svg title');
      return !labelled && !(el instanceof HTMLInputElement && ['submit', 'button'].includes(el.type) && el.value);
    }).map((el) => el.outerHTML.slice(0, 120));
    return { wide, bad: bad ? text.slice(Math.max(0, bad.index! - 40), bad.index! + 40).replace(/\s+/g, ' ') : null, headings: document.querySelectorAll('h1').length, unnamed, length: text.trim().length };
  });
  if (seen.wide > 1) problems.push(`page is ${seen.wide}px wider than the screen`);
  if (seen.bad) problems.push(`broken value on screen: "${seen.bad}"`);
  if (seen.headings === 0) problems.push('no main heading');
  if (seen.length < 40) problems.push('page is blank');
  for (const u of seen.unnamed.slice(0, 3)) problems.push(`control without a name: ${u}`);
  page.off('console', onConsole); page.off('pageerror', onError); page.off('response', onResponse);
  return problems;
}
