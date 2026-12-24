'use client';

// =============================================================================
// Public site header. A normal website header: brand, section links, Sign in / Get started.
// The sandbox "persona" switcher is gone — portals are reached only by signing in, and the server
// decides which portal an account may use (staff sign in through the same page).
// =============================================================================

import React, { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Menu, X, Sun, Moon, HelpCircle } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { BankscartLogo } from '../brand/BankscartLogo';
import { LanguageSwitch, useI18n } from '@/lib/i18n/client';

export const PUBLIC_SECTIONS = [
  { id: 'how-it-works', label: 'How it works' },
  { id: 'model-a', label: 'You choose' },
  { id: 'safeguards', label: 'Safeguards' },
  { id: 'faq', label: 'FAQ' },
] as const;

function watchTheme(changed: () => void): () => void {
  const seen = new MutationObserver(changed);
  seen.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => seen.disconnect();
}

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  openGrievance?: () => void;
  /** On public pages other than the home page: go to that section of the home page. */
  onSection?: (id: string) => void;
}

export function Header({ activeTab, setActiveTab, openGrievance, onSection }: HeaderProps) {
  const { tp } = useI18n();
  // The theme lives on <html>. The server cannot know it, so the first render says "light" and React corrects it after.
  const isDarkTheme = useSyncExternalStore(watchTheme, () => document.documentElement.classList.contains('dark'), () => false);
  const [menuOpen, setMenuOpen] = useState(false);

  const toggleTheme = () => {
    const nextIsDark = !isDarkTheme;
    document.documentElement.classList.toggle('dark', nextIsDark);
    try {
      localStorage.setItem('bankscart-theme', nextIsDark ? 'dark' : 'light');
      localStorage.setItem('ldc-theme', nextIsDark ? 'dark' : 'light');
    } catch {
      // Storage unavailable (private mode): the theme still applies for this visit.
    }
  };

  const goToSection = (id: string) => {
    setMenuOpen(false);
    if (onSection) { onSection(id); return; }
    const scroll = () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (activeTab !== 'public_overview') {
      setActiveTab('public_overview');
      window.setTimeout(scroll, 50);
    } else {
      scroll();
    }
  };

  const goHome = () => {
    setMenuOpen(false);
    setActiveTab('public_overview');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const iconBtn =
    'p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';

  return (
    <header className="sticky top-0 z-40 bg-white/90 dark:bg-[#0B0F19]/90 backdrop-blur-lg border-b border-rule/80 dark:border-slate-800/80 transition-colors">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-4">
          <button
            type="button"
            onClick={goHome}
            className="flex items-center gap-3 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded-lg"
            aria-label={tp('Bankscart home')}
          >
            <span className="sm:hidden"><BankscartLogo variant="mark" size="md" /></span>
            <span className="hidden sm:inline-flex">
              <BankscartLogo variant="full" size="md" />
            </span>
            <Badge variant="warning" size="sm" dot className="hidden sm:inline-flex">
              {tp('Sandbox')}
            </Badge>
          </button>

          <nav aria-label={tp('Main')} className="hidden lg:flex items-center gap-1 rounded-full bg-paper/80 dark:bg-slate-900/80 border border-rule/70 dark:border-slate-800 px-1.5 py-1">
            {PUBLIC_SECTIONS.map((s) => (
              <a
                key={s.id}
                href={`/#${s.id}`}
                onClick={(e) => { e.preventDefault(); goToSection(s.id); }}
                className="px-3.5 py-1.5 text-sm font-medium text-ink-soft dark:text-slate-300 hover:text-ink dark:hover:text-white rounded-full hover:bg-white dark:hover:bg-slate-800 transition-all whitespace-nowrap cursor-pointer"
              >
                {tp(s.label)}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <Link
              href="/login"
              className="hidden sm:inline-flex items-center whitespace-nowrap text-sm font-semibold px-3 py-1.5 min-h-[36px] rounded-lg text-ink dark:text-slate-200 hover:bg-paper dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              {tp('Sign in')}
            </Link>
            <Button variant="brand" size="sm" onClick={() => { setMenuOpen(false); setActiveTab('onboarding_flow'); }} className="whitespace-nowrap text-sm font-semibold px-4 py-1.5 min-h-[36px] shadow-sm shadow-brand-600/20">
              {tp('Get started')}
            </Button>
            <LanguageSwitch className="hidden sm:inline-flex" />
            {openGrievance && (
              <button type="button" onClick={openGrievance} aria-label={tp('Help and grievances')} title={tp('Help and grievances')} className={`hidden sm:inline-flex cursor-pointer ${iconBtn}`}>
                <HelpCircle className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDarkTheme ? tp('Switch to light theme') : tp('Switch to dark theme')}
              title={isDarkTheme ? tp('Switch to light theme') : tp('Switch to dark theme')}
              className={`cursor-pointer ${iconBtn}`}
            >
              {isDarkTheme ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label={menuOpen ? tp('Close menu') : tp('Open menu')}
              aria-expanded={menuOpen}
              aria-controls="public-mobile-menu"
              className={`lg:hidden cursor-pointer ${iconBtn}`}
            >
              {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {menuOpen && (
        <nav id="public-mobile-menu" aria-label={tp('Main')} className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]">
          <div className="max-w-6xl mx-auto px-4 py-3 flex flex-col">
            {PUBLIC_SECTIONS.map((s) => (
              <a key={s.id} href={`/#${s.id}`} onClick={(e) => { e.preventDefault(); goToSection(s.id); }}
                className="px-2 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                {tp(s.label)}
              </a>
            ))}
            <Link href="/portfolio-performance" onClick={() => setMenuOpen(false)} className="px-2 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">{tp('Portfolio performance')}</Link>
            <Link href="/help" onClick={() => setMenuOpen(false)} className="px-2 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">{tp('Help centre')}</Link>
            <Link href="/login" onClick={() => setMenuOpen(false)} className="px-2 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">{tp('Sign in')}</Link>
            {openGrievance && (
              <button type="button" onClick={() => { setMenuOpen(false); openGrievance(); }} className="text-left px-2 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                {tp('Help and grievances')}
              </button>
            )}
            <div className="px-2 py-2.5 sm:hidden"><LanguageSwitch /></div>
          </div>
        </nav>
      )}
    </header>
  );
}
