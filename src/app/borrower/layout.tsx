import React from 'react';
import { BorrowerAppShell } from '@/components/borrower/BorrowerAppShell';

export const metadata = {
  title: 'Borrower Portal | Bankscart Institutional P2P',
  description: 'Manage personal loan requests, credit underwriting, digital agreements, and repayment schedules under RBI NBFC-P2P Directions.',
};

export default function BorrowerLayout({ children }: { children: React.ReactNode }) {
  return <BorrowerAppShell>{children}</BorrowerAppShell>;
}
