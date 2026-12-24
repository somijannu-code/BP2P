'use client';

// Phase 91: marks for collection screens while a borrower has an open "trouble paying" request.
// <PaymentHelpFlag agreementId={id} /> beside one loan; <PaymentHelpBanner /> at the top of a page. Shows nothing when
// there is no open request or the viewer cannot see them.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { staffGet } from './useStaffRole';
import { formatIndiaDate } from '@/lib/ui/format';

interface Flag { agreementId: string; reference: string; promisedOn: string | null; hasContactPlan: boolean }
let shared: { at: number; flags: Promise<Flag[]> } | null = null;
/** One request serves every mark on the page. */
function flagsNow(): Promise<Flag[]> {
  if (!shared || Date.now() - shared.at > 10_000) shared = { at: Date.now(), flags: staffGet<{ flags: Flag[] }>('/api/v1/admin/payment-help/flags').then((d) => d.flags || []).catch(() => []) };
  return shared.flags;
}
function useFlags(): Flag[] {
  const [flags, setFlags] = useState<Flag[]>([]);
  useEffect(() => { let alive = true; void flagsNow().then((f) => { if (alive) setFlags(f); }); return () => { alive = false; }; }, []);
  return flags;
}
const box = 'rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-caution-soft)] p-3 text-sm text-[var(--bkc-caution)]';

/** `compact`: a short mark for a table row; the full text shows once the row is opened. */
export function PaymentHelpFlag({ agreementId, compact = false }: { agreementId: string | number; compact?: boolean }) {
  const f = useFlags().find((x) => x.agreementId === String(agreementId));
  if (!f) return null;
  if (compact) return <span className="mt-1 inline-flex rounded-full bg-[var(--bkc-caution-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--bkc-caution)]">Trouble paying</span>;
  return (
    <p className={box}>
      The borrower told us they have trouble paying ({f.reference}). {f.hasContactPlan ? 'Follow the contact plan you agreed.' : 'Read their message before contacting them.'}{f.promisedOn ? ` They promised to pay on ${formatIndiaDate(f.promisedOn)}.` : ''}{' '}
      <Link href="/admin/payment-help" className="font-semibold underline">Open Trouble paying</Link>
    </p>
  );
}

export function PaymentHelpBanner() {
  const n = useFlags().length;
  if (n === 0) return null;
  return <p className={box}>{n === 1 ? '1 borrower has' : `${n} borrowers have`} told us they have trouble paying. Read their messages before contacting them. <Link href="/admin/payment-help" className="font-semibold underline">Open Trouble paying</Link></p>;
}
