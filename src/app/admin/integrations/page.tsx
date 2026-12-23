'use client';

// Phase 82 (K1): read-only staff screen for GET /api/v1/admin/integrations.
//
// Shows whether each outside provider is connected, the live-money locks, and queue counts.
// The page never shows configuration values. The POST actions on this API (escrow run and
// ledger comparison) already have screens on /admin/reconciliation and /admin/ledger.

import React, { useCallback, useEffect, useState } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  AdminStatCard,
  StaffCode,
} from '@/components/admin/AdminComponents';
import { Card } from '@/components/ui/Card';
import { staffGet, StaffApiError } from '@/components/admin/useStaffRole';
import { formatIndiaDate, humanizeCode } from '@/lib/ui/format';

const LOCKS: Array<[string, string]> = [
  ['liveEscrowEnabled', 'Live escrow'],
  ['liveDisbursementEnabled', 'Live payouts'],
  ['liveCollectionsEnabled', 'Live collections'],
  ['liveESignEnabled', 'Live e-sign'],
  ['liveFineractPostingEnabled', 'Live ledger posting'],
];

function CountList({ title, counts }: { title: string; counts: Record<string, number> | undefined }) {
  const entries = Object.entries(counts || {});
  return (
    <Card className="p-4 space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-xs text-[var(--bkc-muted)]">None yet.</p>
      ) : (
        <ul className="text-sm space-y-1">
          {entries.map(([k, v]) => (
            <li key={k} className="flex justify-between gap-2"><span>{humanizeCode(k)}</span><span className="font-medium">{v}</span></li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// Phase 86: RBI (NBFC-P2P) Directions 2025 para 22(10) — platform and participant data must be stored and
// processed on hardware in India. Shows the provider and region names only.
const PROVIDER_NAMES: Record<string, string> = {
  NEON: 'Neon', AWS_RDS: 'AWS RDS', SUPABASE: 'Supabase', OCI: 'Oracle Cloud', AZURE: 'Azure', UNKNOWN: 'Database host',
};

function DataResidencyCard({ residency }: { residency: any }) {
  if (!residency) return null;
  const db = residency.database || {};
  const outside = db.inIndia === false;
  const who = PROVIDER_NAMES[db.provider] || 'Database host';
  const dbText = db.provider === 'LOCAL'
    ? 'On this server (local database)'
    : db.inIndia === true && db.basis === 'DECLARED'
    ? `${who}, declared as ${db.region} (the host name doesn't show it)`
    : db.inIndia === true
    ? `${who}, in India (${db.region})`
    : outside
    ? `${who}, outside India (${db.region})`
    : `${who}, region not shown: set DATABASE_REGION after confirming it with the provider`;
  return (
    <Card className={`p-4 space-y-2 ${outside ? 'border-rose-300' : ''}`}>
      <h2 className="text-base font-semibold">Where data is stored</h2>
      <ul className="text-sm space-y-1">
        <li className="flex justify-between gap-2"><span>Database</span><strong className={outside ? 'text-rose-700' : db.inIndia === true ? 'text-emerald-700' : ''}>{dbText}</strong></li>
        <li className="flex justify-between gap-2"><span>Session and rate-limit store</span><span>{residency.redis?.configured ? 'Confirm in the provider console that it is in Mumbai' : 'Not used (in-memory)'}</span></li>
      </ul>
      <p className="text-xs text-[var(--bkc-muted)]">
        RBI&apos;s P2P Directions (2025, para 22(10)) require all platform and participant data to be stored and processed in India.
        {outside ? ' Move the database to an Indian region before real customers are onboarded: see docs/operations/DATA_RESIDENCY_INDIA.md.' : ''}
      </p>
    </Card>
  );
}

export default function AdminIntegrationsPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);

  const load = useCallback(() => {
    setError(null);
    staffGet('/api/v1/admin/integrations')
      .then(setData)
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  // Load after the first render (not synchronously inside the effect).
  useEffect(() => { Promise.resolve().then(load); }, [load]);

  const gate = data?.gateStatus || {};
  const providers: any[] = Array.isArray(data?.providers) ? data.providers : [];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Integrations"
        description="Which outside services are connected, and whether live money movement is locked. Read only."
        breadcrumbs={[{ label: 'Integrations' }]}
      />
      {error && <AdminErrorState title="Couldn't load integration status" message={error.msg} forbidden={error.forbidden} onRetry={load} />}
      {!error && !data && <AdminLoadingSkeleton />}
      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <AdminStatCard label="Money environment" value={humanizeCode(gate.environment)} subtext={gate.environment} />
            <AdminStatCard label="RBI registration" value={humanizeCode(gate.rbiRegistrationStatus)} subtext={gate.isRbiApproved ? 'Recorded as granted' : 'Not granted'} />
            <AdminStatCard label="Net owned fund" value={humanizeCode(gate.nofStatus)} />
            <AdminStatCard label="Live money" value={gate.isCompletelyLocked ? 'Locked' : 'Partly open'} highlight={!gate.isCompletelyLocked} />
          </div>

          <Card className="p-4 space-y-2">
            <h2 className="text-base font-semibold">Live-money locks</h2>
            <ul className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2 text-sm">
              {LOCKS.map(([k, label]) => (
                <li key={k} className="rounded-lg border border-[var(--bkc-rule)] p-2">
                  {label}: <strong className={gate[k] ? 'text-rose-700' : 'text-emerald-700'}>{gate[k] ? 'ON' : 'Off'}</strong>
                </li>
              ))}
            </ul>
          </Card>

          <DataResidencyCard residency={data.dataResidency} />

          <Card className="p-4 space-y-2 overflow-x-auto">
            <h2 className="text-base font-semibold">Providers</h2>
            {providers.length === 0 ? (
              <AdminEmptyState title="No providers listed" description="The provider list is empty." />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[var(--bkc-muted)]"><th className="py-1">Provider</th><th>Area</th><th>Status</th><th>Last good check</th><th>Last failure</th><th>Live lock</th></tr>
                </thead>
                <tbody>
                  {providers.map((p) => (
                    <tr key={p.providerKey} className="border-t border-[var(--bkc-rule)] align-top">
                      <td className="py-1">{p.providerName}<div><StaffCode code={p.providerKey} /></div></td>
                      <td>{humanizeCode(p.category)}</td>
                      <td><AdminStatusBadge status={p.status} />{p.errorSummary && <div className="text-xs text-rose-700">{p.errorSummary}</div>}</td>
                      <td>{p.lastVerifiedAt ? formatIndiaDate(p.lastVerifiedAt, { withTime: true }) : '—'}</td>
                      <td>{p.lastFailureAt ? formatIndiaDate(p.lastFailureAt, { withTime: true }) : '—'}</td>
                      <td>{p.liveExecutionGateLocked ? 'Locked' : 'Open'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <CountList title="Loan agreements by e-sign state" counts={data.esignCounts} />
            <CountList title="Repayment mandates" counts={data.mandateCounts} />
            <CountList title="Outgoing messages queue" counts={data.outboxCounts} />
            <CountList
              title="Repayment schedules"
              counts={Object.fromEntries((data.scheduleStats || []).map((s: any) => [s.status, s.count]))}
            />
          </div>

          {Array.isArray(data.recentReconciliationBatches) && data.recentReconciliationBatches.length > 0 && (
            <Card className="p-4 space-y-2">
              <h2 className="text-base font-semibold">Latest escrow reconciliation runs</h2>
              <ul className="text-sm space-y-1">
                {data.recentReconciliationBatches.map((r: any) => (
                  <li key={String(r.id)} className="flex flex-wrap items-center gap-2">
                    {formatIndiaDate(r.business_date)} · run {r.run_number} · {r.matched_count} matched, {r.exception_count} to check <AdminStatusBadge status={r.status} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <p className="text-xs text-[var(--bkc-muted)]">Checked {formatIndiaDate(data.timestamp, { withTime: true })}.</p>
        </>
      )}
    </div>
  );
}
