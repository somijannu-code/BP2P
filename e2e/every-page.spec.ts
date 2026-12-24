// Opens every page of the app as someone allowed to see it, on a phone and on a computer, and fails on anything a
// person would notice: errors, blank or endless loading, sideways scrolling, "undefined", unnamed buttons.
// New pages are found from the source tree, so a page cannot be added without being opened here.
import fs from 'fs';
import path from 'path';
import { test, expect } from '@playwright/test';
import { accounts, contextFor, visit } from './helpers';
import { ADMIN_PAGE_ACCESS } from '../src/lib/admin/page-access';
import { AdminRbacService } from '../src/lib/admin/admin-rbac';

const APP = path.join(__dirname, '../src/app');
function routes(dir: string, prefix = ''): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === 'api' ? [] : routes(path.join(dir, e.name), `${prefix}/${e.name}`)) : e.name === 'page.tsx' ? [prefix || '/'] : []);
}

const ids = accounts.ids;
const DYNAMIC: Record<string, string> = {
  '/admin/borrowers/[id]': ids.borrowerId, '/admin/lenders/[id]': ids.lenderId, '/admin/underwriting/[requestId]': ids.waitingLoanRequestId,
  '/agreements/[id]': ids.agreementId, '/borrower/loans/[loanId]': ids.agreementId, '/borrower/applications/[applicationId]': ids.fundedLoanRequestId,
  '/lender/investments/[id]': ids.agreementId, '/lender/marketplace/[id]': ids.openListingId,
};
const SKIP: Record<string, string> = {
  '/onboarding/digilocker/callback': 'only makes sense when returning from DigiLocker',
};
const STAFF_ORDER = ['COMPLIANCE', 'OPERATIONS_CHECKER', 'OPERATIONS_MAKER', 'UNDERWRITER', 'KYC_OFFICER', 'FINANCE_OPERATOR', 'COLLECTIONS', 'AUDITOR', 'GRO', 'OPERATIONS', 'ADMIN'];

function staffFor(route: string): string {
  const parent = Object.keys(ADMIN_PAGE_ACCESS).filter((k) => route === k || route.startsWith(`${k}/`)).sort((a, b) => b.length - a.length)[0];
  const rule = ADMIN_PAGE_ACCESS[parent];
  const allowed = (role: string) => (rule?.roles ? rule.roles.includes(role) : rule?.permission ? (AdminRbacService.getPermissionsForRole(role) as string[]).includes(rule.permission) : role === 'ADMIN');
  return STAFF_ORDER.find(allowed) || 'ADMIN';
}
function whoFor(route: string): string | null {
  if (route.startsWith('/admin')) return staffFor(route);
  if (route.startsWith('/borrower')) return route.includes('onboarding') || route.endsWith('/kyc') ? 'borrower.new' : 'borrower';
  if (route.startsWith('/lender')) return route.includes('onboarding') || route.endsWith('/kyc') ? 'lender.new' : 'lender';
  if (route.startsWith('/agreements')) return 'OPERATIONS_CHECKER'; // the staff tool; customers are sent to their own screen
  return null;
}

for (const route of routes(APP).sort()) {
  if (SKIP[route]) continue;
  test(`opens ${route}`, async ({ browser }) => {
    const param = route.match(/\[[^\]]+\]/)?.[0];
    const id = param ? DYNAMIC[route] : undefined;
    if (param) expect(id, `add an example id for ${route} to DYNAMIC`).toBeTruthy();
    const url = param ? route.replace(param, String(id)) : route;
    const found: string[] = [];
    for (const width of [375, 1280]) {
      const ctx = await contextFor(browser, whoFor(route), width);
      const page = await ctx.newPage();
      for (const p of await visit(page, url)) found.push(`${width}px: ${p}`);
      if (whoFor(route) && new URL(page.url()).pathname === '/login') found.push(`${width}px: sent to the sign-in page`);
      await ctx.close();
    }
    expect(found, found.join('\n')).toEqual([]);
  });
}
