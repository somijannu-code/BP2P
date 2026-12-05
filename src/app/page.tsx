'use client';

// =============================================================================
// Public site ("/"). Phase 62: the prototype persona dashboards that used to live here
// (driven by the decommissioned /api/state prototype) are gone. Signed-in users are sent
// to their own portal; signed-out visitors get the public site and the real sign-up flow.
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { CustomerGrievanceModal } from '@/components/compliance/CustomerGrievanceModal';
import { PublicLandingView } from '@/components/public/PublicLandingView';
import { CustomerOnboardingFlow } from '@/components/onboarding/CustomerOnboardingFlow';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { portalForRole, resolvePostLoginRedirect } from '@/lib/auth/portal-routing';

type SelectableRole = 'LENDER' | 'BORROWER' | 'ADMIN' | 'PUBLIC';

function initialParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

export default function Home() {
  const [activeTab, setActiveTab] = useState<string>(() => initialParam('tab') || 'public_overview');
  const [showGrievance, setShowGrievance] = useState<boolean>(() => {
    const v = initialParam('support') || initialParam('grievance');
    return v === 'open' || v === 'true';
  });
  const [sessionChecked, setSessionChecked] = useState(false);

  const redirectIfSignedIn = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/v1/auth/session', { credentials: 'same-origin', cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const target = data?.authenticated ? resolvePostLoginRedirect(data?.session?.role, null) : null;
        if (target) {
          window.location.replace(target);
          return true;
        }
      }
    } catch {
      // Network errors are treated as signed out; portal APIs still enforce authentication.
    }
    return false;
  }, []);

  useEffect(() => {
    let cancelled = false;
    redirectIfSignedIn().then((redirected) => {
      if (!cancelled && !redirected) setSessionChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [redirectIfSignedIn]);

  const handleSelectRole = (role: SelectableRole) => {
    if (role === 'PUBLIC') {
      setActiveTab('public_overview');
      return;
    }
    // Portals require sign-in; the server decides which portal the account may use.
    const portal = portalForRole(role) || '/';
    window.location.assign(`/login?next=${encodeURIComponent(portal)}`);
  };

  if (!sessionChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900 text-white">
        <div className="flex flex-col items-center gap-3" role="status" aria-live="polite">
          <BankscartLogo variant="mark" size="lg" className="animate-pulse" />
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            <span>Loading Bankscart…</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <CustomerGrievanceModal isOpen={showGrievance} onClose={() => setShowGrievance(false)} participantRole="PUBLIC" />
      <AppShell
        effectiveRole="PUBLIC"
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        openGrievance={() => setShowGrievance(true)}
        onSelectRole={handleSelectRole}
      >
        {activeTab === 'onboarding_flow' ? (
          <CustomerOnboardingFlow
            onCompleted={() => {
              redirectIfSignedIn().then((redirected) => {
                if (!redirected) setActiveTab('public_overview');
              });
            }}
            onCancel={() => setActiveTab('public_overview')}
          />
        ) : (
          <PublicLandingView activeTab={activeTab} setActiveTab={setActiveTab} onSelectRole={handleSelectRole} />
        )}
      </AppShell>
    </>
  );
}
