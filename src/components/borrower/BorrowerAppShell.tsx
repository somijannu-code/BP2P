'use client';

// =============================================================================
// Bankscart borrower portal shell — 4 top-level sections with nested sub-tabs.
// Every existing route stays 1 click away inside its section's sub-tab bar.
// =============================================================================

import React, { useEffect, useState } from 'react';
import {
  Home,
  FilePlus,
  Wallet,
  ReceiptIndianRupee,
  UserCheck,
} from 'lucide-react';
import { PortalShell, PortalNavGroup, PortalNavItem } from '@/components/layout/PortalShell';
import { signOutAndRedirect } from '@/lib/client/csrf-headers';
import { PhoneAlertsKeeper } from '@/components/notifications/PhoneAlertsSwitch';
import { useI18n } from '@/lib/i18n/client';
import { useOwnArea } from '@/lib/client/use-own-area';

type T = ReturnType<typeof useI18n>['t'];

function buildNav(t: T) {
  const HOME: PortalNavItem = {
    label: t('nav.home'),
    href: '/borrower',
    icon: <Home />,
    exact: true,
  };
  const LOANS: PortalNavItem = {
    label: t('nav.b.loansShort'),
    short: t('nav.b.loansShort'),
    href: '/borrower/loans',
    icon: <Wallet />,
    matchPrefixes: ['/borrower/loans', '/borrower/apply', '/borrower/applications', '/borrower/offers', '/borrower/agreements'],
    subItems: [
      { label: t('nav.myLoans'), href: '/borrower/loans' },
      { label: t('nav.b.apply'), href: '/borrower/apply' },
      { label: t('nav.b.applications'), href: '/borrower/applications' },
      { label: t('nav.b.offers'), href: '/borrower/offers' },
      { label: t('nav.agreements'), href: '/borrower/agreements' },
    ],
  };
  const PAY: PortalNavItem = {
    label: t('nav.b.payShort'),
    short: t('nav.b.payShort'),
    href: '/borrower/repayments',
    icon: <ReceiptIndianRupee />,
    matchPrefixes: ['/borrower/repayments'],
  };
  const ACCOUNT: PortalNavItem = {
    label: t('nav.account'),
    short: t('nav.account'),
    href: '/borrower/profile',
    icon: <UserCheck />,
    matchPrefixes: ['/borrower/profile', '/borrower/kyc', '/borrower/eligibility', '/borrower/documents', '/borrower/notifications', '/borrower/support', '/borrower/settings'],
    subItems: [
      { label: t('nav.profile'), href: '/borrower/profile' },
      { label: t('nav.identityCheck'), href: '/borrower/kyc' },
      { label: t('nav.b.eligibility'), href: '/borrower/eligibility' },
      { label: t('nav.documents'), href: '/borrower/documents' },
      { label: t('nav.notifications'), href: '/borrower/notifications' },
      { label: t('nav.helpComplaints'), href: '/borrower/support' },
      { label: t('nav.settings'), href: '/borrower/settings' },
    ],
  };

  const groups: PortalNavGroup[] = [
    { items: [HOME, LOANS, PAY, ACCOUNT] },
  ];
  return { groups, mobileTabs: [HOME, LOANS, PAY, ACCOUNT] };
}

export function BorrowerAppShell({ children }: { children: React.ReactNode }) {
  useOwnArea('/borrower');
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
      <PhoneAlertsKeeper />
      {children}
    </PortalShell>
  );
}
