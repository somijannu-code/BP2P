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

const HOME: PortalNavItem = { label: 'Home', href: '/lender', icon: <Home />, exact: true };
const BROWSE: PortalNavItem = { label: 'Browse loans', short: 'Browse', href: '/lender/marketplace', icon: <Search /> };
const COMMITMENTS: PortalNavItem = { label: 'My commitments', short: 'Committed', href: '/lender/commitments', icon: <CheckSquare /> };
const REPAYMENTS: PortalNavItem = { label: 'Repayments', short: 'Repaid', href: '/lender/repayments', icon: <Receipt /> };
const PROFILE: PortalNavItem = { label: 'Profile', href: '/lender/profile', icon: <UserCheck /> };

const GROUPS: PortalNavGroup[] = [
  { items: [HOME] },
  {
    label: 'Lend',
    items: [
      BROWSE,
      COMMITMENTS,
      { label: 'Active loans', href: '/lender/investments', icon: <Wallet /> },
      REPAYMENTS,
      { label: 'Portfolio', href: '/lender/analytics', icon: <PieChart /> },
      { label: 'Statements', href: '/lender/transactions', icon: <FileText /> },
    ],
  },
  {
    label: 'You',
    items: [
      { label: 'Agreements', href: '/lender/agreements', icon: <FileCheck2 /> },
      { label: 'Investment limits', href: '/lender/limits', icon: <Coins /> },
      PROFILE,
      { label: 'Identity check', href: '/lender/kyc', icon: <ShieldCheck /> },
      { label: 'Documents', href: '/lender/documents', icon: <FolderLock /> },
    ],
  },
  {
    label: 'Help',
    items: [
      { label: 'Notifications', href: '/lender/notifications', icon: <Bell /> },
      { label: 'Help and complaints', href: '/lender/support', icon: <LifeBuoy /> },
      { label: 'Settings', href: '/lender/settings', icon: <Settings /> },
    ],
  },
];

export function LenderAppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [signingOut, setSigningOut] = useState(false);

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
      portalLabel="Lender"
      homeHref="/lender"
      groups={GROUPS}
      primaryAction={{ label: 'Browse loans', href: '/lender/marketplace', icon: <Search className="h-4 w-4" /> }}
      notificationsHref="/lender/notifications"
      unreadCount={unread}
      mobileTabs={[HOME, BROWSE, COMMITMENTS, REPAYMENTS, PROFILE]}
      sidebarNote="You choose every loan yourself. Nothing is invested automatically, and your principal is at risk."
      signingOut={signingOut}
      onSignOut={handleSignOut}
    >
      {children}
    </PortalShell>
  );
}
