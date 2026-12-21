'use client';

// =============================================================================
// Bankscart borrower portal shell — Phase 66: built on the shared PortalShell.
// Plain-language navigation grouped by what a borrower is doing.
// =============================================================================

import React, { useEffect, useState } from 'react';
import {
  Home,
  FilePlus,
  Files,
  HandCoins,
  FileCheck2,
  Wallet,
  Receipt,
  UserCheck,
  ShieldCheck,
  Gauge,
  FolderLock,
  Bell,
  LifeBuoy,
  Settings,
} from 'lucide-react';
import { PortalShell, PortalNavGroup, PortalNavItem } from '@/components/layout/PortalShell';
import { signOutAndRedirect } from '@/lib/client/csrf-headers';
import { useI18n } from '@/lib/i18n/client';

type T = ReturnType<typeof useI18n>['t'];

function buildNav(t: T) {
  const HOME: PortalNavItem = { label: t('nav.home'), href: '/borrower', icon: <Home />, exact: true };
  const APPLY: PortalNavItem = { label: t('nav.b.apply'), short: t('nav.b.applyShort'), href: '/borrower/apply', icon: <FilePlus /> };
  const LOANS: PortalNavItem = { label: t('nav.myLoans'), short: t('nav.b.loansShort'), href: '/borrower/loans', icon: <Wallet /> };
  const PAY: PortalNavItem = { label: t('nav.b.pay'), short: t('nav.b.payShort'), href: '/borrower/repayments', icon: <Receipt /> };
  const PROFILE: PortalNavItem = { label: t('nav.profile'), href: '/borrower/profile', icon: <UserCheck /> };

  const groups: PortalNavGroup[] = [
    { items: [HOME] },
    {
      label: t('nav.b.groupBorrow'),
      items: [
        APPLY,
        { label: t('nav.b.applications'), href: '/borrower/applications', icon: <Files /> },
        { label: t('nav.b.offers'), href: '/borrower/offers', icon: <HandCoins /> },
        { label: t('nav.agreements'), href: '/borrower/agreements', icon: <FileCheck2 /> },
        LOANS,
        PAY,
      ],
    },
    {
      label: t('nav.groupYou'),
      items: [
        PROFILE,
        { label: t('nav.identityCheck'), href: '/borrower/kyc', icon: <ShieldCheck /> },
        { label: t('nav.b.eligibility'), href: '/borrower/eligibility', icon: <Gauge /> },
        { label: t('nav.documents'), href: '/borrower/documents', icon: <FolderLock /> },
      ],
    },
    {
      label: t('nav.groupHelp'),
      items: [
        { label: t('nav.notifications'), href: '/borrower/notifications', icon: <Bell /> },
        { label: t('nav.helpComplaints'), href: '/borrower/support', icon: <LifeBuoy /> },
        { label: t('nav.settings'), href: '/borrower/settings', icon: <Settings /> },
      ],
    },
  ];
  return { groups, mobileTabs: [HOME, APPLY, LOANS, PAY, PROFILE] };
}

export function BorrowerAppShell({ children }: { children: React.ReactNode }) {
  const [unread, setUnread] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const { t } = useI18n();
  const { groups, mobileTabs } = buildNav(t);

  useEffect(() => {
    fetch('/api/v1/notifications', { credentials: 'same-origin' })
      .then((res) => res.json())
      .then((data) => {
        if (data.success && typeof data.unreadCount === 'number') setUnread(data.unreadCount);
      })
      .catch(() => {});
  }, []);

  return (
    <PortalShell
      portalLabel={t('nav.b.portal')}
      homeHref="/borrower"
      groups={groups}
      primaryAction={{ label: t('nav.b.apply'), href: '/borrower/apply', icon: <FilePlus className="h-4 w-4" /> }}
      notificationsHref="/borrower/notifications"
      unreadCount={unread}
      mobileTabs={mobileTabs}
      sidebarNote={t('nav.b.sidebarNote')}
      showLanguageSwitch
      signingOut={signingOut}
      onSignOut={async () => {
        if (signingOut) return;
        setSigningOut(true);
        await signOutAndRedirect('/login');
      }}
    >
      {children}
    </PortalShell>
  );
}
