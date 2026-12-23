'use client';

// =============================================================================
// Mobile-only "Install Bankscart" prompt.
// - Never shown on first load: requires either 2nd visit OR >= 30s + >= 1 nav.
// - Never shown over an open sheet/modal or while focused in a form input.
// - Android Chrome / Edge: native beforeinstallprompt button.
// - iPhone / iPad Safari: "Share -> Add to Home Screen" hint.
// - Desktop: shows nothing.
// - Dismissal remembered for 30 days.
// =============================================================================

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Download, Share, X } from 'lucide-react';
import { BankscartLogo } from '@/components/brand/BankscartLogo';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_UNTIL_KEY = 'bkc_pwa_install_dismissed_until_v1';
const VISITS_KEY = 'bkc_pwa_visit_count_v1';
const SESSION_FLAG_KEY = 'bkc_pwa_visit_counted_v1';
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_ENGAGE_MS = 30 * 1000;

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 768;
}

function isIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isSafari;
}

function isOverlayOrFormActive(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return true;
  const tag = document.activeElement?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function PwaInstallPrompt() {
  const pathname = usePathname();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [eligible, setEligible] = useState(false);
  const [blockedByUi, setBlockedByUi] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [hi, setHi] = useState(false);

  const initialPathRef = useRef<string | null>(null);
  const navigatedRef = useRef(false);
  const timerDoneRef = useRef(false);

  // Track route navigation count after initial mount.
  useEffect(() => {
    if (initialPathRef.current === null) {
      initialPathRef.current = pathname;
      return;
    }
    if (pathname !== initialPathRef.current) {
      navigatedRef.current = true;
      if (timerDoneRef.current) setEligible(true);
    }
  }, [pathname]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isStandaloneMode()) return;
    if (!isMobileViewport()) return;

    // Respect 30-day dismissal window.
    try {
      const untilRaw = window.localStorage.getItem(DISMISS_UNTIL_KEY);
      if (untilRaw && Number(untilRaw) > Date.now()) return;
    } catch {
      return;
    }

    // Count distinct sessions/visits once per tab session.
    let visitCount = 1;
    try {
      visitCount = Number(window.localStorage.getItem(VISITS_KEY) || '0');
      if (!window.sessionStorage.getItem(SESSION_FLAG_KEY)) {
        visitCount += 1;
        window.localStorage.setItem(VISITS_KEY, String(visitCount));
        window.sessionStorage.setItem(SESSION_FLAG_KEY, '1');
      }
    } catch {
      visitCount = 1;
    }

    const syncLang = () => setHi(document.documentElement.lang === 'hi');
    const syncUiBlock = () => setBlockedByUi(isOverlayOrFormActive());
    const initRaf = window.requestAnimationFrame(() => {
      setDismissed(false);
      // Eligible on 2nd+ visit, OR after 30s AND at least 1 navigation.
      if (visitCount >= 2) {
        setEligible(true);
      }
      syncLang();
      syncUiBlock();
      if (isIosSafari()) {
        setShowIosGuide(true);
      }
    });

    const timer = window.setTimeout(() => {
      timerDoneRef.current = true;
      if (navigatedRef.current) setEligible(true);
    }, MIN_ENGAGE_MS);

    const langObs = new MutationObserver(syncLang);
    langObs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

    // Never show over an open sheet/modal or focused form field.
    const domObs = new MutationObserver(syncUiBlock);
    domObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'aria-modal'] });
    document.addEventListener('focusin', syncUiBlock);
    document.addEventListener('focusout', syncUiBlock);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setShowIosGuide(false);
      setDismissed(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    return () => {
      window.cancelAnimationFrame(initRaf);
      window.clearTimeout(timer);
      langObs.disconnect();
      domObs.disconnect();
      document.removeEventListener('focusin', syncUiBlock);
      document.removeEventListener('focusout', syncUiBlock);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_UNTIL_KEY, String(Date.now() + THIRTY_DAYS_MS));
    } catch {
      // Ignore storage errors.
    }
    setDismissed(true);
    setDeferredPrompt(null);
    setShowIosGuide(false);
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      dismiss();
    } else {
      setDeferredPrompt(null);
    }
  };

  if (dismissed || !eligible || blockedByUi || (!deferredPrompt && !showIosGuide)) return null;

  return (
    <aside
      aria-label={hi ? 'Bankscart इंस्टॉल करें' : 'Install Bankscart'}
      className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 md:hidden rounded-2xl border border-[#DCE6EE] dark:border-slate-700 bg-white dark:bg-[#0F1B29] shadow-[0_14px_34px_rgba(10,34,57,0.22)] p-3.5"
    >
      <div className="flex items-start gap-3">
        <div className="shrink-0 mt-0.5">
          <BankscartLogo variant="mark" size="md" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-bold text-[#0A2239] dark:text-white leading-tight">
            {hi ? 'Bankscart इंस्टॉल करें' : 'Install Bankscart'}
          </p>
          {deferredPrompt ? (
            <p className="text-xs text-[#31485E] dark:text-slate-300 leading-snug">
              {hi
                ? 'तेज़ पहुँच के लिए अपनी होम स्क्रीन पर जोड़ें। केवल स्टैटिक फ़ाइलें कैश होती हैं।'
                : 'Add to your home screen for quick access. Only static assets are cached.'}
            </p>
          ) : (
            <p className="text-xs text-[#31485E] dark:text-slate-300 leading-snug flex flex-wrap items-center gap-1">
              <span>{hi ? 'टैप करें' : 'Tap'}</span>
              <Share className="inline h-3.5 w-3.5 text-[#0B6380] dark:text-[#56ccf2]" aria-hidden="true" />
              <strong>Share → Add to Home Screen</strong>
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={hi ? 'बंद करें' : 'Dismiss'}
          className="shrink-0 rounded-lg p-1 text-[#31485E] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {deferredPrompt && (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={handleInstall}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#0D5E82] to-[#0A7380] px-4 py-2 text-xs font-semibold text-white shadow-sm"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {hi ? 'इंस्टॉल करें' : 'Install'}
          </button>
        </div>
      )}
    </aside>
  );
}
