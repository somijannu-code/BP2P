import React from 'react';
import { LenderAppShell } from '@/components/lender/LenderAppShell';

export const metadata = {
  title: 'Lender Portal | Bankscart Institutional P2P',
  description: 'Manage individual loan opportunities, affirmative commitments, active investments, and repayment schedules under RBI NBFC-P2P Directions.',
};

export default function LenderLayout({ children }: { children: React.ReactNode }) {
  return <LenderAppShell>{children}</LenderAppShell>;
}
