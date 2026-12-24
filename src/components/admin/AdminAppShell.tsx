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
  Ban,
  UserCog,
  ShieldUser,
  ScanSearch,
  CalendarClock,
  ShieldAlert,
  Flag,
  Handshake,
  HandHelping,
  HeartHandshake,
} from 'lucide-react';
import { PortalShell, PortalNavGroup, PortalNavItem } from '@/components/layout/PortalShell';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode } from '@/lib/ui/format';
import { getAdminCsrfHeaders } from './AdminComponents';
import { canOpenAdminPage } from '@/lib/admin/page-access';
import { GlobalSearch } from './GlobalSearch';
import { StaffContext } from './StaffContext';

type AdminNavItem = PortalNavItem;

const NAV: { label?: string; items: AdminNavItem[] }[] = [
  { items: [{ label: 'Overview', href: '/admin', icon: <LayoutDashboard />, exact: true }] },
  {
    label: 'People',
    items: [
      { label: 'Borrowers', href: '/admin/borrowers', icon: <Users /> },
      { label: 'Lenders', href: '/admin/lenders', icon: <Briefcase /> },
      { label: 'Nominee claims', href: '/admin/nominee-claims', icon: <HeartHandshake /> },
      { label: 'Identity checks (KYC)', href: '/admin/kyc', icon: <UserCheck /> },
      { label: 'Account blocks', href: '/admin/account-blocks', icon: <Ban /> },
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
      { label: 'Trouble paying', href: '/admin/payment-help', icon: <HandHelping /> },
      { label: 'Overdue loan cases', href: '/admin/servicing-cases', icon: <ClipboardCheck /> },
      { label: 'Repayment reconciliation', href: '/admin/servicing-reconciliation', icon: <Scale /> },
    ],
  },
  {
    label: 'Compliance',
    items: [
      { label: 'Complaints', href: '/admin/grievances', icon: <MessageSquareWarning /> },
      { label: 'Complaints report', href: '/admin/complaint-report', icon: <FileSpreadsheet /> },
      { label: 'Compliance centre', href: '/admin/compliance', icon: <Scale /> },
      { label: 'Customer re-checks', href: '/admin/rescreening', icon: <ScanSearch /> },
      { label: 'KYC refresh', href: '/admin/kyc-refresh', icon: <CalendarClock /> },
      { label: 'Suspicious activity', href: '/admin/suspicious-activity', icon: <ShieldAlert /> },
      { label: 'Report a concern', href: '/admin/report-concern', icon: <Flag /> },
      { label: 'Outside providers', href: '/admin/providers-register', icon: <Handshake /> },
      { label: 'Privacy and retention', href: '/admin/privacy', icon: <Lock /> },
      { label: 'Business continuity', href: '/admin/business-continuity', icon: <LifeBuoy /> },
      { label: 'RBI quarterly return', href: '/admin/regulatory-returns', icon: <FileSpreadsheet /> },
      { label: 'Audit log', href: '/admin/audit-logs', icon: <History /> },
      { label: 'Documents', href: '/admin/documents', icon: <FolderLock /> },
      { label: 'Reports', href: '/admin/analytics', icon: <BarChart3 /> },
      { label: 'Credit quality', href: '/admin/credit-quality', icon: <BarChart3 /> },
    ],
  },
  {
    label: 'Settings',
    items: [
      { label: 'Staff and access', href: '/admin/staff', icon: <KeyRound /> },
      { label: 'Access requests', href: '/admin/access-requests', icon: <UserCog /> },
      { label: 'My security', href: '/admin/my-security', icon: <ShieldUser /> },
      { label: 'System settings', href: '/admin/settings', icon: <Settings /> },
      { label: 'Integrations', href: '/admin/integrations', icon: <Plug /> },
      { label: 'Sandbox email outbox', href: '/admin/outbox', icon: <Mail /> },
    ],
  },
];

/** Where a customer who opened a staff address belongs. */
const OWN_AREA: Record<string, string> = { '/borrower': 'Go to your borrower area', '/lender': 'Go to your lender area' };

export default function AdminAppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [staffCtx, setStaffCtx] = useState<{
    role: string;
    roleLabel: string;
    readOnly: boolean;
    permissions: string[];
    notice?: string | null;
  } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [ownArea, setOwnArea] = useState<string | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [alertCount, setAlertCount] = useState(0);

  useEffect(() => {
    fetch('/api/v1/admin/me', { credentials: 'same-origin' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) {
          if (OWN_AREA[json.ownArea]) setOwnArea(json.ownArea);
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
      headerSearch={staffCtx ? <GlobalSearch /> : undefined}
    >
      {loadingAuth ? (
        <p className="p-2 text-sm text-ink-muted" role="status" aria-busy="true">Checking your access…</p>
      ) : authError ? (
        <div className="max-w-xl space-y-2 rounded-xl border border-[var(--bkc-danger)]/30 bg-[var(--bkc-danger-soft)] p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-[var(--bkc-danger)]">
            <Lock className="h-4 w-4" aria-hidden="true" />
            You can&apos;t open the staff console
          </p>
          <p className="text-sm text-[var(--bkc-body)]">{authError}</p>
          <p className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-sm font-semibold text-[var(--bkc-primary)]">
            {ownArea && <Link href={ownArea} className="underline underline-offset-2">{OWN_AREA[ownArea]}</Link>}
            <Link href="/login" className="underline underline-offset-2">Sign in with a staff account</Link>
          </p>
        </div>
      ) : (
        <>
          {staffCtx?.notice && <p role="note" className="mb-4 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-3 py-2 text-xs text-[var(--bkc-body)]">{staffCtx.notice}</p>}
          <StaffContext.Provider value={staffCtx}>{children}</StaffContext.Provider>
        </>
      )}
    </PortalShell>
  );
}
