'use client';

// Phase 90: a borrower's income position on its own, for any staff page about a borrower (for example the customer page).
// Usage: <IncomeCheckSummary participantId={id} />. Loads its own data; shows nothing to roles that may not see it.

import React, { useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { staffGet, StaffApiError } from '@/components/admin/useStaffRole';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { IncomeCheckHistory, IncomeFigures } from './underwriting/IncomeCheckPanel';

export function IncomeCheckSummary({ participantId }: { participantId: string | number }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ text: string; forbidden: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    staffGet(`/api/v1/admin/income-checks?participantId=${encodeURIComponent(String(participantId))}`)
      .then((j) => { if (alive) { setData(j); setError(null); } })
      .catch((e) => { if (alive) setError({ text: friendlyErrorMessage(e), forbidden: e instanceof StaffApiError && e.forbidden }); });
    return () => { alive = false; };
  }, [participantId]);

  if (error?.forbidden) return null;
  return (
    <Card className="space-y-3 p-5">
      <h2 className="text-base font-semibold text-[var(--bkc-ink)]">Income</h2>
      {error ? <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error.text}</p>
        : !data ? <div className="h-20 rounded-xl bkc-skeleton" role="status" aria-label="Loading" />
        : <><IncomeFigures income={data.income} /><IncomeCheckHistory checks={data.checks} /></>}
    </Card>
  );
}
