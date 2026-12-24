'use client';

// Phase 93: any staff member can tell compliance about something that looks wrong.

import React, { useState } from 'react';
import { AdminPageHeader } from '@/components/admin/AdminComponents';
import { ActionNotice, ReasonField, inputCls, reasonOk } from '@/components/admin/ReasonField';
import { NeedsUpdate083, useAction, useRegister } from '@/components/admin/RegisterParts';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

export default function ReportConcernPage() {
  const { data, gate } = useRegister<any>('/api/v1/admin/concerns');
  const [v, setV] = useState({ concern: '', customers: '', loanReference: '' });
  const { notice, busy, run } = useAction(() => undefined);
  if (gate) return gate;
  return (
    <div className="max-w-2xl space-y-6">
      <AdminPageHeader title="Report a concern" description="Tell compliance about anything that looks like fraud or money laundering. You don't need proof." breadcrumbs={[{ label: 'Report a concern' }]} />
      {!data.schemaReady ? <NeedsUpdate083 /> : (
        <Card className="p-5">
          <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await run('/api/v1/admin/concerns', v, 'Sent to compliance. You won’t see what happens next, and that is normal.')) setV({ concern: '', customers: '', loanReference: '' }); }}>
            <p className="rounded-xl bg-[var(--bkc-caution-soft)] p-3 text-sm text-[var(--bkc-caution)]">Do not tell the customer, or colleagues outside compliance, that you sent this. Telling a customer can be an offence.</p>
            <ReasonField label="What did you see?" hint="What happened, when, and why it worried you. Only compliance and administrators can read it." value={v.concern} onChange={(concern) => setV({ ...v, concern })} />
            <label className="block text-sm font-medium">Customer numbers (optional)<input value={v.customers} onChange={(e) => setV({ ...v, customers: e.target.value })} maxLength={400} placeholder="For example 1042, 1057" className={inputCls} /></label>
            <label className="block text-sm font-medium">Loan reference (optional)<input value={v.loanReference} onChange={(e) => setV({ ...v, loanReference: e.target.value })} maxLength={64} className={inputCls} /></label>
            <Button type="submit" isLoading={busy} disabled={!reasonOk(v.concern)}>Send to compliance</Button>
            <ActionNotice notice={notice} />
          </form>
        </Card>
      )}
    </div>
  );
}
