'use client';

// A borrower who opens a lender address (an old link, a typed one, a second account in the same browser) is taken to
// their own area instead of a screen where nothing loads. The server refuses the data either way; this is about not
// leaving someone in front of a broken-looking page.
import { useEffect } from 'react';
import { portalForRole, type PortalPath } from '@/lib/auth/portal-routing';

export function useOwnArea(area: PortalPath) {
  useEffect(() => {
    let alive = true;
    fetch('/api/v1/auth/session', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const own = portalForRole(j?.session?.role);
        if (alive && own && own !== area) window.location.replace(own);
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [area]);
}
