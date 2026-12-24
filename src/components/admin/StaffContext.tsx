'use client';

// Phase 95: the signed-in staff member, provided once by AdminAppShell so links can be shown only to roles that can
// open them. Display only: every API still checks the role itself.
import { createContext, useContext } from 'react';
import type { StaffViewerLike } from '@/lib/admin/page-access';

export const StaffContext = createContext<StaffViewerLike | null>(null);
export const useStaff = () => useContext(StaffContext);
