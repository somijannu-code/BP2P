'use client';

// =============================================================================
// First-open 3-screen welcome carousel for new lenders.
// Shown once per user (persisted in localStorage). Honest Model A wording:
// no return figures, no assured returns, no auto-invest or pooling.
// =============================================================================

import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import {
  WelcomeIllustration,
  IdentityCheckIllustration,
  NoLoansIllustration,
} from '@/components/ui/Illustrations';
import { useI18n } from '@/lib/i18n/client';

export interface LenderWelcomeCarouselProps {
  /** Stable key scoped to the signed-in lender (id or email). */
  userKey: string;
}

const STORAGE_PREFIX = 'bkc_lender_welcome_seen_v1_';

export function LenderWelcomeCarousel({ userKey }: LenderWelcomeCarouselProps) {
  const { tp } = useI18n();
  const [open, setOpen] = useState(false);
  const [slide, setSlide] = useState(0);

  const storageKey = `${STORAGE_PREFIX}${userKey || 'default'}`;

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      try {
        const seen = window.localStorage.getItem(storageKey);
        if (!seen) {
          setOpen(true);
        }
      } catch {
        // If storage is blocked, fail quietly rather than nagging on every load.
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [storageKey]);

  const dismiss = () => {
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage quota / privacy errors.
    }
    setOpen(false);
  };

  const slides = [
    {
      illustration: <WelcomeIllustration size={156} />,
      eyebrow: tp('Step 1 of 3'),
      title: tp('You choose every loan'),
      body: tp('Review each borrower request and pick the exact loans you want to fund. Bankscart never pools your money or invests automatically.'),
      note: tp('Model A · Individual borrower selection'),
    },
    {
      illustration: <IdentityCheckIllustration size={156} />,
      eyebrow: tp('Step 2 of 3'),
      title: tp('Money moves through escrow'),
      body: tp('Funds move through a bank-operated escrow account overseen by a trustee once appointed. In this sandbox, all transfers are simulated — there is no wallet or standing balance.'),
      note: tp('Sandbox: no real money moves'),
    },
    {
      illustration: <NoLoansIllustration size={156} />,
      eyebrow: tp('Step 3 of 3'),
      title: tp('Risks and limits'),
      body: tp('P2P lending carries risk, including loss of principal. You can lend up to ₹50,000 per borrower across all P2P platforms, and ₹10,00,000 overall without a CA net-worth certificate (₹50,00,000 with one).'),
      note: tp('No assured returns · Principal is at risk'),
    },
  ];

  const current = slides[slide];
  const isLast = slide === slides.length - 1;

  const handleNext = () => {
    if (isLast) {
      dismiss();
    } else {
      setSlide((prev) => Math.min(prev + 1, slides.length - 1));
    }
  };

  return (
    <BottomSheet
      isOpen={open}
      onClose={dismiss}
      title={tp('Welcome to Bankscart')}
      description={tp('Three quick facts before you browse loans')}
      maxWidth="md"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <button
            type="button"
            onClick={dismiss}
            className="rounded-xl px-3 py-2 text-sm font-semibold text-[var(--bkc-muted)] hover:bg-[var(--bkc-surface-alt)] hover:text-[var(--bkc-ink)] transition-colors"
          >
            {tp('Skip')}
          </button>
          <Button
            variant="gradient"
            size="sm"
            onClick={handleNext}
            rightIcon={isLast ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            {isLast ? tp('Start browsing') : tp('Continue')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col items-center text-center py-2 space-y-4">
        <BankscartLogo variant="full" size="sm" />
        <div className="py-1">{current.illustration}</div>
        <span className="inline-flex items-center rounded-full bg-[var(--bkc-primary-soft)] px-3 py-1 text-xs font-semibold text-[var(--bkc-primary)]">
          {current.eyebrow}
        </span>
        <div className="space-y-2 max-w-sm">
          <h3 className="text-xl font-bold tracking-tight text-[var(--bkc-ink)]">
            {current.title}
          </h3>
          <p className="text-sm leading-relaxed text-[var(--bkc-body)]">
            {current.body}
          </p>
        </div>
        <div className="w-full rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)] px-3.5 py-2.5 text-xs font-semibold text-[var(--bkc-muted)]">
          {current.note}
        </div>
        <div className="flex items-center justify-center gap-2 pt-1" role="tablist" aria-label={tp('Welcome slides')}>
          {slides.map((s, idx) => (
            <button
              key={s.eyebrow}
              type="button"
              role="tab"
              aria-selected={idx === slide}
              aria-label={s.eyebrow}
              onClick={() => setSlide(idx)}
              className={`h-2 rounded-full transition-all ${
                idx === slide
                  ? 'w-7 bg-[var(--bkc-primary)]'
                  : 'w-2 bg-[var(--bkc-rule-strong)] hover:bg-[var(--bkc-muted)]'
              }`}
            />
          ))}
        </div>
      </div>
    </BottomSheet>
  );
}
