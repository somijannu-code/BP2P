'use client';
// Phase 94: the public site's header and footer around a server-rendered information page.
import React from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';

export function PublicShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  return (
    <AppShell
      activeTab="public_page"
      setActiveTab={(tab) => router.push(tab === 'onboarding_flow' ? '/?tab=onboarding_flow' : '/')}
      onSection={(id) => router.push(`/#${id}`)}
      openGrievance={() => router.push('/contact')}
    >
      {children}
    </AppShell>
  );
}
