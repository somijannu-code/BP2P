'use client';

// /agreements/[id] is the staff tool for one agreement. Customers have their own agreement screens, so a borrower or
// lender who arrives here (an old link, or the address typed by hand) is taken there instead of being shown staff controls.
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LoanAgreementManagementConsole } from './LoanAgreementManagementConsole';

const CUSTOMER_SCREEN: Record<string, string> = { BORROWER: '/borrower/agreements', LENDER: '/lender/agreements' };

export function AgreementForRole({ agreementId }: { agreementId: string }) {
  const router = useRouter();
  const [staff, setStaff] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/api/v1/auth/session', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        const role = String(j?.session?.role || '');
        if (CUSTOMER_SCREEN[role]) router.replace(CUSTOMER_SCREEN[role]);
        else if (role) setStaff(true);
        else router.replace(`/login?next=${encodeURIComponent(`/agreements/${agreementId}`)}`);
      })
      .catch(() => { if (alive) router.replace('/login'); });
    return () => { alive = false; };
  }, [agreementId, router]);
  if (!staff) return <main className="p-8 text-center text-sm text-[var(--bkc-muted)]"><h1 className="sr-only">Loan agreement</h1>Opening the agreement…</main>;
  return <LoanAgreementManagementConsole agreementId={agreementId} />;
}
