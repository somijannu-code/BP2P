'use client';

// Phase 97: the saved KYC risk level, or plainly that nobody has worked it out.

import React from 'react';
import { formatIndiaDate } from '@/lib/ui/format';

const LEVEL = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' } as const;

export function KycRisk({ risk }: { risk: { known: boolean; level: keyof typeof LEVEL | null; assessedOn: string | null; reasons: string[] } }) {
  if (!risk?.known || !risk.level) return <>Not worked out yet</>;
  return (
    <>
      {LEVEL[risk.level]}{risk.assessedOn && <span className="block text-xs font-normal text-[var(--bkc-muted)]">Worked out {formatIndiaDate(risk.assessedOn)}</span>}
      {risk.reasons.length > 0 && <details className="text-xs font-normal"><summary className="cursor-pointer">Why</summary><ul className="list-disc space-y-0.5 pl-4">{risk.reasons.map((r) => <li key={r}>{r}</li>)}</ul></details>}
    </>
  );
}
