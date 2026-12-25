'use client';

// Phase 66: the single place the sandbox status is shown in signed-in portals (replaces page banners).
import React from 'react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n/client';

export function SandboxRibbon({ href = '/#safeguards' }: { href?: string }) {
  const { tp } = useI18n();
  return (
    <div role="note" className="w-full shrink-0 bg-caution-soft text-caution border-b border-caution/20 text-xs">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-1.5 flex items-center justify-between gap-3">
        <span>
          <strong className="font-semibold">{tp('Sandbox.')}</strong> {tp('No real money moves. Bankscart is not yet registered with the RBI.')}
        </span>
        <Link href={href} className="shrink-0 underline underline-offset-2 hover:no-underline">
          {tp('What this means')}
        </Link>
      </div>
    </div>
  );
}
