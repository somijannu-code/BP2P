'use client';

// =============================================================================
// Phase 66: one signed-in shell for every portal (borrower, lender, staff).
// Sandbox ribbon · plain header · grouped sidebar · mobile drawer + bottom tabs ·
// per-screen browser titles · a real <button> for sign-out.
// =============================================================================

import React, { useEffect, useState } from 'react';
import { RBI_CAVEAT, REGISTERED_NAME_LINE } from '@/lib/reporting/rbi-disclosures';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, LogOut, Menu, X } from 'lucide-react';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { SandboxRibbon } from '@/components/ui/SandboxRibbon';
import { usePageTitle } from '@/lib/ui/use-page-title';
import { useI18n, LanguageSwitch } from '@/lib/i18n/client';

export interface PortalNavSubItem {
  label: string;
  href: string;
  exact?: boolean;
}

export interface PortalNavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  /** Match only this exact path (home items). */
  exact?: boolean;
  /** Short label for the mobile tab bar. */
  short?: string;
  /** Nested route prefixes that keep this top-level section active. */
  matchPrefixes?: string[];
  /** Nested sub-tabs shown in a compact bar when inside this section. */
  subItems?: PortalNavSubItem[];
}

export interface PortalNavGroup {
  label?: string;
  items: PortalNavItem[];
}

export interface PortalShellProps {
  portalLabel: string;
  homeHref: string;
  groups: PortalNavGroup[];
  primaryAction?: { label: string; href: string; icon?: React.ReactNode };
  notificationsHref?: string;
  unreadCount?: number;
  mobileTabs?: PortalNavItem[];
  userLabel?: string;
  sidebarNote?: React.ReactNode;
  onSignOut: () => void | Promise<void>;
  signingOut?: boolean;
  /** Phase 75: show the English / हिन्दी switch (customer portals only). */
  showLanguageSwitch?: boolean;
  children: React.ReactNode;
}

function isActive(pathname: string | null, item: PortalNavItem) {
  if (!pathname) return false;
  if (item.exact) return pathname === item.href;
  if (item.matchPrefixes && item.matchPrefixes.length > 0) {
    return item.matchPrefixes.some((p) => pathname === p || pathname.startsWith(p + '/'));
  }
  return pathname === item.href || pathname.startsWith(item.href + '/');
}

function isSubActive(pathname: string | null, sub: PortalNavSubItem) {
  if (!pathname) return false;
  if (sub.exact) return pathname === sub.href;
  return pathname === sub.href || pathname.startsWith(sub.href + '/');
}

