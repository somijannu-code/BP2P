'use client';

// =============================================================================
// Mobile-only "Install Bankscart" prompt.
// - Android Chrome / Edge: handles beforeinstallprompt -> native Install sheet.
// - iPhone / iPad Safari: shows concise "Tap Share -> Add to Home Screen" guide.
// - Hidden when already running in standalone mode or after user dismisses.
// =============================================================================

import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { BankscartLogo } from '@/components/brand/BankscartLogo';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'bkc_pwa_install_dismissed_v1';

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

function isIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua) || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isSafari;
}

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [hi, setHi] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isStandaloneMode()) return;

    try {
      if (window.localStorage.getItem(DISMISS_KEY) === '1') return;
    } catch {
      return;
    }

    const syncLang = () => setHi(document.documentElement.lang === 'hi');
    syncLang();
    const obs = new MutationObserver(syncLang);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setDismissed(false);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setShowIosGuide(false);
      setDismissed(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    if (isIosSafari()) {
      setShowIosGuide(true);
      setDismissed(false);
    }

    return () => {
      obs.disconnect();
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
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

  if (dismissed || (!deferredPrompt && !showIosGuide)) return null;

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
            <p className="text-xs text-[#52637A] dark:text-slate-300 leading-snug">
              {hi
                ? 'तेज़ पहुँच के लिए अपनी होम स्क्रीन पर जोड़ें। केवल स्टैटिक फ़ाइलें कैश होती हैं।'
                : 'Add to your home screen for quick access. Only static assets are cached.'}
            </p>
          ) : (
            <p className="text-xs text-[#52637A] dark:text-slate-300 leading-snug flex flex-wrap items-center gap-1">
              {hi ? (
                <>
                  <span>टैप करें</span>
                  <Share className="inline h-3.5 w-3.5 text-[#0B6380]" aria-hidden="true" />
                  <strong>Share → Add to Home Screen</strong>
                </>
              ) : (
                <>
                  <span>Tap</span>
                  <Share className="inline h-3.5 w-3.5 text-[#0B6380]" aria-hidden="true" />
                  <strong>Share → Add to Home Screen</strong>
                </>
              )}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={hi ? 'बंद करें' : 'Dismiss'}
          className="shrink-0 rounded-lg p-1 text-[#52637A] hover:bg-slate-100 dark:hover:bg-slate-800"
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
