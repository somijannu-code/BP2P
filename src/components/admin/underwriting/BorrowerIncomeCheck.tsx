'use client';

// The two-person income check on a borrower's page, the same one as on a loan request, for borrowers with or without a request.
import React, { useCallback, useEffect, useState } from 'react';
import { IncomeCheckPanel } from './IncomeCheckPanel';
import { staffGet } from '@/components/admin/useStaffRole';
import { Card } from '@/components/ui/Card';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export function BorrowerIncomeCheck({ participantId, onChanged }: { participantId: string; onChanged?: () => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const load = useCallback(() => {
    staffGet(`/api/v1/admin/income-checks?participantId=${encodeURIComponent(participantId)}`).then((d) => { setData(d); setError(null); }).catch((e) => setError(friendlyErrorMessage(e)));
  }, [participantId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  if (error) return <Card className="p-5 text-sm text-[var(--bkc-muted)]">Income: {error}</Card>;
  if (!data) return null;
  return (
    <div className="space-y-3">
      {done && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">{done}</p>}
      <IncomeCheckPanel
        participantId={participantId}
        income={{ ...data.income, checks: data.checks }}
        documents={data.documents}
        viewer={{ userId: data.viewer.userId, canRecordIncome: data.viewer.canRecord, canCheckIncome: data.viewer.canDecide }}
        onDone={(m) => { setDone(m); load(); onChanged?.(); }}
        onOpened={load}
      />
    </div>
  );
}
