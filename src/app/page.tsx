'use client';

import React, { useState, useEffect } from 'react';
import { useP2P } from '@/context/P2PContext';
import Navbar from '@/components/Navbar';
import LockScreen from '@/components/LockScreen';
import LenderDashboard from '@/components/lender/LenderDashboard';
import MarketplaceView from '@/components/lender/MarketplaceView';
import ManualMarketplaceView from '@/components/lender/ManualMarketplaceView';
import BorrowerDashboard from '@/components/borrower/BorrowerDashboard';
import LoanApplicationWizard from '@/components/borrower/LoanApplicationWizard';
import OperationsConsole from '@/components/admin/OperationsConsole';
import IntegrationAdminConsole from '@/components/admin/IntegrationAdminConsole';
import OperationsServicingConsole from '@/components/admin/OperationsServicingConsole';
import InstitutionalOperationsLanding from '@/components/admin/InstitutionalOperationsLanding';
import BorrowerRepaymentPortal from '@/components/borrower/BorrowerRepaymentPortal';
import LenderServicingDashboard from '@/components/lender/LenderServicingDashboard';
import BorrowerOnboardingWizard from '@/components/onboarding/BorrowerOnboardingWizard';
import LenderOnboardingWizard from '@/components/onboarding/LenderOnboardingWizard';
import KycModal from '@/components/KycModal';
import StatementModal from '@/components/StatementModal';
import { ShieldCheck, CheckCircle2, AlertTriangle, ArrowRight } from 'lucide-react';

export default function Home() {
  const { isLocked, activeRole, loading, notification, switchUserRole } = useP2P();
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t) return t;
    }
    return 'dashboard';
  });
  const [showKyc, setShowKyc] = useState(false);
  const [showStatement, setShowStatement] = useState(false);
  const [overrideRole, setOverrideRole] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const r = new URLSearchParams(window.location.search).get('role');
      if (r === 'LENDER' || r === 'BORROWER' || r === 'ADMIN') return r;
    }
    return null;
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlTab = params.get('tab');
      if (urlTab) setActiveTab(urlTab);
      const urlKyc = params.get('kyc');
      if (urlKyc === 'open' || urlKyc === 'true') setShowKyc(true);
      const urlRole = params.get('role');
      if (urlRole && (urlRole === 'LENDER' || urlRole === 'BORROWER' || urlRole === 'ADMIN')) {
        setOverrideRole(urlRole);
        if (urlRole !== activeRole) {
          switchUserRole(urlRole as any);
        }
      }
    }
  }, [activeRole, switchUserRole]);

  const effectiveRole = overrideRole || activeRole;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900 text-white">
        <div className="flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-brand-500 animate-spin flex items-center justify-center font-black text-xl">
            L
          </div>
          <p className="text-sm font-bold text-slate-400">Connecting to Core Ledger...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col justify-between">
      {/* Toast Notification */}
      {notification && (
        <div className="fixed top-20 right-6 z-50 flex items-center gap-2 px-4 py-3 rounded-2xl shadow-2xl border text-xs font-bold transition-all bg-white dark:bg-navy-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white">
          {notification.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          )}
          {notification.message}
        </div>
      )}

      {/* Security Lockscreen Overlay */}
      {isLocked && <LockScreen />}

      {/* KYC Modal */}
      {showKyc && <KycModal onClose={() => setShowKyc(false)} />}

      {/* Statement Modal */}
      {showStatement && <StatementModal onClose={() => setShowStatement(false)} />}

      {/* Top Navbar */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        openKyc={() => setShowKyc(true)}
        openStatement={() => setShowStatement(true)}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {effectiveRole === 'LENDER' ? (
          <>
            {activeTab === 'lender_onboarding' ? (
              <LenderOnboardingWizard />
            ) : activeTab === 'servicing' ? (
              <LenderServicingDashboard />
            ) : activeTab === 'dashboard' || activeTab === 'wallet' ? (
              <LenderDashboard onNavigateTab={setActiveTab} />
            ) : (
              <ManualMarketplaceView />
            )}
          </>
        ) : effectiveRole === 'BORROWER' ? (
          <>
            {activeTab === 'borrower_onboarding' ? (
              <BorrowerOnboardingWizard />
            ) : activeTab === 'repayments' ? (
              <BorrowerRepaymentPortal />
            ) : activeTab === 'apply_loan' ? (
              <LoanApplicationWizard onCancel={() => setActiveTab('borrower_overview')} />
            ) : (
              <BorrowerDashboard onNavigateTab={setActiveTab} />
            )}
          </>
        ) : (
          activeTab === 'origination' ? (
            <OperationsConsole />
          ) : activeTab === 'integrations' ? (
            <IntegrationAdminConsole />
          ) : (
            <InstitutionalOperationsLanding />
          )
        )}
      </main>

      {/* Regulatory & Institutional Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-navy-900 py-8 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-brand-500/20 text-brand-500 flex items-center justify-center font-black">
              L
            </div>
            <div>
              <p className="font-bold text-slate-800 dark:text-slate-200">
                LenDenClub P2P Lending Platform • Development Architecture Testbed
              </p>
              <p className="text-[11px]">
                Development Architecture Testbed • Model A Manual P2P Prototype • Sandbox Simulation (Dual Escrow Adapter)
              </p>
            </div>
          </div>

          <div className="text-right text-[11px] space-y-0.5">
            <div>
              Core Banking Engine: <strong className="text-slate-700 dark:text-slate-300">Apache Fineract 1.10 GL</strong>
            </div>
            <div>
              Live Execution Gate: <strong className="text-amber-500 font-bold">FAIL-CLOSED (Sandbox Simulator Mode)</strong>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
