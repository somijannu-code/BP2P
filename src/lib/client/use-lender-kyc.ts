'use client';
// Phase 71: whether the signed-in lender has finished identity checks, so screens offer
// "Finish your identity check" instead of a funding button the server would refuse.
import { useEffect, useState } from 'react';

export function useLenderKycVerified(): boolean | null {
  const [verified, setVerified] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/lender/profile', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled) setVerified(j?.profile ? j.profile.kycStatus === 'VERIFIED' : null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return verified;
}
