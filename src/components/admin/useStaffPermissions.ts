'use client';
// Phase 70: the signed-in staff member's server-verified permissions, so screens hide actions a role
// cannot take. The server still enforces every permission; this only avoids showing dead buttons.
import { useEffect, useState } from 'react';

export interface StaffViewer {
  authUserId: number | null;
  role: string;
  permissions: string[];
}

export function useStaffPermissions(): { viewer: StaffViewer | null; can: (permission: string) => boolean } {
  const [viewer, setViewer] = useState<StaffViewer | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/admin/me', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (cancelled || !j?.success || !j.staff) return;
        setViewer({
          authUserId: j.staff.authUserId ?? null,
          role: String(j.staff.role || ''),
          permissions: Array.isArray(j.staff.permissions) ? j.staff.permissions : [],
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return { viewer, can: (p: string) => Boolean(viewer?.permissions.includes(p)) };
}
