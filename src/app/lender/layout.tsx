import React from 'react';
import { LenderAppShell } from '@/components/lender/LenderAppShell';

export const metadata = {
  title: 'Lender Portal | Bankscart Institutional P2P',
  description: 'Browse loans, choose what to fund and track your repayments.',
};

export default function LenderLayout({ children }: { children: React.ReactNode }) {
  return <LenderAppShell>{children}</LenderAppShell>;
}
