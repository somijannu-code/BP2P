'use client';

// =============================================================================
// Bankscart lender portal shell — Phase 66: built on the shared PortalShell.
// Model A: lenders browse and choose each loan themselves; nothing is invested automatically.
// =============================================================================

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Home,
  Search,
  CheckSquare,
  Wallet,
  Receipt,
  PieChart,
  FileText,
  FileCheck2,
  FolderLock,
  Coins,
  UserCheck,
  ShieldCheck,
  Bell,
  LifeBuoy,
  Settings,
} from 'lucide-react';
import { PortalShell, PortalNavGroup, PortalNavItem } from '@/components/layout/PortalShell';
import { getLenderCsrfHeaders } from '@/components/lender/LenderComponents';
import { useI18n } from '@/lib/i18n/client';

type T = ReturnType<typeof useI18n>['t'];

function buildNav(t: T) {
  const HOME: PortalNavItem = { label: t('nav.home'), href: '/lender', icon: <Home />, exact: true };
  const BROWSE: PortalNavItem = { label: t('nav.l.browse'), short: t('nav.l.browseShort'), href: '/lender/marketplace', icon: <Search /> };
  const COMMITMENTS: PortalNavItem = { label: t('nav.l.commitments'), short: t('nav.l.commitmentsShort'), href: '/lender/commitments', icon: <CheckSquare /> };
  const REPAYMENTS: PortalNavItem = { label: t('nav.l.repayments'), short: t('nav.l.repaymentsShort'), href: '/lender/repayments', icon: <Receipt /> };
  const PROFILE: PortalNavItem = { label: t('nav.profile'), href: '/lender/profile', icon: <UserCheck /> };

  const groups: PortalNavGroup[] = [
    { items: [HOME] },
    {
      label: t('nav.l.groupLend'),
      items: [
        BROWSE,
        COMMITMENTS,
        { label: t('nav.myLoans'), href: '/lender/investments', icon: <Wallet /> },
        REPAYMENTS,
        { label: t('nav.l.portfolio'), href: '/lender/analytics', icon: <PieChart /> },
        { label: t('nav.l.statements'), href: '/lender/transactions', icon: <FileText /> },
      ],
    },
    {
      label: t('nav.groupYou'),
      items: [
        { label: t('nav.agreements'), href: '/lender/agreements', icon: <FileCheck2 /> },
        { label: t('nav.l.limits'), href: '/lender/limits', icon: <Coins /> },
        PROFILE,
        { label: t('nav.identityCheck'), href: '/lender/kyc', icon: <ShieldCheck /> },
        { label: t('nav.documents'), href: '/lender/documents', icon: <FolderLock /> },
      ],
    },
    {
      label: t('nav.groupHelp'),
      items: [
        { label: t('nav.notifications'), href: '/lender/notifications', icon: <Bell /> },
        { label: t('nav.helpComplaints'), href: '/lender/support', icon: <LifeBuoy /> },
        { label: t('nav.settings'), href: '/lender/settings', icon: <Settings /> },
      ],
    },
  ];
  return { groups, mobileTabs: [HOME, BROWSE, COMMITMENTS, REPAYMENTS, PROFILE] };
}

export function LenderAppShell({ children }: { children: React.ReactNode }) {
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
      primaryAction={{ label: t('nav.l.browse'), href: '/lender/marketplace', icon: <Search className="h-4 w-4" /> }}
      notificationsHref="/lender/notifications"
      unreadCount={unread}
      mobileTabs={mobileTabs}
      sidebarNote={t('nav.l.sidebarNote')}
      showLanguageSwitch
      signingOut={signingOut}
      onSignOut={handleSignOut}
    >
      {children}
    </PortalShell>
  );
}
