'use client';

// =============================================================================
// Bankscart My Commitments Portfolio Page
// Route: /lender/commitments
// Phase 20: Complete Lender Portal Modernization
// Shows explicit lender commitment history, funding status, and audit events
// =============================================================================

import React from 'react';
import Link from 'next/link';
import { LenderPageHeader, ModelABanner } from '@/components/lender/LenderComponents';
import { LenderCommitmentPortfolioView } from '@/components/lender/LenderCommitmentPortfolioView';
import { Search, Plus } from 'lucide-react';

export default function MyCommitmentsPage() {
  return (
    <div className="space-y-6">
      <LenderPageHeader
        title="My Commitments Portfolio"
        description="Review explicit affirmative loan commitments, tracking lifecycle status, funding progress, cryptographic audit events, and withdrawal options."
        actions={
          <Link
            href="/lender/marketplace"
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs flex items-center gap-1.5"
          >
            <Search className="w-3.5 h-3.5" />
            Explore New Opportunities
          </Link>
        }
        breadcrumbs={[{ label: 'My Commitments' }]}
      />

      <ModelABanner />

      {/* Embedded Portfolio View */}
      <LenderCommitmentPortfolioView />
    </div>
  );
}
