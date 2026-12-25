'use client';

// Phase 93: customers checked again against the sanctions lists, and the possible matches two people decide.

import React from 'react';
import Link from 'next/link';
import { AdminEmptyState, AdminPageHeader } from '@/components/admin/AdminComponents';
import { ActionNotice } from '@/components/admin/ReasonField';
import { HomeMinistryList } from '@/components/admin/HomeMinistryList';
import { Chip, NeedsUpdate083, ReasonActions, useAction, useRegister } from '@/components/admin/RegisterParts';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { formatIndiaDate } from '@/lib/ui/format';

const API = '/api/v1/admin/rescreening';
const RUN: Record<string, { text: string; tone: 'ok' | 'warn' | 'bad' | 'plain' }> = {
  COMPLETED: { text: 'Finished', tone: 'ok' }, RUNNING: { text: 'Part done', tone: 'warn' }, STOPPED: { text: 'Stopped', tone: 'bad' }, SUPERSEDED: { text: 'Replaced by a newer check', tone: 'plain' },
};

function RunNow({ onDone }: { onDone: () => void }) {
  const { notice, busy, run } = useAction(onDone);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => run('/api/v1/admin/jobs/run', { job: 'UN_SANCTIONS_REFRESH' }, 'The reload has run. The lists below show the result.')}>Reload the UN list</Button>
        <Button isLoading={busy} onClick={() => run('/api/v1/admin/jobs/run', { job: 'CUSTOMER_RESCREENING' }, 'The check has run if one was due. The latest result is below.')}>Check customers now</Button>
      </div>
      <ActionNotice notice={notice} />
    </div>
  );
}

function Match({ m, onDone }: { m: any; onDone: () => void }) {
  const { notice, busy, run } = useAction(onDone);
  const seen = m.recommendation && { outcome: m.recommendation.outcome, at: m.recommendation.at };
  return (
    <Card className="space-y-3 p-4 text-sm">
      <div className="space-y-1">
        <p className="break-words font-semibold text-[var(--bkc-ink)]"><Link className="underline underline-offset-2" href={`/admin/${m.kind === 'Borrower' ? 'borrowers' : 'lenders'}/${m.participantId}`}>{m.name}</Link> · {m.kind} {m.participantId}</p>
        <p className="text-[var(--bkc-muted)]">{m.dateOfBirth ? `Born ${formatIndiaDate(m.dateOfBirth)} · ` : ''}opened {formatIndiaDate(m.openedAt)}</p>
        {m.matches.length ? m.matches.map((x: any) => <p key={`${x.list}${x.reference}`} className="break-words">{x.spelledDifferently ? 'Similar spelling to' : 'Matches'} <strong>{x.name}</strong>{x.matchedAs ? ` (also listed as ${x.matchedAs})` : ''}, {x.list}, reference {x.reference}</p>) : !m.nameNotComparable && !m.listsUnavailable ? <p>Found when the customer joined. No list entry was kept with the case.</p> : null}
        {m.nameNotComparable && <p>Part of this name is not plain English letters, so it can&apos;t be compared automatically. Compare it with the lists by hand.</p>}
        {m.listsUnavailable && <p>The lists were missing or out of date when this customer was checked. Compare the name with today&apos;s lists by hand.</p>}
      </div>
      <p className="rounded-xl bg-[var(--bkc-caution-soft)] p-3 text-[var(--bkc-caution)]">
        Recommended: compare date of birth, address and ID with the list entry today. If it may be the same person, block new business and follow the UAPA section 51A steps. Nothing is blocked automatically. Do not tell the customer.
      </p>
      {!m.recommendation ? (
        <ReasonActions label="What you checked" busy={busy} actions={[
          { label: 'Not the same person', run: (notes) => run(API, { caseId: m.id, seenKey: m.seenKey, step: 'RECOMMEND', samePerson: false, notes }, 'Sent to a second person to decide.') },
          { label: 'Same person', danger: true, run: (notes) => run(API, { caseId: m.id, seenKey: m.seenKey, step: 'RECOMMEND', samePerson: true, notes }, 'Sent to a second person to decide.') },
        ]} />
      ) : (
        <div className="space-y-3">
          <p className="break-words"><strong>{m.recommendation.outcome === 'SAME_PERSON' ? 'Recommended: same person.' : 'Recommended: not the same person.'}</strong> {m.recommendation.notes}</p>
          {m.recommendation.byMe ? <p className="text-[var(--bkc-muted)]">A different person must decide.</p> : (
            <ReasonActions label="Your reason" busy={busy} actions={[
              { label: 'Agree', run: (notes) => run(API, { caseId: m.id, seenKey: m.seenKey, step: 'DECIDE', agree: true, seen, notes }, 'Decided.') },
              { label: 'Send back', run: (notes) => run(API, { caseId: m.id, seenKey: m.seenKey, step: 'DECIDE', agree: false, seen, notes }, 'Sent back for another look.') },
            ]} />
          )}
        </div>
      )}
      <ActionNotice notice={notice} />
    </Card>
  );
}

