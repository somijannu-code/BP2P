'use client';

// =============================================================================
// Bankscart My Commitments Portfolio Page
// Route: /lender/commitments
// Phase 20: Complete Lender Portal Modernization
// Shows explicit lender commitment history, funding status, and audit events
// =============================================================================

import React from 'react';
import Link from 'next/link';
import { LenderPageHeader } from '@/components/lender/LenderComponents';
import { LenderCommitmentPortfolioView } from '@/components/lender/LenderCommitmentPortfolioView';
import { LenderOrdersTable } from '@/components/lender/LenderOrdersTable';
import { Search, Plus } from 'lucide-react';

export default function MyCommitmentsPage() {
  return (
    <div className="space-y-6">
      <LenderPageHeader
        title="My commitments"
        description="Every loan you chose to fund, how close each is to being fully funded, and the ones you can still withdraw from."
        actions={
          <Link
            href="/lender/marketplace"
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs flex items-center gap-1.5"
          >
            <Search className="w-3.5 h-3.5" />
            Browse loans
          </Link>
        }
        breadcrumbs={[{ label: 'My commitments' }]}
      />


      <LenderOrdersTable />

      {/* Embedded Portfolio View */}
      <LenderCommitmentPortfolioView />
    </div>
  );
}
