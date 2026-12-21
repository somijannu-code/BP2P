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
import { useI18n } from '@/lib/i18n/client';

export default function MyCommitmentsPage() {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={t('l.commit.title')}
        description={t('l.commit.description')}
        actions={
          <Link
            href="/lender/marketplace"
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs flex items-center gap-1.5"
          >
            <Search className="w-3.5 h-3.5" />
            {t('nav.l.browse')}
          </Link>
        }
        breadcrumbs={[{ label: t('l.commit.title') }]}
      />


      <LenderOrdersTable />

      {/* Embedded Portfolio View */}
      <LenderCommitmentPortfolioView />
    </div>
  );
}
