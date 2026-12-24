'use client';

// =============================================================================
// Bankscart lender portal shell — 5 top-level sections with nested sub-tabs.
// Model A: lenders browse and choose each loan themselves; nothing is invested automatically.
// Every existing route stays 1 click away inside its section's sub-tab bar.
// =============================================================================

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Home,
  Search,
  PieChart,
  FileText,
  UserCheck,
  MoreHorizontal,
} from 'lucide-react';
import { PortalShell, PortalNavGroup, PortalNavItem } from '@/components/layout/PortalShell';
import { getLenderCsrfHeaders } from '@/components/lender/LenderComponents';
import { PhoneAlertsKeeper } from '@/components/notifications/PhoneAlertsSwitch';
import { useI18n } from '@/lib/i18n/client';
import { useOwnArea } from '@/lib/client/use-own-area';

type T = ReturnType<typeof useI18n>['t'];

function buildNav(t: T) {
  const HOME: PortalNavItem = {
    label: t('nav.home'),
    href: '/lender',
    icon: <Home />,
    exact: true,
  };
  const LEND: PortalNavItem = {
    label: t('nav.l.lend'),
    short: t('nav.l.lend'),
    href: '/lender/marketplace',
    icon: <Search />,
    matchPrefixes: ['/lender/marketplace', '/lender/commitments', '/lender/limits'],
    subItems: [
      { label: t('nav.l.browse'), href: '/lender/marketplace' },
      { label: t('nav.l.commitments'), href: '/lender/commitments' },
      { label: t('nav.l.limits'), href: '/lender/limits' },
    ],
  };
  const PORTFOLIO: PortalNavItem = {
    label: t('nav.l.portfolio'),
    short: t('nav.l.portfolio'),
    href: '/lender/analytics',
    icon: <PieChart />,
    matchPrefixes: ['/lender/analytics', '/lender/investments', '/lender/repayments', '/lender/agreements'],
    subItems: [
      { label: t('nav.l.overview'), href: '/lender/analytics' },
      { label: t('nav.myLoans'), href: '/lender/investments' },
      { label: t('nav.l.repayments'), href: '/lender/repayments' },
      { label: t('nav.agreements'), href: '/lender/agreements' },
    ],
  };
  const STATEMENTS: PortalNavItem = {
    label: t('nav.l.statements'),
    short: t('nav.l.statements'),
    href: '/lender/transactions',
    icon: <FileText />,
    matchPrefixes: ['/lender/transactions'],
    subItems: [
      { label: t('nav.l.statements'), href: '/lender/transactions', exact: true },
      { label: t('nav.l.interestCert'), href: '/lender/transactions/interest-certificate' },
    ],
  };
  const ACCOUNT: PortalNavItem = {
    label: t('nav.account'),
    short: t('nav.account'),
    href: '/lender/profile',
    icon: <UserCheck />,
    matchPrefixes: ['/lender/profile', '/lender/kyc', '/lender/documents', '/lender/notifications', '/lender/support', '/lender/settings'],
    subItems: [
      { label: t('nav.profile'), href: '/lender/profile' },
      { label: t('nav.identityCheck'), href: '/lender/kyc' },
      { label: t('nav.documents'), href: '/lender/documents' },
      { label: t('nav.notifications'), href: '/lender/notifications' },
      { label: t('nav.helpComplaints'), href: '/lender/support' },
      { label: t('nav.settings'), href: '/lender/settings' },
    ],
  };

  const MORE: PortalNavItem = {
    label: t('nav.more'),
    short: t('nav.more'),
    href: '/lender/profile',
    icon: <MoreHorizontal />,
    matchPrefixes: [
      '/lender/transactions',
      '/lender/profile',
      '/lender/kyc',
      '/lender/documents',
      '/lender/notifications',
      '/lender/support',
      '/lender/settings',
    ],
  };

  const groups: PortalNavGroup[] = [
    { items: [HOME, LEND, PORTFOLIO, STATEMENTS, ACCOUNT] },
  ];
  return { groups, mobileTabs: [HOME, LEND, PORTFOLIO, MORE] };
}

export function LenderAppShell({ children }: { children: React.ReactNode }) {
  useOwnArea('/lender');
  const router = useRouter();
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

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { ...getLenderCsrfHeaders() },
        credentials: 'same-origin',
      });
    } catch {
      // Proceed to login even if the session already expired
    } finally {
      router.push('/login');
    }
  };

  return (
    <PortalShell
      portalLabel={t('nav.l.portal')}
      homeHref="/lender"
      groups={groups}
      primaryAction={{ label: t('nav.l.lend'), href: '/lender/marketplace', icon: <Search className="h-4 w-4" /> }}
      notificationsHref="/lender/notifications"
      unreadCount={unread}
      mobileTabs={mobileTabs}
      sidebarNote={t('nav.l.sidebarNote')}
      showLanguageSwitch
      signingOut={signingOut}
      onSignOut={handleSignOut}
    >
      <PhoneAlertsKeeper />
      {children}
    </PortalShell>
  );
}