function NavLink({ item, active, onClick }: { item: PortalNavItem; active: boolean; onClick?: () => void }) {
  return (
    <Link
      href={item.href}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`relative flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition-colors bkc-touch-target ${
        active
          ? 'bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary-hover)] font-bold dark:bg-brand-950/60 dark:text-brand-200'
          : 'text-[var(--bkc-body)] hover:bg-[var(--bkc-surface-alt)] hover:text-[var(--bkc-ink)] dark:text-slate-300 dark:hover:bg-slate-800'
      }`}
    >
      {active && <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full bg-[var(--bkc-primary)]" />}
      <span className="shrink-0 [&>svg]:h-4 [&>svg]:w-4" aria-hidden="true">{item.icon}</span>
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

export function PortalShell({
  portalLabel,
  homeHref,
  groups,
  primaryAction,
  notificationsHref,
  unreadCount = 0,
  mobileTabs,
  userLabel,
  sidebarNote,
  onSignOut,
  signingOut = false,
  showLanguageSwitch = false,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const { t, lang } = useI18n();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const all = groups.flatMap((g) => g.items);
  const current = all
    .filter((i) => isActive(pathname, i))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const currentSubLabel = current?.subItems
    ?.filter((s) => isSubActive(pathname, s))
    .sort((a, b) => b.href.length - a.href.length)[0]?.label;
  usePageTitle(
    currentSubLabel
      ? `${currentSubLabel} · ${portalLabel}`
      : current
      ? `${current.label} · ${portalLabel}`
      : portalLabel
  );

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawerOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const signOutButton = (extra = '') => (
    <button
      type="button"
      onClick={() => {
        setDrawerOpen(false);
        void onSignOut();
      }}
      disabled={signingOut}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-rule px-3 py-1.5 text-sm font-medium text-ink-soft hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 ${extra}`}
    >
      <LogOut className="h-4 w-4" aria-hidden="true" />
      {signingOut ? t('shell.signingOut') : t('shell.signOut')}
    </button>
  );

  const navGroups = (onNavigate?: () => void) =>
    groups.map((g, gi) => (
      <div key={gi} className="space-y-0.5">
        {g.label && <p className="px-3 pb-1 pt-2 text-xs font-semibold text-ink-muted dark:text-slate-400">{g.label}</p>}
        {g.items.map((item) => (
          <NavLink key={item.href} item={item} active={current?.href === item.href} onClick={onNavigate} />
        ))}
      </div>
    ));

  return (
    <div className="bkc-shell min-h-screen flex flex-col">
      <SandboxRibbon />
      <header className="sticky top-0 z-40 border-b border-[var(--bkc-rule)] bg-[var(--bkc-surface)]/95 backdrop-blur-md shadow-[0_1px_2px_rgba(10,34,57,0.03)]">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="md:hidden rounded-lg p-2 text-[var(--bkc-body)] hover:bg-[var(--bkc-surface-alt)]"
              aria-label={t('shell.openMenu')}
              aria-expanded={drawerOpen}
            >
              <Menu className="h-5 w-5" />
            </button>
            <Link href={homeHref} className="flex items-center gap-2.5 shrink-0" aria-label={`Bankscart ${portalLabel} home`}>
              <BankscartLogo variant="full" size="md" />
              <span className="hidden sm:inline text-xs font-semibold text-[var(--bkc-muted)] border-l border-[var(--bkc-rule)] pl-2.5">{portalLabel}</span>
            </Link>
          </div>
          <div className="flex items-center gap-2">
            {userLabel && <span className="hidden lg:inline text-sm text-[var(--bkc-muted)]">{userLabel}</span>}
            {notificationsHref && (
              <Link
                href={notificationsHref}
                className="relative rounded-lg p-2 text-[var(--bkc-body)] hover:bg-[var(--bkc-surface-alt)]"
                aria-label={unreadCount > 0 ? t('shell.notificationsUnread', { count: unreadCount }) : t('shell.notifications')}
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--bkc-primary)] ring-2 ring-white" />}
              </Link>
            )}
            {primaryAction && (
              <Link
                href={primaryAction.href}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bkc-btn-gradient px-4 py-2 text-sm font-semibold text-white"
              >
                {primaryAction.icon}
                {primaryAction.label}
              </Link>
            )}
            {showLanguageSwitch && <LanguageSwitch className="hidden sm:inline-flex" />}
            {signOutButton('hidden md:inline-flex')}
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1600px] flex-1">
        <aside className="hidden md:flex w-56 shrink-0 flex-col gap-2 border-r border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-3">
          <nav aria-label={`${portalLabel} navigation`} className="space-y-1">{navGroups()}</nav>
          {sidebarNote && <div className="mt-auto border-t border-[var(--bkc-rule)] px-3 pt-3 text-xs leading-snug text-[var(--bkc-muted)]">{sidebarNote}</div>}
        </aside>

        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true" aria-label={t('shell.menu')}>
            <button type="button" aria-label={t('shell.closeMenu')} className="fixed inset-0 bg-ink/50" onClick={() => setDrawerOpen(false)} />
            <div className="relative flex h-full w-72 flex-col gap-3 overflow-y-auto bg-white p-4 shadow-xl dark:bg-[#111827]">
              <div className="flex items-center justify-between border-b border-rule pb-3">
                <BankscartLogo variant="full" size="sm" />
                <button type="button" onClick={() => setDrawerOpen(false)} className="rounded-lg p-1 text-ink-muted hover:bg-slate-100" aria-label={t('shell.closeMenu')}>
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav aria-label={`${portalLabel} navigation`} className="space-y-2">{navGroups(() => setDrawerOpen(false))}</nav>
              <div className="mt-auto space-y-2 border-t border-rule pt-3">
                {showLanguageSwitch && <LanguageSwitch className="w-full justify-center" />}
                {signOutButton('w-full justify-center')}
              </div>
            </div>
          </div>
        )}

        <main id="main" className="min-w-0 flex-1 p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:p-8 md:pb-10">
          {current?.subItems && current.subItems.length > 1 && (
            <nav
              aria-label={`${current.label} sections`}
              className="mb-5 flex gap-1 overflow-x-auto snap-x snap-proximity border-b border-[var(--bkc-rule)] pr-6 bkc-no-scrollbar bkc-scroll-fade"
            >
              {current.subItems.map((sub) => {
                const subActive =
                  current.subItems
                    ?.filter((s) => isSubActive(pathname, s))
                    .sort((a, b) => b.href.length - a.href.length)[0]?.href === sub.href;
                return (
                  <Link
                    key={sub.href}
                    href={sub.href}
                    aria-current={subActive ? 'page' : undefined}
                    className={`shrink-0 snap-start whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors -mb-px ${
                      subActive
                        ? 'border-[var(--bkc-primary)] text-[var(--bkc-primary-hover)] dark:text-[#56ccf2]'
                        : 'border-transparent text-[var(--bkc-body)] hover:text-[var(--bkc-ink)]'
                    }`}
                  >
                    {sub.label}
                  </Link>
                );
              })}
            </nav>
          )}
          {children}
          <footer className="mt-10 border-t border-rule pt-4 text-xs leading-relaxed text-ink-muted dark:border-slate-800 dark:text-slate-400">
            {lang === 'hi' ? (
              <>
                <p>{t('shell.registeredName')}</p>
                <p className="mt-1">{t('shell.rbiCaveat')}</p>
                <p className="mt-1 italic">{t('lang.legalNote')}</p>
                <p lang="en" className="mt-1">{REGISTERED_NAME_LINE} {RBI_CAVEAT}</p>
              </>
            ) : (
              <>
                <p>{REGISTERED_NAME_LINE}</p>
                <p className="mt-1">{RBI_CAVEAT}</p>
              </>
            )}
            <p className="mt-1">
              <Link href="/portfolio-performance" className="font-medium text-brand-700 hover:underline dark:text-brand-300">{t('shell.portfolioPerformance')}</Link>
              {' · '}
              <Link href="/help" className="font-medium text-brand-700 hover:underline dark:text-brand-300">{t('shell.helpCentre')}</Link>
            </p>
          </footer>
        </main>
      </div>

      {mobileTabs && mobileTabs.length > 0 && (
        <nav
          aria-label={t('shell.quickNav')}
          className="fixed inset-x-0 bottom-0 z-30 grid border-t border-[var(--bkc-rule)] bg-[var(--bkc-surface)] pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(10,34,57,0.06)] md:hidden"
          style={{ gridTemplateColumns: `repeat(${mobileTabs.length}, minmax(0, 1fr))` }}
        >
          {mobileTabs.map((item) => {
            const active = isActive(pathname, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] transition-colors ${
                  active
                    ? 'font-bold text-[var(--bkc-primary-hover)] dark:text-[#56ccf2] bg-[var(--bkc-primary-soft)]/50'
                    : 'font-semibold text-[var(--bkc-body)] hover:text-[var(--bkc-ink)]'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-5 top-0 h-[3px] rounded-b-full bg-[var(--bkc-primary)]"
                  />
                )}
                <span aria-hidden="true" className="[&>svg]:h-5 [&>svg]:w-5">{item.icon}</span>
                <span>{item.short || item.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
