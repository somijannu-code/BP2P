import React from 'react';
import { BorrowerAppShell } from '@/components/borrower/BorrowerAppShell';

export const metadata = {
  title: 'Borrower Portal | Bankscart Institutional P2P',
  description: 'Apply for a personal loan, sign agreements and manage repayments.',
};

export default function BorrowerLayout({ children }: { children: React.ReactNode }) {
  return <BorrowerAppShell>{children}</BorrowerAppShell>;
}
