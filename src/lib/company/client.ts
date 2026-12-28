'use client';
// Phase 100: approved company details in browser code. One request per page load, shared by every part that needs it.
import { useEffect, useState } from 'react';
import { NO_COMPANY, type PublicCompany } from './details';

let shared: Promise<PublicCompany> | null = null;
const load = () => (shared ??= fetch('/api/v1/public/company', { credentials: 'omit' })
  .then((r) => (r.ok ? r.json() : null))
  .then((j) => (j?.success ? { company: j.company, officer: j.officer } : NO_COMPANY))
  .catch(() => { shared = null; return NO_COMPANY; }));

export function usePublicCompany(): PublicCompany {
  const [v, setV] = useState<PublicCompany>(NO_COMPANY);
  useEffect(() => {
    let on = true;
    void load().then((x) => { if (on) setV(x); });
    return () => { on = false; };
  }, []);
  return v;
}
