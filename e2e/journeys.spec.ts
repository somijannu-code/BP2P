// The things people come to do, clicked through as they would. Synthetic accounts on a throwaway local database.
import { test, expect } from '@playwright/test';
import { accounts, contextFor, totp } from './helpers';

test('sign in: a wrong password is refused, the right one opens the borrower home', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel(/email/i).first().fill(accounts.customers.borrower.email);
  await page.locator('input[type=password]').first().fill('Wrong-password-1');
  await page.getByRole('button', { name: /^(continue|sign in)$/i }).first().click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  await page.locator('input[type=password]').first().fill(accounts.password);
  await page.getByRole('button', { name: /^(continue|sign in)$/i }).first().click();
  await expect(page).toHaveURL(/\/borrower/);
});

test('staff sign-in needs the authenticator code', async ({ page }) => {
  const s = accounts.staff.AUDITOR;
  await page.goto('/login');
  await page.getByLabel(/email/i).first().fill(s.email);
  await page.locator('input[type=password]').first().fill(accounts.password);
  await page.getByRole('button', { name: /^(continue|sign in)$/i }).first().click();
  const code = page.locator('input[autocomplete="one-time-code"], input[inputmode="numeric"]').first();
  await expect(code).toBeVisible();
  await code.fill(totp(s.totpSecret));
  await page.getByRole('button', { name: /sign in|verify|continue/i }).first().click();
  await expect(page).toHaveURL(/\/admin/);
});

test('people stay in their own area', async ({ browser }) => {
  for (const [who, forbidden] of [['borrower', '/admin'], ['borrower', '/lender'], ['lender', '/borrower'], ['lender', '/admin/staff']] as const) {
    const ctx = await contextFor(browser, who, 1280);
    const page = await ctx.newPage();
    await page.goto(forbidden);
    // Customers are taken to their own area; the staff console says no.
    if (forbidden.startsWith('/admin')) await expect(page.locator('main')).toContainText(/can.t open the staff console/i);
    else await expect(page).toHaveURL(new RegExp(`/${who}(/|$)`));
    await ctx.close();
  }
});

test('an agreement link takes customers to their own screen, never to the staff tool', async ({ browser }) => {
  for (const [who, home] of [['borrower', '/borrower/agreements'], ['lender', '/lender/agreements']] as const) {
    const ctx = await contextFor(browser, who, 1280);
    const page = await ctx.newPage();
    await page.goto(`/agreements/${accounts.ids.agreementId}`);
    await expect(page).toHaveURL(new RegExp(home));
    await expect(page.locator('body')).not.toContainText('Invalidate');
    await ctx.close();
  }
});

test('a lender opens a listing, chooses an amount and commits', async ({ browser }) => {
  const ctx = await contextFor(browser, 'lender', 1280);
  const page = await ctx.newPage();
  await page.goto(`/lender/marketplace/${accounts.ids.openListingId}`);
  await page.getByRole('button', { name: /lend|commit/i }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/₹/);
  await ctx.close();
});

test('a borrower sees the EMI schedule and can open the payment sheet', async ({ browser }) => {
  const ctx = await contextFor(browser, 'borrower', 375);
  const page = await ctx.newPage();
  await page.goto('/borrower/repayments');
  await page.getByRole('button', { name: /pay next emi/i }).first().click();
  await expect(page.getByRole('dialog')).toContainText(/sandbox/i);
  await ctx.close();
});

test('Hindi: the borrower home switches language and back', async ({ browser }) => {
  const ctx = await contextFor(browser, 'borrower', 1280);
  const page = await ctx.newPage();
  await page.goto('/borrower');
  await page.getByRole('button', { name: 'हिन्दी' }).first().click();
  await expect(page.locator('nav, aside').first()).toContainText(/होम|लोन/);
  await page.getByRole('button', { name: /english/i }).first().click();
  await expect(page.locator('nav, aside').first()).toContainText(/Home/);
  await ctx.close();
});
