'use client';

// =============================================================================
// Phase 66: one signed-in shell for every portal (borrower, lender, staff).
// Sandbox ribbon · plain header · grouped sidebar · mobile drawer + bottom tabs ·
// per-screen browser titles · a real <button> for sign-out.
// =============================================================================

import React, { useEffect, useState } from 'react';
import { usePublicCompany } from '@/lib/company/client';
import { registeredNameLine } from '@/lib/company/details';
import { RBI_CAVEAT, REGISTERED_NAME_LINE } from '@/lib/reporting/rbi-disclosures';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, ChevronRight, LogOut, Menu, PanelLeftClose, PanelLeftOpen, ShieldCheck, X } from 'lucide-react';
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
  /** Phase 95: the staff console's search, shown in the header. */
  headerSearch?: React.ReactNode;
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

function NavLink({
  item,
  active,
  collapsed = false,
  pathname,
  onClick,
}: {
  item: PortalNavItem;
  active: boolean;
  collapsed?: boolean;
  pathname?: string | null;
  onClick?: () => void;
}) {
  const bestSubHref =
    active && item.subItems && item.subItems.length > 1
      ? item.subItems
          .filter((s) => isSubActive(pathname ?? null, s))
          .sort((a, b) => b.href.length - a.href.length)[0]?.href
      : undefined;

  return (
    <div className="space-y-0.5">
      <Link
        href={item.href}
        onClick={onClick}
        title={collapsed ? item.label : undefined}
        aria-label={collapsed ? item.label : undefined}
        aria-current={active ? 'page' : undefined}
        className={`group relative flex items-center rounded-xl text-sm transition-all bkc-touch-target ${
          collapsed ? 'justify-center px-2 py-2' : 'gap-2.5 px-2.5 py-2'
        } ${
          active
            ? 'bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary-hover)] font-bold dark:text-[#56ccf2] shadow-[0_1px_2px_rgba(11,99,128,0.08)]'
            : 'font-medium text-[var(--bkc-body)] hover:bg-[var(--bkc-surface-alt)] hover:text-[var(--bkc-ink)]'
        }`}
      >
        {active && !collapsed && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[var(--bkc-primary)]"
          />
        )}
        <span
          aria-hidden="true"
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors [&>svg]:h-4 [&>svg]:w-4 ${
            active
              ? 'bg-[var(--bkc-primary)] text-white shadow-[0_2px_6px_rgba(11,99,128,0.28)]'
              : 'bg-[var(--bkc-surface-alt)]/70 text-[var(--bkc-muted)] group-hover:bg-[var(--bkc-surface)] group-hover:text-[var(--bkc-primary)]'
          }`}
        >
          {item.icon}
        </span>
        {!collapsed && (
          <>
            <span className="truncate flex-1">{item.label}</span>
            {active && item.subItems && item.subItems.length > 1 && (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 rotate-90 text-[var(--bkc-primary)]/80" aria-hidden="true" />
            )}
          </>
        )}
      </Link>

      {/* Nested sub-links shown under the active section when expanded */}
      {!collapsed && active && item.subItems && item.subItems.length > 1 && (
        <div className="ml-[25px] mt-1 space-y-0.5 border-l border-[var(--bkc-rule)] pl-3">
          {item.subItems.map((sub) => {
            const subActive = bestSubHref === sub.href;
            return (
              <Link
                key={sub.href}
                href={sub.href}
                onClick={onClick}
                aria-current={subActive ? 'page' : undefined}
                className={`block truncate rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                  subActive
                    ? 'bg-[var(--bkc-surface-alt)] font-semibold text-[var(--bkc-primary-hover)] dark:text-[#56ccf2]'
                    : 'font-medium text-[var(--bkc-muted)] hover:bg-[var(--bkc-surface-alt)]/60 hover:text-[var(--bkc-ink)]'
                }`}
              >
                {sub.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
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
  headerSearch,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const { t, tp, lang } = useI18n();
  const { company } = usePublicCompany();
  const nameLine = company ? registeredNameLine(company) : REGISTERED_NAME_LINE;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      try {
        if (window.localStorage.getItem('bkc_sidebar_collapsed_v1') === '1') {
          setSidebarCollapsed(true);
        }
      } catch {
        // Ignore storage errors.
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('bkc_sidebar_collapsed_v1', next ? '1' : '0');
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };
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
    const main = document.getElementById('main');
    if (main) main.scrollTop = 0;
  }, [pathname]);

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

  const navGroups = (onNavigate?: () => void, collapsed = false) =>
    groups.map((g, gi) => (
      <div
        key={gi}
        className={`space-y-1 ${gi > 0 ? 'pt-3 mt-3 border-t border-[var(--bkc-rule)]' : ''}`}
      >
        {g.label && !collapsed && (
          <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--bkc-muted)]">
            {g.label}
          </p>
        )}
        {g.items.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            active={current?.href === item.href}
            collapsed={collapsed}
            pathname={pathname}
            onClick={onNavigate}
          />
        ))}
      </div>
    ));

  return (
    <div className="bkc-shell min-h-screen md:h-screen md:overflow-hidden flex flex-col">
      <SandboxRibbon />
      <header className="sticky top-0 md:static shrink-0 z-40 border-b border-[var(--bkc-rule)] bg-[var(--bkc-surface)] shadow-[0_1px_2px_rgba(10,34,57,0.04)]">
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
              <span className="sm:hidden"><BankscartLogo variant="full" size="sm" /></span>
              <span className="hidden sm:inline-flex"><BankscartLogo variant="full" size="md" /></span>
              <span className="hidden sm:inline text-xs font-semibold text-[var(--bkc-muted)] border-l border-[var(--bkc-rule)] pl-2.5">{portalLabel}</span>
            </Link>
          </div>
          <div className="flex items-center gap-2">
            {headerSearch}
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

      <div className="mx-auto flex w-full max-w-[1600px] flex-1 md:min-h-0">
        <aside
          className={`hidden md:flex md:h-full md:min-h-0 shrink-0 flex-col border-r border-[var(--bkc-rule)] bg-[var(--bkc-surface)] transition-[width] duration-200 ease-out ${
            sidebarCollapsed ? 'w-[76px] p-2.5' : 'w-64 p-3.5'
          }`}
        >
          {/* Portal Header & Collapse Toggle */}
          <div
            className={`mb-3 flex items-center ${
              sidebarCollapsed ? 'justify-center' : 'justify-between px-1.5'
            }`}
          >
            {!sidebarCollapsed && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bkc-surface-alt)] px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--bkc-body)] border border-[var(--bkc-rule)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--bkc-primary)]" aria-hidden="true" />
                {portalLabel}
              </span>
            )}
            <button
              type="button"
              onClick={toggleSidebar}
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
              title={sidebarCollapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
              className="rounded-lg p-1.5 text-[var(--bkc-muted)] hover:bg-[var(--bkc-surface-alt)] hover:text-[var(--bkc-ink)] transition-colors"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Scrollable Navigation */}
          <nav
            aria-label={`${portalLabel} navigation`}
            className="flex-1 min-h-0 overflow-y-auto pr-0.5 bkc-no-scrollbar space-y-1"
          >
            {navGroups(undefined, sidebarCollapsed)}
          </nav>

          {/* Bottom Note Card */}
          {sidebarNote && !sidebarCollapsed && (
            <div className="mt-3 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)]/75 p-3 text-xs leading-relaxed text-[var(--bkc-body)]">
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--bkc-primary)]" aria-hidden="true" />
                <span>{sidebarNote}</span>
              </div>
            </div>
          )}
        </aside>

        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true" aria-label={t('shell.menu')}>
            <button type="button" aria-label={t('shell.closeMenu')} className="fixed inset-0 bg-[#08111b]/60 backdrop-blur-[1px]" onClick={() => setDrawerOpen(false)} />
            <div className="relative flex h-full w-72 max-w-[85vw] flex-col gap-3 overflow-y-auto rounded-r-2xl bg-[var(--bkc-surface)] p-4 shadow-[var(--bkc-shadow-lg)]">
              <div className="flex items-center justify-between border-b border-[var(--bkc-rule)] pb-3">
                <div className="flex items-center gap-2">
                  <BankscartLogo variant="full" size="sm" />
                  <span className="rounded-full bg-[var(--bkc-surface-alt)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[var(--bkc-body)]">
                    {portalLabel}
                  </span>
                </div>
                <button type="button" onClick={() => setDrawerOpen(false)} className="rounded-lg p-1.5 text-[var(--bkc-muted)] hover:bg-[var(--bkc-surface-alt)] hover:text-[var(--bkc-ink)]" aria-label={t('shell.closeMenu')}>
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav aria-label={`${portalLabel} navigation`} className="flex-1 overflow-y-auto bkc-no-scrollbar space-y-1">
                {navGroups(() => setDrawerOpen(false), false)}
              </nav>
              <div className="mt-auto space-y-2 border-t border-[var(--bkc-rule)] pt-3">
                {sidebarNote && (
                  <p className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)]/75 px-3 py-2 text-[11px] leading-snug text-[var(--bkc-body)]">
                    {sidebarNote}
                  </p>
                )}
                {showLanguageSwitch && <LanguageSwitch className="w-full justify-center" />}
                {signOutButton('w-full justify-center')}
              </div>
            </div>
          </div>
        )}

        <main id="main" className="min-w-0 flex-1 md:h-full md:overflow-y-auto p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:p-8 md:pb-10">
          {current?.subItems && current.subItems.length > 1 && (
            <nav
              aria-label={`${current.label} sections`}
              className={`mb-5 flex gap-1 overflow-x-auto snap-x snap-proximity border-b border-[var(--bkc-rule)] pr-6 bkc-no-scrollbar bkc-scroll-fade ${
                sidebarCollapsed ? '' : 'md:hidden'
              }`}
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
                {!company && <p>{t('shell.registeredName')}</p>}
                <p className="mt-1">{t('shell.rbiCaveat')}</p>
                <p className="mt-1 italic">{t('lang.legalNote')}</p>
                <p lang="en" className="mt-1">{nameLine} {RBI_CAVEAT}</p>
              </>
            ) : (
              <>
                <p>{nameLine}</p>
                <p className="mt-1">{RBI_CAVEAT}</p>
              </>
            )}
            <p className="mt-1">
              <Link href="/portfolio-performance" className="font-medium text-brand-700 hover:underline dark:text-brand-300">{t('shell.portfolioPerformance')}</Link>
              {' · '}
              <Link href="/help" className="font-medium text-brand-700 hover:underline dark:text-brand-300">{t('shell.helpCentre')}</Link>
              {[['/terms', 'Terms of service'], ['/privacy', 'Privacy notice'], ['/contact', 'Contact and complaints']].map(([href, label]) => (
                <React.Fragment key={href}>{' · '}<Link href={href} className="font-medium text-brand-700 hover:underline dark:text-brand-300">{tp(label)}</Link></React.Fragment>
              ))}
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
