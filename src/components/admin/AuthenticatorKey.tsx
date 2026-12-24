'use client';

// Phase 92: shows a new authenticator key to the person who will use it: open it in an app on this phone, or type
// it in groups of four. (No QR code: the platform has no QR generator, and the key must not go to an outside one.)

import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';

export function AuthenticatorKey({ secret, otpauthUri, account }: { secret: string; otpauthUri: string; account: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3 text-sm text-[var(--bkc-body)]">
      <ol className="list-decimal space-y-1 pl-5">
        <li>Open an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.</li>
        <li>Choose to add an account, then to enter a setup key. Use the name <strong className="[overflow-wrap:anywhere]">{account}</strong> and this key.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)] p-3">
        <p className="text-xs font-semibold text-[var(--bkc-muted)]" id="authenticator-key-label">Setup key</p>
        <p aria-labelledby="authenticator-key-label" className="mt-1 select-all break-words font-mono text-base tracking-wider text-[var(--bkc-ink)]">
          {(secret.match(/.{1,4}/g) || []).join(' ')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(secret).then(() => setCopied(true)).catch(() => setCopied(false)); }}>
          {copied ? 'Copied' : 'Copy key'}
        </Button>
        <a href={otpauthUri} className="text-sm font-semibold text-[var(--bkc-primary)] underline underline-offset-2">On this phone? Open in your app</a>
      </div>
      <p className="text-xs text-[var(--bkc-muted)]">Never share this key. Anyone who has it can make your codes.</p>
    </div>
  );
}
