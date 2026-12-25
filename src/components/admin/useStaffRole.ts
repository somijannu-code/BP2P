'use client';

// Phase 82 (K1): small helpers shared by the staff screens that sit on API-only routes.
//
// useStaffViewer reads the signed-in staff member's role from /api/v1/admin/me so a page can
// hide buttons whose API would refuse that role. Display only: every API still checks the role.

import { useEffect, useState } from 'react';
import { getAdminCsrfHeaders } from './AdminComponents';

export interface StaffViewer {
  role: string;
  roleLabel?: string;
  readOnly?: boolean;
  permissions: string[];
}

export function useStaffViewer(): StaffViewer | null {
  const [viewer, setViewer] = useState<StaffViewer | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/v1/admin/me', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j?.staff) {
          setViewer({ ...j.staff, permissions: Array.isArray(j.staff.permissions) ? j.staff.permissions : [] });
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return viewer;
}

/** True when the viewer's role is one of the roles the API admits. */
export function viewerHasRole(viewer: StaffViewer | null, roles: readonly string[]): boolean {
  return Boolean(viewer && roles.includes(viewer.role));
}

export class StaffApiError extends Error {
  forbidden: boolean;
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.forbidden = status === 401 || status === 403;
  }
}

/** GET a staff API; throws StaffApiError with `forbidden` set on 401/403. */
export async function staffGet<T = any>(url: string): Promise<T> {
  const r = await fetch(url, { credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.success === false) throw new StaffApiError(j?.error || `HTTP ${r.status}`, r.status);
  return j as T;
}

/** POST JSON to a staff API with the CSRF header the cookie session needs. */
export async function staffPost<T = any>(url: string, body: unknown, method: 'POST' | 'PATCH' = 'POST'): Promise<T> {
  const r = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
    body: JSON.stringify(body ?? {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.success === false) throw new StaffApiError(j?.error || j?.message || `HTTP ${r.status}`, r.status);
  return j as T;
}
