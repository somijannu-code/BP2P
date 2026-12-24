// Phase 94: the pages anyone can open without signing in. The footer, the site map and robots.txt all read this list,
// so a page cannot be public in one place and missing in another.
import { isSandboxEnvironment } from '@/lib/public/sandbox';

export interface PublicPage { path: string; title: string; description: string; /** Shown in the footer list. */ footer?: string }

export const PUBLIC_PAGES: readonly PublicPage[] = [
  { path: '/', title: 'Bankscart', description: 'Peer-to-peer lending where lenders choose each loan themselves. Sandbox preview, not yet registered with the RBI.' },
  { path: '/about', title: 'About Bankscart', footer: 'About us', description: 'What Bankscart does, what it does not do, how it earns money and where its RBI registration stands.' },
  { path: '/how-we-assess', title: 'How we assess borrowers', footer: 'How we assess borrowers', description: 'How the Bankscart credit score is worked out, what each grade means and which details are not used.' },
  { path: '/portfolio-performance', title: 'Portfolio performance', footer: 'Portfolio performance', description: 'Monthly figures on how loans arranged on Bankscart are being repaid, including overdue loans and losses.' },
  { path: '/help', title: 'Help centre', footer: 'Help centre', description: 'Plain answers about lending, borrowing, fees, EMIs, risk and complaints.' },
  { path: '/contact', title: 'Contact and complaints', footer: 'Contact and complaints', description: 'How to complain to Bankscart, how long it takes and how to go to the RBI if you are not satisfied.' },
  { path: '/terms', title: 'Terms of service', footer: 'Terms of service', description: 'The terms for using Bankscart as a borrower or a lender. Draft awaiting Board and legal approval.' },
  { path: '/privacy', title: 'Privacy notice', footer: 'Privacy notice', description: 'What personal data Bankscart collects, why, who sees it, how long it is kept and your rights. Draft awaiting approval.' },
  { path: '/fair-practices-code', title: 'Fair Practices Code', footer: 'Fair Practices Code', description: 'How Bankscart promises to treat borrowers and lenders. Draft awaiting Board approval.' },
];

/** Everything that needs a sign-in, or that is not a page. Search engines are told to stay out. */
export const PRIVATE_PREFIXES = ['/admin', '/borrower', '/lender', '/agreements', '/onboarding', '/api', '/reset-password', '/verify-email', '/staff-invite'] as const;

export function publicPage(path: string): PublicPage {
  const found = PUBLIC_PAGES.find((x) => x.path === path);
  if (!found) throw new Error(`UNKNOWN_PUBLIC_PAGE: ${path}`);
  return found;
}

/** Title, description and address of a public page. A sandbox is never offered to search engines. */
export function publicMetadata(path: string) {
  const page = publicPage(path);
  return {
    title: path === '/' ? page.title : `${page.title} | Bankscart`,
    description: page.description,
    alternates: { canonical: page.path },
    robots: isSandboxEnvironment() ? { index: false, follow: false } : undefined,
  };
}
