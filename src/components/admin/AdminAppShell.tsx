'use client';

// =============================================================================
// Bankscart staff console shell — Phase 66: built on the shared PortalShell.
// Navigation is grouped by the work being done and still filtered by the
// server-verified permissions from /api/v1/admin/me (unchanged).
// =============================================================================

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  Briefcase,
  UserCheck,
  FileSearch,
  Store,
  Layers,
  CheckSquare,
  FileSignature,
  ShieldCheck,
  Banknote,
  Scale,
  BookOpen,
  ReceiptIndianRupee,
  AlertTriangle,
  MessageSquareWarning,
  Lock,
  History,
  FolderLock,
  BarChart3,
  KeyRound,
  Settings,
  ClipboardCheck,
  Plug,
  Mail,
  LifeBuoy,
  FileSpreadsheet,
} from 'lucide-react';
import { PortalShell, PortalNavGroup, PortalNavItem } from '@/components/layout/PortalShell';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode } from '@/lib/ui/format';
import { getAdminCsrfHeaders } from './AdminComponents';
import { canOpenAdminPage } from '@/lib/admin/page-access';

type AdminNavItem = PortalNavItem;

const NAV: { label?: string; items: AdminNavItem[] }[] = [
  { items: [{ label: 'Overview', href: '/admin', icon: <LayoutDashboard />, exact: true }] },
  {
    label: 'People',
    items: [
      { label: 'Borrowers', href: '/admin/borrowers', icon: <Users /> },
      { label: 'Lenders', href: '/admin/lenders', icon: <Briefcase /> },
      { label: 'Identity checks (KYC)', href: '/admin/kyc', icon: <UserCheck /> },
    ],
  },
  {
    label: 'Loans',
    items: [
      { label: 'Underwriting', href: '/admin/underwriting', icon: <FileSearch /> },
      { label: 'Application review tasks', href: '/admin/tasks', icon: <ClipboardCheck /> },
      { label: 'Marketplace', href: '/admin/marketplace', icon: <Store /> },
      { label: 'Lender commitments', href: '/admin/commitments', icon: <CheckSquare /> },
      { label: 'Loan operations', href: '/admin/loans', icon: <Layers /> },
      { label: 'Agreements', href: '/admin/agreements', icon: <FileSignature /> },
    ],
  },
  {
    label: 'Money',
    items: [
      { label: 'Ready to disburse', href: '/admin/disbursement-readiness', icon: <ShieldCheck /> },
      { label: 'Disbursement desk', href: '/admin/disbursements', icon: <Banknote /> },
      { label: 'Escrow reconciliation', href: '/admin/reconciliation', icon: <Scale /> },
      { label: 'Ledger and controls', href: '/admin/ledger', icon: <BookOpen /> },
      { label: 'Repayments', href: '/admin/servicing', icon: <ReceiptIndianRupee /> },
      { label: 'Overdue and collections', href: '/admin/delinquency', icon: <AlertTriangle /> },
      { label: 'Overdue loan cases', href: '/admin/servicing-cases', icon: <ClipboardCheck /> },
      { label: 'Repayment reconciliation', href: '/admin/servicing-reconciliation', icon: <Scale /> },
    ],
  },
  {
    label: 'Compliance',
    items: [
      { label: 'Complaints', href: '/admin/grievances', icon: <MessageSquareWarning /> },
      { label: 'Compliance centre', href: '/admin/compliance', icon: <Scale /> },
      { label: 'Privacy and retention', href: '/admin/privacy', icon: <Lock /> },
      { label: 'Business continuity', href: '/admin/business-continuity', icon: <LifeBuoy /> },
      { label: 'RBI quarterly return', href: '/admin/regulatory-returns', icon: <FileSpreadsheet /> },
      { label: 'Audit log', href: '/admin/audit-logs', icon: <History /> },
      { label: 'Documents', href: '/admin/documents', icon: <FolderLock /> },
      { label: 'Reports', href: '/admin/analytics', icon: <BarChart3 /> },
    ],
  },
  {
    label: 'Settings',
    items: [
      { label: 'Staff and access', href: '/admin/staff', icon: <KeyRound /> },
      { label: 'System settings', href: '/admin/settings', icon: <Settings /> },
      { label: 'Integrations', href: '/admin/integrations', icon: <Plug /> },
      { label: 'Sandbox email outbox', href: '/admin/outbox', icon: <Mail /> },
    ],
  },
];

export default function AdminAppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [staffCtx, setStaffCtx] = useState<{
    role: string;
    roleLabel: string;
    readOnly: boolean;
    permissions: string[];
  } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [alertCount, setAlertCount] = useState(0);

  useEffect(() => {
    fetch('/api/v1/admin/me', { credentials: 'same-origin' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || `Access denied (HTTP ${res.status})`);
        }
        setStaffCtx(json.staff);
        // Load scoped alert count softly in the background for the header bell.
        fetch('/api/v1/admin/alerts', { credentials: 'same-origin' })
          .then(async (ar) => {
            const aj = await ar.json().catch(() => ({}));
            if (ar.ok && aj.success) setAlertCount(Number(aj.totalActionable || 0));
          })
          .catch(() => {});
      })
      .catch((err) => setAuthError(friendlyErrorMessage(err, "You don't have access to the staff console.")))
      .finally(() => setLoadingAuth(false));
  }, []);

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { ...getAdminCsrfHeaders() },
        credentials: 'same-origin',
      });
    } finally {
      router.push('/login');
    }
  };

  const groups: PortalNavGroup[] = staffCtx
    ? NAV.map((g) => ({ label: g.label, items: g.items.filter((i) => canOpenAdminPage(String(i.href), staffCtx)) })).filter((g) => g.items.length > 0)
    : [];

  const roleText = staffCtx ? `${staffCtx.roleLabel || humanizeCode(staffCtx.role)}${staffCtx.readOnly ? ' · read-only' : ''}` : undefined;

  return (
    <PortalShell
      portalLabel="Staff console"
      homeHref="/admin"
      groups={groups}
      userLabel={roleText}
      notificationsHref="/admin/alerts"
      unreadCount={alertCount}
      signingOut={signingOut}
      onSignOut={handleLogout}
    >
      {loadingAuth ? (
        <p className="p-2 text-sm text-ink-muted" role="status">Checking your access…</p>
      ) : authError ? (
        <div className="max-w-xl space-y-2 rounded-xl border border-[var(--bkc-danger)]/30 bg-[var(--bkc-danger-soft)] p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-[var(--bkc-danger)]">
            <Lock className="h-4 w-4" aria-hidden="true" />
            You can&apos;t open the staff console
          </p>
          <p className="text-sm text-[var(--bkc-body)]">{authError}</p>
          <Link href="/login" className="inline-block pt-1 text-sm font-semibold text-[var(--bkc-primary)] underline underline-offset-2">
            Sign in with a staff account
          </Link>
        </div>
      ) : (
        children
      )}
    </PortalShell>
  );
}
