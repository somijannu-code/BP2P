import React from 'react';
import AdminAppShell from '@/components/admin/AdminAppShell';

export const metadata = {
  title: 'Bankscart — Staff',
  description: 'Operations, compliance and administration console.',
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminAppShell>{children}</AdminAppShell>;
}