export default function RescreeningPage() {
  const { data, load, gate } = useRegister<any>(API);
  if (gate) return gate;
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Customer re-checks" description="Every customer is checked again when the sanctions lists change, and at least every 30 days." breadcrumbs={[{ label: 'Customer re-checks' }]} />
      {!data.schemaReady ? <NeedsUpdate083 /> : (
        <>
          <Card className="space-y-4 p-5 text-sm">
            <h2 className="text-base font-bold text-[var(--bkc-ink)]">Lists</h2>
            <ul className="space-y-2">
              {data.lists.sources.map((s: any) => (
                <li key={s.name} className="flex flex-wrap items-center justify-between gap-2"><span>{s.name}<span className="block text-xs text-[var(--bkc-muted)]">{s.refreshedAt ? `Loaded ${formatIndiaDate(s.refreshedAt, { withTime: true })}` : 'No list on file yet'}</span></span><Chip tone={s.ok ? 'ok' : 'bad'}>{s.ok ? 'Up to date' : s.refreshedAt ? 'Too old to use' : 'Never loaded'}</Chip></li>
              ))}
            </ul>
            {data.lists.problem && <p className="text-[var(--bkc-danger)]">Customers can&apos;t be checked until every list has been loaded in the last 24 hours.</p>}
            <p className="text-[var(--bkc-muted)]">No list of politically exposed persons is connected. That status comes only from what customers declare, and is asked again at their KYC refresh.</p>
            <RunNow onDone={load} />
          </Card>
          <HomeMinistryList onChange={load} />
          <section aria-labelledby="to-review" className="space-y-3">
            <h2 id="to-review" className="text-base font-bold text-[var(--bkc-ink)]">Possible matches to review ({data.matches.length})</h2>
            {data.matches.length === 0 ? <AdminEmptyState title="Nothing to review" description="Possible matches appear here for two people to decide." /> : data.matches.map((m: any) => <Match key={m.id} m={m} onDone={load} />)}
          </section>
          <section aria-labelledby="checks-run" className="space-y-3">
            <h2 id="checks-run" className="text-base font-bold text-[var(--bkc-ink)]">Checks run</h2>
            {data.summary?.overdue && <p className="text-sm text-[var(--bkc-danger)]">No check has finished in the last {data.maxDays} days.</p>}
            {data.runs.length === 0 ? <AdminEmptyState title="No checks yet" description="Load the lists, then check customers." /> : (
              <Card className="divide-y divide-[var(--bkc-rule)] px-4">
                {data.runs.map((r: any) => (
                  <div key={r.id} className="space-y-1 py-3 text-sm">
                    <p className="flex flex-wrap items-center gap-2"><strong className="text-[var(--bkc-ink)]">{formatIndiaDate(r.startedAt, { withTime: true })}</strong><Chip tone={RUN[r.status].tone}>{RUN[r.status].text}</Chip></p>
                    <p>{r.checked} of {r.total} customers checked · {r.possibleMatches} possible matches · {r.alreadyReviewed} already reviewed · {r.failed} could not be checked</p>
                    <p className="break-words text-xs text-[var(--bkc-muted)]">{r.reason === 'LIST_CHANGED' ? 'The lists, or how names are compared, changed' : '30 days since the last check'} · list version {r.listVersion}</p>
                    {r.stopReason && <p className="text-xs text-[var(--bkc-danger)]">{r.stopReason}</p>}
                  </div>
                ))}
              </Card>
            )}
          </section>
        </>
      )}
    </div>
  );
}
