'use client';

import React, { useState, useEffect } from 'react';
import { useP2P } from '@/context/P2PContext';
import { AppShell } from '@/components/layout/AppShell';
import LockScreen from '@/components/LockScreen';
import KycModal from '@/components/KycModal';
import StatementModal from '@/components/StatementModal';
import { CustomerGrievanceModal } from '@/components/compliance/CustomerGrievanceModal';
import { PublicLandingView } from '@/components/public/PublicLandingView';
import LenderDashboard from '@/components/lender/LenderDashboard';
import ManualMarketplaceView from '@/components/lender/ManualMarketplaceView';
import LenderServicingDashboard from '@/components/lender/LenderServicingDashboard';
import LenderOnboardingWizard from '@/components/onboarding/LenderOnboardingWizard';
import BorrowerDashboard from '@/components/borrower/BorrowerDashboard';
import LoanApplicationWizard from '@/components/borrower/LoanApplicationWizard';
import BorrowerRepaymentPortal from '@/components/borrower/BorrowerRepaymentPortal';
import BorrowerOnboardingWizard from '@/components/onboarding/BorrowerOnboardingWizard';
import { BorrowerFinancialProfileForm } from '@/components/borrower/BorrowerFinancialProfileForm';
import { CustomerOnboardingFlow } from '@/components/onboarding/CustomerOnboardingFlow';
import InstitutionalOperationsLanding from '@/components/admin/InstitutionalOperationsLanding';
import OperationsConsole from '@/components/admin/OperationsConsole';
import OperationsServicingConsole from '@/components/admin/OperationsServicingConsole';
import ComplianceAmlWorkspace from '@/components/admin/ComplianceAmlWorkspace';
import IntegrationAdminConsole from '@/components/admin/IntegrationAdminConsole';
import { BusinessAnalyticsView } from '@/components/admin/BusinessAnalyticsView';
import { UnderwriterReviewDashboard } from '@/components/admin/UnderwriterReviewDashboard';
import BorrowerLoanRequestFlow from '@/components/borrower/BorrowerLoanRequestFlow';
import BorrowerReadinessProgress from '@/components/borrower/BorrowerReadinessProgress';
import LoanRequestOperationsQueue from '@/components/admin/LoanRequestOperationsQueue';
import MarketplaceOperationsQueue from '@/components/admin/MarketplaceOperationsQueue';
import LoanFormationReadinessQueue from '@/components/admin/LoanFormationReadinessQueue';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { portalForRole, resolvePostLoginRedirect } from '@/lib/auth/portal-routing';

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
  const [showGrievance, setShowGrievance] = useState(false);
  const [resumeAppId, setResumeAppId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search);
      return p.get('appId') || p.get('loanRequestId') || null;
    }
    return null;
  });

  const [overrideRole, setOverrideRole] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const r = new URLSearchParams(window.location.search).get('role');
      if (r === 'LENDER' || r === 'BORROWER' || r === 'ADMIN' || r === 'PUBLIC') return r;
    }
    return null;
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlTab = params.get('tab');
      if (urlTab) setActiveTab(urlTab);
      const urlAppId = params.get('appId') || params.get('loanRequestId');
      if (urlAppId) setResumeAppId(urlAppId);
      const urlKyc = params.get('kyc');
      if (urlKyc === 'open' || urlKyc === 'true') setShowKyc(true);
      const urlSupport = params.get('support') || params.get('grievance');
      if (urlSupport === 'open' || urlSupport === 'true') setShowGrievance(true);
      const urlRole = params.get('role');
      if (urlRole && (urlRole === 'LENDER' || urlRole === 'BORROWER' || urlRole === 'ADMIN' || urlRole === 'PUBLIC')) {
        setOverrideRole('PUBLIC');
      }
    }
  }, [activeRole, switchUserRole]);

  // Phase 57.3: "/" is the public site. A signed-in user is sent to their own portal;
  // a signed-out visitor always sees the PUBLIC experience. Anonymous persona switching
  // (which used to render the legacy prototype dashboards) is no longer offered here.
  const [sessionChecked, setSessionChecked] = useState(false);

  const redirectIfSignedIn = React.useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/v1/auth/session', { credentials: 'same-origin', cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const target = data?.authenticated ? resolvePostLoginRedirect(data?.session?.role, null) : null;
        if (target) {
          window.location.replace(target);
          return true;
        }
      }
    } catch {
      // Treat network errors as signed out; portal APIs still enforce authentication.
    }
    return false;
  }, []);

  useEffect(() => {
    let cancelled = false;
    redirectIfSignedIn().then((redirected) => {
      if (!cancelled && !redirected) setSessionChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [redirectIfSignedIn]);

  const effectiveRole: string = 'PUBLIC';

  const handleSelectRole = (role: 'LENDER' | 'BORROWER' | 'ADMIN' | 'PUBLIC') => {
    if (role !== 'PUBLIC') {
      // Portals require sign-in; the server decides which portal the account may use.
      const portal = portalForRole(role === 'ADMIN' ? 'ADMIN' : role) || '/';
      window.location.assign(`/login?next=${encodeURIComponent(portal)}`);
      return;
    }
    setOverrideRole(role);
    if (role === 'PUBLIC') {
      setActiveTab('public_overview');
    } else if (role === 'BORROWER') {
      switchUserRole('BORROWER');
      setActiveTab('borrower_overview');
    } else if (role === 'LENDER') {
      switchUserRole('LENDER');
      setActiveTab('dashboard');
    } else if (role === 'ADMIN') {
      switchUserRole('ADMIN');
      setActiveTab('operations');
    }
  };

  if (loading || !sessionChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900 text-white">
        <div className="flex flex-col items-center gap-3">
          <BankscartLogo variant="mark" size="lg" className="animate-pulse" />
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>Connecting to Bankscart Core Ledger...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Toast Notification */}
      {notification && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-lg shadow-xl border text-xs font-semibold transition-all bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
        >
          {notification.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          )}
          <span>{notification.message}</span>
        </div>
      )}

      {/* Security Lockscreen Overlay */}
      {isLocked && <LockScreen />}

      {/* KYC Modal */}
      {showKyc && <KycModal onClose={() => setShowKyc(false)} />}

      {/* Statement Modal */}
      {showStatement && <StatementModal onClose={() => setShowStatement(false)} />}

      {/* Customer Support & Grievance Modal */}
      <CustomerGrievanceModal
        isOpen={showGrievance}
        onClose={() => setShowGrievance(false)}
        participantId={effectiveRole === 'LENDER' ? 2 : 101}
        participantRole={effectiveRole}
      />

      {/* Master Application Shell */}
      <AppShell
        effectiveRole={effectiveRole}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        openKyc={() => setShowKyc(true)}
        openStatement={() => setShowStatement(true)}
        openGrievance={() => setShowGrievance(true)}
        onSelectRole={handleSelectRole}
      >
        {effectiveRole === 'PUBLIC' ? (
          activeTab === 'onboarding_flow' ? (
            <CustomerOnboardingFlow
              onCompleted={() => {
                redirectIfSignedIn().then((redirected) => {
                  if (!redirected) setActiveTab('public_overview');
                });
              }}
              onCancel={() => setActiveTab('public_overview')}
            />
          ) : (
            <PublicLandingView
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              onSelectRole={handleSelectRole}
            />
          )
        ) : effectiveRole === 'LENDER' ? (
          <>
            {activeTab === 'onboarding_flow' ? (
              <CustomerOnboardingFlow
                initialRole="LENDER"
                onCompleted={() => setActiveTab('dashboard')}
                onCancel={() => setActiveTab('dashboard')}
              />
            ) : activeTab === 'lender_onboarding' ? (
              <LenderOnboardingWizard />
            ) : activeTab === 'servicing' ? (
              <LenderServicingDashboard />
            ) : activeTab === 'marketplace' ? (
              <ManualMarketplaceView />
            ) : (
              <LenderDashboard
                onNavigateTab={setActiveTab}
                openGrievance={() => setShowGrievance(true)}
              />
            )}
          </>
        ) : effectiveRole === 'BORROWER' ? (
          <>
            {activeTab === 'onboarding_flow' ? (
              <CustomerOnboardingFlow
                initialRole="BORROWER"
                onCompleted={() => setActiveTab('borrower_overview')}
                onCancel={() => setActiveTab('borrower_overview')}
              />
            ) : activeTab === 'borrower_onboarding' ? (
              <BorrowerOnboardingWizard />
            ) : activeTab === 'underwriting' || activeTab === 'financial_profile' ? (
              <div className="py-6 px-4">
                <BorrowerFinancialProfileForm
                  onApplicationSubmitted={(_appId) => {
                    setActiveTab('borrower_overview');
                  }}
                />
              </div>
            ) : activeTab === 'repayments' ? (
              <BorrowerRepaymentPortal />
            ) : activeTab === 'loan_readiness' ? (
              <div className="py-6 px-4">
                <BorrowerReadinessProgress
                  loanRequestId={resumeAppId || ''}
                  onBack={() => setActiveTab('borrower_overview')}
                />
              </div>
            ) : activeTab === 'apply_loan' || activeTab === 'loan_request_flow' ? (
              <div className="py-6 px-4">
                <BorrowerLoanRequestFlow
                  onBackToDashboard={() => {
                    setResumeAppId(null);
                    setActiveTab('borrower_overview');
                  }}
                  onNavigateToFinancialProfile={() => setActiveTab('financial_profile')}
                  onNavigateToKyc={() => setActiveTab('onboarding_flow')}
                />
              </div>
            ) : (
              <BorrowerDashboard
                onNavigateTab={setActiveTab}
                onResumeDraft={(appId) => {
                  setResumeAppId(appId);
                  setActiveTab('loan_request_flow');
                }}
                openGrievance={() => setShowGrievance(true)}
              />
            )}
          </>
        ) : (
          /* Operations & Compliance (ADMIN) */
          <>
            {activeTab === 'formation_readiness' ||
            activeTab === 'loan_formation_queue' ||
            activeTab === 'formation_ops' ? (
              <div className="py-6 px-4">
                <LoanFormationReadinessQueue />
              </div>
            ) : activeTab === 'marketplace_ops' || activeTab === 'marketplace_queue' ? (
              <div className="py-6 px-4">
                <MarketplaceOperationsQueue />
              </div>
            ) : activeTab === 'loan_requests_queue' || activeTab === 'loan_requests_ops' ? (
              <div className="py-6 px-4">
                <LoanRequestOperationsQueue />
              </div>
            ) : activeTab === 'underwriting_review' || activeTab === 'underwriting_ops' ? (
              <div className="py-6 px-4">
                <UnderwriterReviewDashboard />
              </div>
            ) : activeTab === 'origination' ? (
              <OperationsConsole />
            ) : activeTab === 'integrations' ? (
              <IntegrationAdminConsole />
            ) : activeTab === 'compliance' ? (
              <ComplianceAmlWorkspace />
            ) : activeTab === 'analytics' ? (
              <BusinessAnalyticsView />
            ) : activeTab === 'servicing_ops' ||
              activeTab === 'collections' ||
              activeTab === 'settlement_noc' ||
              activeTab === 'reconciliation' ? (
              <OperationsServicingConsole />
            ) : (
              <InstitutionalOperationsLanding />
            )}
          </>
        )}
      </AppShell>
    </>
  );
}
