'use client';

// =============================================================================
// Public site ("/"), rendered by src/app/page.tsx inside the language provider. Phase 62: the prototype persona dashboards that used to live here
// (driven by the decommissioned /api/state prototype) are gone. Signed-in users are sent
// to their own portal; signed-out visitors get the public site and the real sign-up flow.
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { CustomerGrievanceModal } from '@/components/compliance/CustomerGrievanceModal';
import { PublicLandingView } from '@/components/public/PublicLandingView';
import { CustomerOnboardingFlow } from '@/components/onboarding/CustomerOnboardingFlow';
import { resolvePostLoginRedirect } from '@/lib/auth/portal-routing';

function initialParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

export function HomePage() {
  const [activeTab, setActiveTab] = useState<string>(() => initialParam('tab') || 'public_overview');
  const [onboardingRole, setOnboardingRole] = useState<'BORROWER' | 'LENDER' | undefined>(undefined);
  const [showGrievance, setShowGrievance] = useState<boolean>(() => {
    const v = initialParam('support') || initialParam('grievance');
    return v === 'open' || v === 'true';
  });

  const startOnboarding = useCallback((role?: 'BORROWER' | 'LENDER') => {
    setOnboardingRole(role);
    setActiveTab('onboarding_flow');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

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

  // Phase 66: render the public page straight away; a signed-in visitor is redirected to their
  // portal as soon as the session check answers (no blocking full-screen loader).
  useEffect(() => {
    void redirectIfSignedIn();
  }, [redirectIfSignedIn]);

  return (
    <>
      <CustomerGrievanceModal isOpen={showGrievance} onClose={() => setShowGrievance(false)} participantRole="PUBLIC" />
      <AppShell
        activeTab={activeTab}
        setActiveTab={(tab) => {
          if (tab === 'onboarding_flow') setOnboardingRole(undefined);
          setActiveTab(tab);
        }}
        openGrievance={() => setShowGrievance(true)}
      >
        {activeTab === 'onboarding_flow' ? (
          <CustomerOnboardingFlow
            key={onboardingRole || 'ENTRY'}
            initialRole={onboardingRole}
            initialScreen={onboardingRole ? 'REGISTER' : 'ENTRY'}
            onCompleted={() => {
              redirectIfSignedIn().then((redirected) => {
                if (!redirected) setActiveTab('public_overview');
              });
            }}
            onCancel={() => {
              setOnboardingRole(undefined);
              setActiveTab('public_overview');
            }}
          />
        ) : (
          <PublicLandingView
            onStartOnboarding={startOnboarding}
            openGrievance={() => setShowGrievance(true)}
          />
        )}
      </AppShell>
    </>
  );
}
