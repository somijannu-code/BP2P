'use client';

// Phase 91: a mark on a lender's staff page while a nominee claim is open or accepted. Shows nothing otherwise, or to
// roles that cannot see claims. <NomineeClaimFlag lenderId={id} />

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { staffGet } from './useStaffRole';
import { CLAIM_STATUS_LABEL } from '@/lib/compliance/nominee-claim-policy';

export function NomineeClaimFlag({ lenderId }: { lenderId: string | number }) {
  const [open, setOpen] = useState<Array<{ reference: string; status: string }>>([]);
  useEffect(() => {
    let alive = true;
    staffGet(`/api/v1/admin/nominee-claims?lenderId=${encodeURIComponent(String(lenderId))}`).then((d) => { if (alive) setOpen(d.open || []); }).catch(() => undefined);
    return () => { alive = false; };
  }, [lenderId]);
  if (open.length === 0) return null;
  return (
    <p className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-caution-soft)] p-3 text-sm text-[var(--bkc-caution)]">
      This lender is reported to have died. Nominee claim {open.map((c) => `${c.reference} (${(CLAIM_STATUS_LABEL[c.status] || c.status).toLowerCase()})`).join(', ')}.{' '}
      <Link href="/admin/nominee-claims" className="font-semibold underline">Open Nominee claims</Link>
    </p>
  );
}
