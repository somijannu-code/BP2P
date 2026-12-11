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

const HOME: PortalNavItem = { label: 'Home', href: '/borrower', icon: <Home />, exact: true };
const APPLY: PortalNavItem = { label: 'Apply for a loan', short: 'Apply', href: '/borrower/apply', icon: <FilePlus /> };
const LOANS: PortalNavItem = { label: 'My loans', short: 'Loans', href: '/borrower/loans', icon: <Wallet /> };
const PAY: PortalNavItem = { label: 'Pay EMI', short: 'Pay', href: '/borrower/repayments', icon: <Receipt /> };
const PROFILE: PortalNavItem = { label: 'Profile', href: '/borrower/profile', icon: <UserCheck /> };

const GROUPS: PortalNavGroup[] = [
  { items: [HOME] },
  {
    label: 'Borrow',
    items: [
      APPLY,
      { label: 'My applications', href: '/borrower/applications', icon: <Files /> },
      { label: 'Lender commitments', href: '/borrower/offers', icon: <HandCoins /> },
      { label: 'Agreements', href: '/borrower/agreements', icon: <FileCheck2 /> },
      LOANS,
      PAY,
    ],
  },
  {
    label: 'You',
    items: [
      PROFILE,
      { label: 'Identity check', href: '/borrower/kyc', icon: <ShieldCheck /> },
      { label: 'How much can I borrow?', href: '/borrower/eligibility', icon: <Gauge /> },
      { label: 'Documents', href: '/borrower/documents', icon: <FolderLock /> },
    ],
  },
  {
    label: 'Help',
    items: [
      { label: 'Notifications', href: '/borrower/notifications', icon: <Bell /> },
      { label: 'Help and complaints', href: '/borrower/support', icon: <LifeBuoy /> },
      { label: 'Settings', href: '/borrower/settings', icon: <Settings /> },
    ],
  },
];

export function BorrowerAppShell({ children }: { children: React.ReactNode }) {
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

  return (
    <PortalShell
      portalLabel="Borrower"
      homeHref="/borrower"
      groups={GROUPS}
      primaryAction={{ label: 'Apply for a loan', href: '/borrower/apply', icon: <FilePlus className="h-4 w-4" /> }}
      notificationsHref="/borrower/notifications"
      unreadCount={unread}
      mobileTabs={[HOME, APPLY, LOANS, PAY, PROFILE]}
      sidebarNote="Each lender decides independently whether to fund your loan. Funding is not guaranteed."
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
